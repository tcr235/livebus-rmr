import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import AdmZip from 'adm-zip';
import Database from 'better-sqlite3';

import { RMR_BBOX, TRANSIT_INDEXES_SQL, TRANSIT_TABLES_SQL } from '../src/data/db/schema';
import { classifyStopCategory } from '../src/domain/gtfs/stopClassifier';
import { parseGtfsTimeToSeconds } from '../src/domain/gtfs/time';
import type { BoundingBox } from '../src/domain/models/transit';

import { streamCsvFast, streamCsvFile, type CsvRow } from './csvParser';
import {
  computeCumulativeDistances,
  enrichPolylineWithOsrm,
  isShapeSparse,
  type OsrmEnrichOptions,
} from './osrmShapeEnricher';

export interface IngestSummary {
  outputDbPath: string;
  stopsCount: number;
  tiStopsCount: number;
  brtStopsCount: number;
  regularStopsCount: number;
  routesCount: number;
  tripsCount: number;
  stopTimesCount: number;
  shapesCount: number;
  distinctShapesCount: number;
  avgPointsPerShape: number;
}

export interface IngestOptions {
  bbox?: BoundingBox;
  sourceLabel?: string;
  enrichSparseShapes?: boolean;
  compactTripIds?: boolean;
  osrmOptions?: OsrmEnrichOptions;
}

function isInsideBbox(lat: number, lon: number, bbox: BoundingBox): boolean {
  return (
    lat >= bbox.minLat &&
    lat <= bbox.maxLat &&
    lon >= bbox.minLon &&
    lon <= bbox.maxLon
  );
}

function extractZipFlat(zipPath: string, targetDir: string): Map<string, string> {
  const zip = new AdmZip(zipPath);
  const extracted = new Map<string, string>();
  for (const entry of zip.getEntries()) {
    if (entry.isDirectory) continue;
    const base = path.posix.basename(entry.entryName.replace(/\\/g, '/'));
    if (!base.endsWith('.txt')) continue;
    const dest = path.join(targetDir, base);
    fs.writeFileSync(dest, entry.getData());
    extracted.set(base, dest);
  }
  return extracted;
}

export function validateTransitDatabase(db: Database.Database, dbPath: string): IngestSummary {
  const count = (sql: string): number => {
    const row = db.prepare(sql).get() as { cnt: number };
    return row.cnt;
  };

  const stopsCount = count('SELECT COUNT(*) AS cnt FROM stops');
  const tiStopsCount = count("SELECT COUNT(*) AS cnt FROM stops WHERE stop_category = 'ti'");
  const brtStopsCount = count("SELECT COUNT(*) AS cnt FROM stops WHERE stop_category = 'brt'");
  const regularStopsCount = count("SELECT COUNT(*) AS cnt FROM stops WHERE stop_category = 'stop'");
  const routesCount = count('SELECT COUNT(*) AS cnt FROM routes');
  const tripsCount = count('SELECT COUNT(*) AS cnt FROM trips');
  const stopTimesCount = count('SELECT COUNT(*) AS cnt FROM stop_times');
  const shapesCount = count('SELECT COUNT(*) AS cnt FROM shapes');
  const distinctShapesCount = count('SELECT COUNT(DISTINCT shape_id) AS cnt FROM shapes');
  const avgPointsPerShape =
    distinctShapesCount > 0
      ? Math.round((shapesCount / distinctShapesCount) * 100) / 100
      : 0;

  if (stopsCount === 0 || routesCount === 0 || tripsCount === 0 || stopTimesCount === 0) {
    throw new Error(
      `Validação pós-ingestão falhou: tabelas principais vazias (stops=${stopsCount}, routes=${routesCount}, trips=${tripsCount}, stop_times=${stopTimesCount}).`
    );
  }

  if (shapesCount === 0) {
    throw new Error('Validação pós-ingestão falhou: tabela shapes está vazia.');
  }

  if (tiStopsCount === 0) {
    throw new Error('Validação pós-ingestão falhou: nenhum Terminal Integrado (TI) classificado.');
  }

  return {
    outputDbPath: dbPath,
    stopsCount,
    tiStopsCount,
    brtStopsCount,
    regularStopsCount,
    routesCount,
    tripsCount,
    stopTimesCount,
    shapesCount,
    distinctShapesCount,
    avgPointsPerShape,
  };
}

export async function ingestGtfsZipToSqlite(
  zipPath: string,
  outputDbPath: string,
  optionsOrBbox: IngestOptions | BoundingBox = {},
  legacySourceLabel?: string
): Promise<IngestSummary> {
  const options: IngestOptions =
    'minLat' in optionsOrBbox
      ? { bbox: optionsOrBbox, sourceLabel: legacySourceLabel }
      : optionsOrBbox;

  const bbox = options.bbox ?? RMR_BBOX;
  const sourceLabel = options.sourceLabel ?? 'gtfs-zip';
  const enrichSparseShapes = options.enrichSparseShapes ?? true;
  const compactTripIds = options.compactTripIds ?? false;

  if (!fs.existsSync(zipPath)) {
    throw new Error(`Arquivo GTFS ZIP não encontrado: ${zipPath}`);
  }

  const extractDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gtfs-extract-'));

  try {
    const files = extractZipFlat(zipPath, extractDir);
    for (const reqFile of ['stops.txt', 'routes.txt', 'trips.txt', 'stop_times.txt']) {
      if (!files.has(reqFile)) {
        throw new Error(`Arquivo GTFS obrigatório ausente no ZIP: ${reqFile}`);
      }
    }

    // 1. Carrega todas as paradas (suporta location_type vazio/0/1, stop_code vazio e parent_station)
    const allStopsMap = new Map<string, CsvRow>();
    const bboxStopIds = new Set<string>();

    await streamCsvFile(files.get('stops.txt')!, (s) => {
      const stopId = s.stop_id?.trim();
      const lat = Number(s.stop_lat);
      const lon = Number(s.stop_lon);
      if (!stopId || !Number.isFinite(lat) || !Number.isFinite(lon)) {
        return;
      }
      allStopsMap.set(stopId, s);
      if (isInsideBbox(lat, lon, bbox)) {
        bboxStopIds.add(stopId);
      }
    });

    if (bboxStopIds.size === 0) {
      throw new Error('Nenhuma parada encontrada dentro do bounding box de Recife e Olinda.');
    }

    for (const [stopId, s] of allStopsMap.entries()) {
      const parentId = s.parent_station?.trim();
      if (parentId && bboxStopIds.has(parentId)) {
        bboxStopIds.add(stopId);
      }
      if (parentId && bboxStopIds.has(stopId) && allStopsMap.has(parentId)) {
        bboxStopIds.add(parentId);
      }
    }

    // 2. Passada 1 em stop_times.txt (streaming rápido): identifica keptTripIds
    const keptTripIds = new Set<string>();
    await streamCsvFast(files.get('stop_times.txt')!, (cols, idx) => {
      const tripId = cols[idx.trip_id!];
      const stopId = cols[idx.stop_id!];
      if (tripId && stopId && bboxStopIds.has(stopId)) {
        keptTripIds.add(tripId);
      }
    });

    // 3. Carrega trips.txt filtrando pelas keptTripIds e opcionalmente compactando trip_id
    const keptTrips: CsvRow[] = [];
    const tripIdMap = new Map<string, string>();
    const keptRouteIds = new Set<string>();
    const keptServiceIds = new Set<string>();
    const keptShapeIds = new Set<string>();
    const sampleTripForShape = new Map<string, string>();

    let tripSeqCounter = 1;
    await streamCsvFile(files.get('trips.txt')!, (t) => {
      const origTripId = t.trip_id?.trim();
      if (!origTripId || !keptTripIds.has(origTripId)) return;

      const dbTripId = compactTripIds ? (tripSeqCounter++).toString(36) : origTripId;
      tripIdMap.set(origTripId, dbTripId);

      let shapeId = t.shape_id?.trim() ?? '';
      if (!shapeId) {
        shapeId = `OSRM_${t.route_id}_${t.direction_id || '0'}`;
        t.shape_id = shapeId;
      }

      keptTrips.push({ ...t, trip_id: dbTripId });
      if (t.route_id) keptRouteIds.add(t.route_id);
      if (t.service_id) keptServiceIds.add(t.service_id);
      keptShapeIds.add(shapeId);
      if (!sampleTripForShape.has(shapeId)) {
        sampleTripForShape.set(shapeId, dbTripId);
      }
    });

    const sampleTripIdsNeeded = new Set(sampleTripForShape.values());
    const sampleTripStops = new Map<string, { seq: number; stopId: string }[]>();

    // Prepara banco SQLite de saída
    fs.mkdirSync(path.dirname(outputDbPath), { recursive: true });
    if (fs.existsSync(outputDbPath)) {
      fs.unlinkSync(outputDbPath);
    }

    const db = new Database(outputDbPath);
    try {
      db.pragma('foreign_keys = OFF');
      db.pragma('journal_mode = OFF');
      db.pragma('synchronous = OFF');
      db.pragma('temp_store = MEMORY');
      db.pragma('cache_size = -64000');
      db.exec(TRANSIT_TABLES_SQL);

      const insertStopTime = db.prepare(`
        INSERT INTO stop_times (trip_id, stop_id, arrival_seconds, departure_seconds, stop_sequence, shape_dist_traveled)
        VALUES (?, ?, ?, ?, ?, ?)
      `);

      // 4. Passada 2 em stop_times.txt (streaming direto para SQLite sem índices ativos)
      const keptStopIds = new Set<string>(bboxStopIds);
      db.exec('BEGIN');
      await streamCsvFast(files.get('stop_times.txt')!, (cols, idx) => {
        const origTripId = cols[idx.trip_id!];
        if (!origTripId) return;
        const dbTripId = tripIdMap.get(origTripId);
        if (!dbTripId) return;

        const stopId = cols[idx.stop_id!];
        if (!stopId || !allStopsMap.has(stopId)) return;
        keptStopIds.add(stopId);

        const arrivalRaw = cols[idx.arrival_time!] || cols[idx.departure_time!];
        const departureRaw = cols[idx.departure_time!] || cols[idx.arrival_time!];
        if (!arrivalRaw || !departureRaw) return;

        const arrivalSeconds = parseGtfsTimeToSeconds(arrivalRaw);
        const departureSeconds = parseGtfsTimeToSeconds(departureRaw);
        const stopSequence = Number(cols[idx.stop_sequence!]);
        const rawDist =
          idx.shape_dist_traveled !== undefined ? cols[idx.shape_dist_traveled] : undefined;
        const shapeDist = rawDist !== undefined && rawDist !== '' ? Number(rawDist) : null;

        insertStopTime.run(
          dbTripId,
          stopId,
          arrivalSeconds,
          departureSeconds,
          stopSequence,
          shapeDist !== null && Number.isFinite(shapeDist) ? shapeDist : null
        );

        if (sampleTripIdsNeeded.has(dbTripId)) {
          const list = sampleTripStops.get(dbTripId) ?? [];
          list.push({ seq: stopSequence, stopId });
          sampleTripStops.set(dbTripId, list);
        }
      });
      db.exec('COMMIT');

      for (const stopId of Array.from(keptStopIds)) {
        const parentId = allStopsMap.get(stopId)?.parent_station?.trim();
        if (parentId && allStopsMap.has(parentId)) {
          keptStopIds.add(parentId);
        }
      }

      // 5. Insere stops, routes, calendar, calendar_dates e trips
      const insertStop = db.prepare(`
        INSERT INTO stops (stop_id, stop_code, stop_name, stop_lat, stop_lon, location_type, parent_station, stop_category)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const insertRoute = db.prepare(`
        INSERT INTO routes (route_id, route_short_name, route_long_name, route_type, route_color, route_text_color)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      const insertCalendar = db.prepare(`
        INSERT INTO calendar (service_id, monday, tuesday, wednesday, thursday, friday, saturday, sunday, start_date, end_date)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const insertCalendarDate = db.prepare(`
        INSERT OR REPLACE INTO calendar_dates (service_id, date, exception_type)
        VALUES (?, ?, ?)
      `);
      const insertTrip = db.prepare(`
        INSERT INTO trips (trip_id, route_id, service_id, trip_headsign, direction_id, shape_id)
        VALUES (?, ?, ?, ?, ?, ?)
      `);

      db.exec('BEGIN');
      for (const stopId of keptStopIds) {
        const s = allStopsMap.get(stopId);
        if (!s) continue;
        const rawLoc = s.location_type?.trim();
        const locationType = rawLoc ? Number(rawLoc) : 0;
        const parentStation = s.parent_station?.trim() || null;
        const stopName = s.stop_name?.trim() || `Parada ${stopId}`;
        insertStop.run(
          stopId,
          s.stop_code?.trim() ? s.stop_code.trim() : null,
          stopName,
          Number(s.stop_lat),
          Number(s.stop_lon),
          Number.isFinite(locationType) ? locationType : 0,
          parentStation,
          classifyStopCategory(stopName, locationType)
        );
      }

      await streamCsvFile(files.get('routes.txt')!, (r) => {
        if (!r.route_id || !keptRouteIds.has(r.route_id)) return;
        insertRoute.run(
          r.route_id,
          r.route_short_name || r.route_id,
          r.route_long_name || r.route_short_name || r.route_id,
          r.route_type ? Number(r.route_type) : 3,
          r.route_color ? r.route_color : null,
          r.route_text_color ? r.route_text_color : null
        );
      });

      if (files.has('calendar.txt')) {
        await streamCsvFile(files.get('calendar.txt')!, (c) => {
          if (!c.service_id || !keptServiceIds.has(c.service_id)) return;
          insertCalendar.run(
            c.service_id,
            Number(c.monday || 0),
            Number(c.tuesday || 0),
            Number(c.wednesday || 0),
            Number(c.thursday || 0),
            Number(c.friday || 0),
            Number(c.saturday || 0),
            Number(c.sunday || 0),
            c.start_date,
            c.end_date
          );
        });
      }

      if (files.has('calendar_dates.txt')) {
        await streamCsvFile(files.get('calendar_dates.txt')!, (cd) => {
          if (!cd.service_id || !keptServiceIds.has(cd.service_id)) return;
          insertCalendarDate.run(cd.service_id, cd.date, Number(cd.exception_type || 1));
        });
      }

      for (const t of keptTrips) {
        insertTrip.run(
          t.trip_id,
          t.route_id,
          t.service_id,
          t.trip_headsign || '',
          t.direction_id ? Number(t.direction_id) : 0,
          t.shape_id || null
        );
      }
      db.exec('COMMIT');

      // 6. Carrega shapes.txt preservando todos os vértices e enriquecendo apenas shapes esparsos/ausentes
      const rawShapesById = new Map<
        string,
        { lat: number; lon: number; seq: number; dist: number | null }[]
      >();

      if (files.has('shapes.txt')) {
        await streamCsvFast(files.get('shapes.txt')!, (cols, idx) => {
          const shapeId = cols[idx.shape_id!];
          if (!shapeId || !keptShapeIds.has(shapeId)) return;
          const lat = Number(cols[idx.shape_pt_lat!]);
          const lon = Number(cols[idx.shape_pt_lon!]);
          const seq = Number(cols[idx.shape_pt_sequence!]);
          if (!Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(seq)) return;

          const rawDist =
            idx.shape_dist_traveled !== undefined ? cols[idx.shape_dist_traveled] : undefined;
          const dist = rawDist !== undefined && rawDist !== '' ? Number(rawDist) : null;

          const list = rawShapesById.get(shapeId) ?? [];
          list.push({
            lat,
            lon,
            seq,
            dist: dist !== null && Number.isFinite(dist) ? dist : null,
          });
          rawShapesById.set(shapeId, list);
        });
      }

      const insertShape = db.prepare(`
        INSERT INTO shapes (shape_id, shape_pt_lat, shape_pt_lon, shape_pt_sequence, shape_dist_traveled)
        VALUES (?, ?, ?, ?, ?)
      `);

      const finalShapes = new Map<
        string,
        { lat: number; lon: number; seq: number; dist: number }[]
      >();

      for (const shapeId of keptShapeIds) {
        const rawPts = rawShapesById.get(shapeId) ?? [];
        rawPts.sort((a, b) => a.seq - b.seq);

        if (enrichSparseShapes && isShapeSparse(rawPts, 150)) {
          const sampleTripId = sampleTripForShape.get(shapeId);
          const stopSeqs = sampleTripId ? sampleTripStops.get(sampleTripId) ?? [] : [];
          stopSeqs.sort((a, b) => a.seq - b.seq);
          const waypoints = stopSeqs
            .map((item) => {
              const s = allStopsMap.get(item.stopId);
              if (!s) return null;
              return { lat: Number(s.stop_lat), lon: Number(s.stop_lon) };
            })
            .filter((p): p is { lat: number; lon: number } => p !== null);

          if (waypoints.length >= 2) {
            const enriched = await enrichPolylineWithOsrm(waypoints, options.osrmOptions);
            finalShapes.set(
              shapeId,
              enriched.map((pt, idx) => ({
                lat: pt.lat,
                lon: pt.lon,
                seq: idx + 1,
                dist: pt.distTraveled,
              }))
            );
            continue;
          }
        }

        if (rawPts.length > 0) {
          const hasAllDist = rawPts.every((p) => p.dist !== null);
          const computed = hasAllDist ? [] : computeCumulativeDistances(rawPts);
          finalShapes.set(
            shapeId,
            rawPts.map((pt, idx) => ({
              lat: pt.lat,
              lon: pt.lon,
              seq: pt.seq,
              dist: pt.dist ?? computed[idx] ?? 0,
            }))
          );
        }
      }

      db.exec('BEGIN');
      for (const [shapeId, pts] of finalShapes.entries()) {
        for (const pt of pts) {
          insertShape.run(shapeId, pt.lat, pt.lon, pt.seq, pt.dist);
        }
      }

      const insertMeta = db.prepare('INSERT OR REPLACE INTO metadata (key, value) VALUES (?, ?)');
      insertMeta.run('source', sourceLabel);
      insertMeta.run('generated_at', new Date().toISOString());
      insertMeta.run('bbox', JSON.stringify(bbox));
      db.exec('COMMIT');

      // 7. Cria índices após os inserts em massa e compacta o arquivo SQLite
      db.exec(TRANSIT_INDEXES_SQL);
      db.exec('VACUUM; ANALYZE;');
      return validateTransitDatabase(db, outputDbPath);
    } finally {
      db.close();
    }
  } finally {
    fs.rmSync(extractDir, { recursive: true, force: true });
  }
}
