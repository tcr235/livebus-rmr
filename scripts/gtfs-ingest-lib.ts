import fs from 'node:fs';
import path from 'node:path';

import AdmZip from 'adm-zip';
import Database from 'better-sqlite3';

import { RMR_BBOX, TRANSIT_SCHEMA_SQL } from '../src/data/db/schema';
import { classifyStopCategory } from '../src/domain/gtfs/stopClassifier';
import { parseGtfsTimeToSeconds } from '../src/domain/gtfs/time';
import type { BoundingBox } from '../src/domain/models/transit';

import { parseCsv, type CsvRow } from './csvParser';

export interface IngestSummary {
  outputDbPath: string;
  stopsCount: number;
  tiStopsCount: number;
  brtStopsCount: number;
  routesCount: number;
  tripsCount: number;
  stopTimesCount: number;
  shapesCount: number;
}

function readOptionalZipCsv(zip: AdmZip, filename: string): CsvRow[] {
  const entries = zip.getEntries();
  const entry = entries.find(
    (e) => !e.isDirectory && path.posix.basename(e.entryName.replace(/\\/g, '/')) === filename
  );
  if (!entry) {
    return [];
  }
  const text = entry.getData().toString('utf8');
  return parseCsv(text);
}

function readRequiredZipCsv(zip: AdmZip, filename: string): CsvRow[] {
  const rows = readOptionalZipCsv(zip, filename);
  if (rows.length === 0) {
    throw new Error(`Arquivo GTFS obrigatório ausente ou vazio no ZIP: ${filename}`);
  }
  return rows;
}

function isInsideBbox(lat: number, lon: number, bbox: BoundingBox): boolean {
  return (
    lat >= bbox.minLat &&
    lat <= bbox.maxLat &&
    lon >= bbox.minLon &&
    lon <= bbox.maxLon
  );
}

export function validateTransitDatabase(db: Database.Database, dbPath: string): IngestSummary {
  const count = (sql: string): number => {
    const row = db.prepare(sql).get() as { cnt: number };
    return row.cnt;
  };

  const stopsCount = count('SELECT COUNT(*) AS cnt FROM stops');
  const tiStopsCount = count("SELECT COUNT(*) AS cnt FROM stops WHERE stop_category = 'ti'");
  const brtStopsCount = count("SELECT COUNT(*) AS cnt FROM stops WHERE stop_category = 'brt'");
  const routesCount = count('SELECT COUNT(*) AS cnt FROM routes');
  const tripsCount = count('SELECT COUNT(*) AS cnt FROM trips');
  const stopTimesCount = count('SELECT COUNT(*) AS cnt FROM stop_times');
  const shapesCount = count('SELECT COUNT(*) AS cnt FROM shapes');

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
    routesCount,
    tripsCount,
    stopTimesCount,
    shapesCount,
  };
}

export function ingestGtfsZipToSqlite(
  zipPath: string,
  outputDbPath: string,
  bbox: BoundingBox = RMR_BBOX,
  sourceLabel = 'gtfs-zip'
): IngestSummary {
  if (!fs.existsSync(zipPath)) {
    throw new Error(`Arquivo GTFS ZIP não encontrado: ${zipPath}`);
  }

  const zip = new AdmZip(zipPath);
  const rawStops = readRequiredZipCsv(zip, 'stops.txt');
  const rawRoutes = readRequiredZipCsv(zip, 'routes.txt');
  const rawTrips = readRequiredZipCsv(zip, 'trips.txt');
  const rawStopTimes = readRequiredZipCsv(zip, 'stop_times.txt');
  const rawShapes = readOptionalZipCsv(zip, 'shapes.txt');
  const rawCalendar = readOptionalZipCsv(zip, 'calendar.txt');
  const rawCalendarDates = readOptionalZipCsv(zip, 'calendar_dates.txt');

  const allStopsMap = new Map<string, CsvRow>();
  const bboxStopIds = new Set<string>();

  for (const s of rawStops) {
    const stopId = s.stop_id;
    const lat = Number(s.stop_lat);
    const lon = Number(s.stop_lon);
    if (!stopId || !Number.isFinite(lat) || !Number.isFinite(lon)) {
      continue;
    }
    allStopsMap.set(stopId, s);
    if (isInsideBbox(lat, lon, bbox)) {
      bboxStopIds.add(stopId);
    }
  }

  if (bboxStopIds.size === 0) {
    throw new Error('Nenhuma parada encontrada dentro do bounding box de Recife e Olinda.');
  }

  const keptTripIds = new Set<string>();
  for (const st of rawStopTimes) {
    if (st.trip_id && st.stop_id && bboxStopIds.has(st.stop_id)) {
      keptTripIds.add(st.trip_id);
    }
  }

  const keptStopTimes = rawStopTimes.filter((st) => st.trip_id && keptTripIds.has(st.trip_id));
  const keptStopIds = new Set<string>(bboxStopIds);
  for (const st of keptStopTimes) {
    if (st.stop_id && allStopsMap.has(st.stop_id)) {
      keptStopIds.add(st.stop_id);
    }
  }

  const keptTrips = rawTrips.filter((t) => t.trip_id && keptTripIds.has(t.trip_id));
  const keptRouteIds = new Set<string>();
  const keptServiceIds = new Set<string>();
  const keptShapeIds = new Set<string>();

  for (const t of keptTrips) {
    if (t.route_id) keptRouteIds.add(t.route_id);
    if (t.service_id) keptServiceIds.add(t.service_id);
    if (t.shape_id) keptShapeIds.add(t.shape_id);
  }

  const keptRoutes = rawRoutes.filter((r) => r.route_id && keptRouteIds.has(r.route_id));
  const keptShapes = rawShapes.filter((sh) => sh.shape_id && keptShapeIds.has(sh.shape_id));
  const keptCalendar = rawCalendar.filter((c) => c.service_id && keptServiceIds.has(c.service_id));
  const keptCalendarDates = rawCalendarDates.filter(
    (cd) => cd.service_id && keptServiceIds.has(cd.service_id)
  );

  fs.mkdirSync(path.dirname(outputDbPath), { recursive: true });
  if (fs.existsSync(outputDbPath)) {
    fs.unlinkSync(outputDbPath);
  }

  const db = new Database(outputDbPath);
  try {
    db.pragma('journal_mode = OFF');
    db.pragma('synchronous = OFF');
    db.exec(TRANSIT_SCHEMA_SQL);

    const insertStop = db.prepare(`
      INSERT INTO stops (stop_id, stop_code, stop_name, stop_lat, stop_lon, location_type, stop_category)
      VALUES (?, ?, ?, ?, ?, ?, ?)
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
    const insertStopTime = db.prepare(`
      INSERT INTO stop_times (trip_id, stop_id, arrival_seconds, departure_seconds, stop_sequence, shape_dist_traveled)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const insertShape = db.prepare(`
      INSERT INTO shapes (shape_id, shape_pt_lat, shape_pt_lon, shape_pt_sequence, shape_dist_traveled)
      VALUES (?, ?, ?, ?, ?)
    `);
    const insertMeta = db.prepare(`
      INSERT OR REPLACE INTO metadata (key, value) VALUES (?, ?)
    `);

    const runTx = db.transaction(() => {
      for (const stopId of keptStopIds) {
        const s = allStopsMap.get(stopId);
        if (!s) continue;
        const locationType = s.location_type ? Number(s.location_type) : 0;
        const stopName = s.stop_name || `Parada ${stopId}`;
        insertStop.run(
          stopId,
          s.stop_code ? s.stop_code : null,
          stopName,
          Number(s.stop_lat),
          Number(s.stop_lon),
          Number.isFinite(locationType) ? locationType : 0,
          classifyStopCategory(stopName, locationType)
        );
      }

      for (const r of keptRoutes) {
        insertRoute.run(
          r.route_id,
          r.route_short_name || r.route_id,
          r.route_long_name || r.route_short_name || r.route_id,
          r.route_type ? Number(r.route_type) : 3,
          r.route_color ? r.route_color : null,
          r.route_text_color ? r.route_text_color : null
        );
      }

      for (const c of keptCalendar) {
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
      }

      for (const cd of keptCalendarDates) {
        insertCalendarDate.run(cd.service_id, cd.date, Number(cd.exception_type || 1));
      }

      for (const t of keptTrips) {
        insertTrip.run(
          t.trip_id,
          t.route_id,
          t.service_id,
          t.trip_headsign || '',
          t.direction_id ? Number(t.direction_id) : 0,
          t.shape_id ? t.shape_id : null
        );
      }

      for (const st of keptStopTimes) {
        if (!st.stop_id || !keptStopIds.has(st.stop_id)) continue;
        const arrivalRaw = st.arrival_time || st.departure_time;
        const departureRaw = st.departure_time || st.arrival_time;
        if (!arrivalRaw || !departureRaw) continue;

        const arrivalSeconds = parseGtfsTimeToSeconds(arrivalRaw);
        const departureSeconds = parseGtfsTimeToSeconds(departureRaw);
        const shapeDist =
          st.shape_dist_traveled !== undefined && st.shape_dist_traveled !== ''
            ? Number(st.shape_dist_traveled)
            : null;

        insertStopTime.run(
          st.trip_id,
          st.stop_id,
          arrivalSeconds,
          departureSeconds,
          Number(st.stop_sequence),
          shapeDist !== null && Number.isFinite(shapeDist) ? shapeDist : null
        );
      }

      for (const sh of keptShapes) {
        const dist =
          sh.shape_dist_traveled !== undefined && sh.shape_dist_traveled !== ''
            ? Number(sh.shape_dist_traveled)
            : null;
        insertShape.run(
          sh.shape_id,
          Number(sh.shape_pt_lat),
          Number(sh.shape_pt_lon),
          Number(sh.shape_pt_sequence),
          dist !== null && Number.isFinite(dist) ? dist : null
        );
      }

      insertMeta.run('source', sourceLabel);
      insertMeta.run('generated_at', new Date().toISOString());
      insertMeta.run('bbox', JSON.stringify(bbox));
    });

    runTx();
    db.exec('VACUUM; ANALYZE;');
    return validateTransitDatabase(db, outputDbPath);
  } finally {
    db.close();
  }
}
