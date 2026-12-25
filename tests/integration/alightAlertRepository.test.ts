import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { NodeSqliteExecutor } from '@/data/db/nodeSqliteAdapter';
import { RMR_BBOX } from '@/data/db/schema';
import { TransitRepository } from '@/data/db/transitRepository';
import {
  createInitialAlightProgress,
  evaluateAlightAlertStep,
  prepareAlightRouteGeometry,
} from '@/domain/alightAlert/proximityEngine';

import { ingestGtfsZipToSqlite } from '../../scripts/gtfs-ingest-lib';
import { generateSeedZip } from '../../scripts/gtfs-seed-dev';

describe('Integração SQLite real — Alerta de Desembarque (T11)', () => {
  let tempDir: string;
  let executor: NodeSqliteExecutor;
  let repo: TransitRepository;

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'busao-rmr-alight-db-'));
    const zipPath = path.join(tempDir, 'seed.zip');
    const dbPath = path.join(tempDir, 'transit.db');

    await generateSeedZip(zipPath, { useOsrm: false });
    await ingestGtfsZipToSqlite(zipPath, dbPath, {
      bbox: RMR_BBOX,
      sourceLabel: 'alight-test-seed',
      enrichSparseShapes: false,
    });

    executor = new NodeSqliteExecutor(dbPath, { readonly: true });
    repo = new TransitRepository(executor);
  });

  afterAll(async () => {
    await executor.closeAsync();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('carrega sequência oficial ordenada de stop_times filtrando paradas após o embarque', async () => {
    const sequence = await repo.getTripStopSequence({
      routeId: 'R2920',
      directionId: 0,
      boardStopId: 'TI_RIO_DOCE',
    });

    expect(sequence).not.toBeNull();
    expect(sequence!.routeShortName).toBe('2920');
    expect(sequence!.allTripStops.length).toBeGreaterThanOrEqual(4);
    expect(sequence!.stops.length).toBe(sequence!.allTripStops.length - 1);
    expect(sequence!.shape.length).toBeGreaterThanOrEqual(2);

    // Garante ordenação estritamente crescente por stop_sequence
    for (let i = 1; i < sequence!.allTripStops.length; i += 1) {
      expect(sequence!.allTripStops[i]!.stopSequence).toBeGreaterThan(
        sequence!.allTripStops[i - 1]!.stopSequence
      );
    }

    // Garante que nenhuma parada anterior ou igual ao embarque é retornada como opção de desembarque
    for (const stop of sequence!.stops) {
      expect(stop.stopSequence).toBeGreaterThan(sequence!.boardStopSequence);
    }
  });

  it('executa fallback por routeId/directionId e integra com a máquina de estados real', async () => {
    const sequence = await repo.getTripStopSequence({
      routeId: 'R2920',
      directionId: 0,
      tripId: 'TRIP_INEXISTENTE',
      boardStopId: 'TI_RIO_DOCE',
    });

    expect(sequence).not.toBeNull();
    const target = sequence!.stops[sequence!.stops.length - 1]!;
    const geom = prepareAlightRouteGeometry({
      sequence: sequence!,
      targetStopSequence: target.stopSequence,
    });
    let progress = createInitialAlightProgress(geom);
    expect(progress.stopsRemaining).toBe(sequence!.stops.length);
    expect(progress.stage).toBe('monitoring');

    // Simula chegada diretamente nas coordenadas reais da parada alvo
    const arrived = evaluateAlightAlertStep(geom, progress, {
      lat: target.stopLat,
      lon: target.stopLon,
      accuracyMeters: 12,
      timestampMs: 1000,
    });
    progress = arrived.state;

    expect(progress.stage).toBe('arrived');
    expect(progress.stopsRemaining).toBe(0);
    expect(arrived.events.map((e) => e.kind)).toEqual(['arrived_alert']);
  });
});
