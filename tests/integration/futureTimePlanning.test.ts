import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { NodeSqliteExecutor } from '@/data/db/nodeSqliteAdapter';
import { RMR_BBOX } from '@/data/db/schema';
import { TransitRepository } from '@/data/db/transitRepository';
import { SqliteRoutingDataSource } from '@/data/routing/sqliteRoutingDataSource';
import { findLastDepartureKeys } from '@/domain/schedule/lastDeparture';
import { planTransitRoutesForTimeSpec } from '@/domain/routing/planTimeSpec';
import type { RoutePlanRequest } from '@/domain/routing/types';

import { ingestGtfsZipToSqlite } from '../../scripts/gtfs-ingest-lib';
import { generateSeedZip } from '../../scripts/gtfs-seed-dev';

describe('Planejamento por horário futuro e tipo de dia (SQLite real)', () => {
  let tempDir: string;
  let executor: NodeSqliteExecutor;
  let repo: TransitRepository;
  let dataSource: SqliteRoutingDataSource;

  // Segunda-feira 10:00 America/Recife
  const monday = new Date('2026-12-07T13:00:00.000Z');

  const request: RoutePlanRequest = {
    origin: { label: 'Casa Caiada', lat: -7.9792, lon: -34.8386 },
    destination: { label: 'Conde da Boa Vista', lat: -8.0593, lon: -34.8897 },
    now: monday,
    maxWalkKm: 1.0,
  };

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'busao-rmr-future-'));
    const zipPath = path.join(tempDir, 'seed.zip');
    const dbPath = path.join(tempDir, 'transit.db');
    await generateSeedZip(zipPath, { useOsrm: false });
    await ingestGtfsZipToSqlite(zipPath, dbPath, {
      bbox: RMR_BBOX,
      sourceLabel: 'future-time-seed',
      enrichSparseShapes: false,
    });
    executor = new NodeSqliteExecutor(dbPath, { readonly: true });
    repo = new TransitRepository(executor);
    dataSource = new SqliteRoutingDataSource(executor, repo);
  });

  afterAll(async () => {
    await executor.closeAsync();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('a grade de domingo tem menos partidas que a de dia útil (frota reduzida)', async () => {
    const weekday = await repo.getFullDayScheduleForStopLine('TI_RIO_DOCE', 'R2920', monday, undefined, 'weekday');
    const sunday = await repo.getFullDayScheduleForStopLine('TI_RIO_DOCE', 'R2920', monday, undefined, 'sunday');
    expect(weekday.length).toBeGreaterThan(0);
    expect(sunday.length).toBeGreaterThan(0);
    expect(sunday.length).toBeLessThan(weekday.length);
    // Dias futuros nunca marcam partidas como passadas
    expect(sunday.every((e) => !e.isPast)).toBe(true);
  });

  it('respeita calendar_dates: feriado 25/12/2026 (sexta) usa o serviço de domingo', async () => {
    const holiday = new Date('2026-12-25T15:00:00.000Z');
    const today = await repo.getFullDayScheduleForStopLine('TI_RIO_DOCE', 'R2920', holiday, undefined, 'today');
    const sunday = await repo.getFullDayScheduleForStopLine('TI_RIO_DOCE', 'R2920', monday, undefined, 'sunday');
    expect(today.length).toBe(sunday.length);
  });

  it('detecta o último ônibus por sentido na grade completa', async () => {
    const schedule = await repo.getFullDayScheduleForStopLine('TI_RIO_DOCE', 'R2920', monday, undefined, 'weekday');
    const keys = findLastDepartureKeys(schedule);
    const directions = new Set(schedule.map((e) => e.directionId));
    expect(keys.size).toBe(directions.size);
    const maxSeconds = Math.max(...schedule.map((e) => e.arrivalSeconds));
    expect(schedule.some((e) => e.arrivalSeconds === maxSeconds && keys.has(`${e.tripId}-${e.arrivalSeconds}`))).toBe(true);
  });

  it('"Sair às" no domingo retorna itinerários a partir do horário escolhido', async () => {
    const sundayRoutes = await planTransitRoutesForTimeSpec(request, dataSource, {
      mode: 'depart',
      dayType: 'sunday',
      secondsOfDay: 9 * 3600,
    });
    const weekdayRoutes = await planTransitRoutesForTimeSpec(request, dataSource, {
      mode: 'depart',
      dayType: 'weekday',
      secondsOfDay: 9 * 3600,
    });
    expect(sundayRoutes.length).toBeGreaterThan(0);
    expect(weekdayRoutes.length).toBeGreaterThan(0);
    for (const it of [...sundayRoutes, ...weekdayRoutes]) {
      expect(it.departureSeconds).toBeGreaterThanOrEqual(9 * 3600 - 60);
      expect(it.scheduleNotice).toMatch(/Horário programado|Sem ônibus/);
    }
    // Frotas diferentes: os horários de partida do melhor itinerário diferem entre dia útil e domingo
    const sig = (list: typeof sundayRoutes) => list.map((r) => r.departureSeconds).join(',');
    expect(sig(sundayRoutes)).not.toBe(sig(weekdayRoutes));
  });

  it('"Chegar até 11:00" só retorna itinerários que chegam até 11:00 e prioriza saída mais tardia', async () => {
    const target = 11 * 3600;
    for (const dayType of ['weekday', 'sunday'] as const) {
      const routes = await planTransitRoutesForTimeSpec(request, dataSource, {
        mode: 'arrive',
        dayType,
        secondsOfDay: target,
      });
      expect(routes.length).toBeGreaterThan(0);
      for (const it of routes) {
        expect(it.arrivalSeconds).toBeLessThanOrEqual(target);
        expect(it.isNextShiftFallback).toBeFalsy();
      }
      for (let i = 1; i < routes.length; i += 1) {
        expect(routes[i]!.departureSeconds).toBeLessThanOrEqual(routes[i - 1]!.departureSeconds);
      }
    }
  });
});
