import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { NodeSqliteExecutor } from '@/data/db/nodeSqliteAdapter';
import { RMR_BBOX, TRANSIT_SCHEMA_SQL } from '@/data/db/schema';
import { TransitRepository } from '@/data/db/transitRepository';
import { boundingBoxAroundPoint } from '@/domain/routing/walking';

import { ingestGtfsZipToSqlite } from '../../scripts/gtfs-ingest-lib';
import { generateSeedZip } from '../../scripts/gtfs-seed-dev';

describe('TransitRepository — Partidas Perto de Mim (SQLite Real)', () => {
  let tempDir: string;
  let transitExecutor: NodeSqliteExecutor;
  let transitRepo: TransitRepository;

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'busao-rmr-nearby-'));
    const zipPath = path.join(tempDir, 'seed.zip');
    const transitDbPath = path.join(tempDir, 'transit.db');

    await generateSeedZip(zipPath, { useOsrm: false });
    await ingestGtfsZipToSqlite(zipPath, transitDbPath, {
      bbox: RMR_BBOX,
      sourceLabel: 'nearby-test-seed',
      enrichSparseShapes: false,
    });

    transitExecutor = new NodeSqliteExecutor(transitDbPath, { readonly: true });
    transitRepo = new TransitRepository(transitExecutor);
  });

  afterAll(async () => {
    await transitExecutor.closeAsync();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('utiliza o índice espacial idx_stops_geo no EXPLAIN QUERY PLAN', async () => {
    const bbox = boundingBoxAroundPoint(-8.0598, -34.8887, 400);
    const planRows = await transitExecutor.getAllAsync<{ detail: string }>(
      `EXPLAIN QUERY PLAN
       SELECT stop_id, stop_code, stop_name, stop_lat, stop_lon, location_type, parent_station, stop_category
       FROM stops
       WHERE stop_lat BETWEEN ? AND ?
         AND stop_lon BETWEEN ? AND ?`,
      [bbox.minLat, bbox.maxLat, bbox.minLon, bbox.maxLon]
    );
    const planText = planRows.map((r) => r.detail).join(' ');
    expect(planText).toMatch(/idx_stops_geo/);
  });

  it('filtra paradas por raio no corredor Conde da Boa Vista e ordena por distância', async () => {
    // Ponto entre STOP_CONDE_BOA_VISTA (-8.0591, -34.8895) e BRT_BOA_VISTA (-8.0604, -34.8878)
    const centerLat = -8.0598;
    const centerLon = -34.8887;

    const within400 = await transitRepo.getStopsWithinRadius(centerLat, centerLon, 400);
    const ids400 = within400.map((s) => s.stop.stopId);
    expect(ids400).toContain('STOP_CONDE_BOA_VISTA');
    expect(ids400).toContain('BRT_BOA_VISTA');
    expect(ids400).not.toContain('TI_RIO_DOCE');

    for (let i = 1; i < within400.length; i += 1) {
      expect(within400[i]!.straightDistanceMeters).toBeGreaterThanOrEqual(
        within400[i - 1]!.straightDistanceMeters
      );
      expect(within400[i]!.straightDistanceMeters).toBeLessThanOrEqual(400);
    }

    const within250 = await transitRepo.getStopsWithinRadius(centerLat, centerLon, 250);
    const within800 = await transitRepo.getStopsWithinRadius(centerLat, centerLon, 800);
    expect(within800.length).toBeGreaterThanOrEqual(within400.length);
    expect(within400.length).toBeGreaterThanOrEqual(within250.length);
  });

  it('agrega partidas de múltiplas paradas no Derby durante o dia', async () => {
    // Segunda-feira 10:15 America/Recife === 13:15Z
    const morning = new Date('2026-12-07T13:15:00.000Z');
    const result = await transitRepo.getNearbyDepartures(-8.054, -34.8982, morning, {
      radiusMeters: 400,
    });

    const stopIds = result.stops.map((s) => s.stop.stopId);
    expect(stopIds).toContain('BRT_DERBY');
    expect(stopIds).toContain('STOP_DERBY_PRACA');
    expect(result.arrivals.length).toBeGreaterThan(0);

    const arrivalStopIds = new Set(result.arrivals.map((a) => a.stopId));
    expect(arrivalStopIds.has('BRT_DERBY')).toBe(true);
    expect(arrivalStopIds.has('STOP_DERBY_PRACA')).toBe(true);

    for (let i = 1; i < result.arrivals.length; i += 1) {
      expect(result.arrivals[i]!.etaSeconds).toBeGreaterThanOrEqual(
        result.arrivals[i - 1]!.etaSeconds
      );
    }
  });

  it('inclui partidas pós-meia-noite (>= 24:00:00) em America/Recife', async () => {
    // 2026-12-08 00:40 America/Recife === 03:40Z -> serviço de segunda-feira 20261207
    const postMidnight = new Date('2026-12-08T03:40:00.000Z');
    const result = await transitRepo.getNearbyDepartures(-7.9619, -34.8414, postMidnight, {
      radiusMeters: 400,
    });

    expect(result.stops.some((s) => s.stop.stopId === 'TI_RIO_DOCE')).toBe(true);
    expect(result.arrivals.length).toBeGreaterThan(0);
    expect(result.arrivals.some((a) => a.isPostMidnightService)).toBe(true);
  });

  it('resolve plataformas filhas (parent_station) em TI pai via stopIdAliasMap', async () => {
    const aliasDbPath = path.join(tempDir, 'alias.db');
    const exec = new NodeSqliteExecutor(aliasDbPath);
    try {
      await exec.execAsync(TRANSIT_SCHEMA_SQL);
      await exec.runAsync(
        `INSERT INTO stops (stop_id, stop_code, stop_name, stop_lat, stop_lon, location_type, parent_station, stop_category)
         VALUES ('TI_PAI', 'TI99', 'TI Teste', -8.0500, -34.8900, 1, NULL, 'ti')`
      );
      // Plataforma filha posicionada a ~450m para não cair direto no raio de 200m
      await exec.runAsync(
        `INSERT INTO stops (stop_id, stop_code, stop_name, stop_lat, stop_lon, location_type, parent_station, stop_category)
         VALUES ('TI_FILHA_1', 'P1', 'TI Teste - Plataforma A', -8.0540, -34.8900, 0, 'TI_PAI', 'ti')`
      );
      await exec.runAsync(
        `INSERT INTO routes (route_id, route_short_name, route_long_name, route_type)
         VALUES ('R999', '999', 'Linha Teste TI', 3)`
      );
      await exec.runAsync(
        `INSERT INTO calendar (service_id, monday, tuesday, wednesday, thursday, friday, saturday, sunday, start_date, end_date)
         VALUES ('SVC_ALL', 1, 1, 1, 1, 1, 1, 1, '20260101', '20271231')`
      );
      await exec.runAsync(
        `INSERT INTO trips (trip_id, route_id, service_id, trip_headsign, direction_id, shape_id)
         VALUES ('TRIP_1', 'R999', 'SVC_ALL', 'Centro', 0, NULL)`
      );
      await exec.runAsync(
        `INSERT INTO stop_times (trip_id, stop_id, arrival_seconds, departure_seconds, stop_sequence)
         VALUES ('TRIP_1', 'TI_FILHA_1', 37200, 37200, 1)`
      );

      const repo = new TransitRepository(exec);
      // 10:10 America/Recife (36600s) -> chegada em 37200s = +10 min
      const res = await repo.getNearbyDepartures(
        -8.0500,
        -34.8900,
        new Date('2026-12-07T13:10:00.000Z'),
        { radiusMeters: 200 }
      );

      expect(res.stops.map((s) => s.stop.stopId)).toEqual(['TI_PAI']);
      expect(res.stopIdAliasMap).toEqual({ TI_FILHA_1: 'TI_PAI' });
      expect(res.arrivals).toHaveLength(1);
      expect(res.arrivals[0]!.stopId).toBe('TI_FILHA_1');
      expect(res.arrivals[0]!.etaSeconds).toBe(600);
    } finally {
      await exec.closeAsync();
    }
  });
});
