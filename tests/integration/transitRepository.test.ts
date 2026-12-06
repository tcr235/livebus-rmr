import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { FavoritesRepository } from '@/data/db/favoritesRepository';
import { NodeSqliteExecutor } from '@/data/db/nodeSqliteAdapter';
import { RMR_BBOX } from '@/data/db/schema';
import { TransitRepository } from '@/data/db/transitRepository';

import { ingestGtfsZipToSqlite } from '../../scripts/gtfs-ingest-lib';
import { generateSeedZip } from '../../scripts/gtfs-seed-dev';

describe('TransitRepository & FavoritesRepository (SQLite Real)', () => {
  let tempDir: string;
  let transitExecutor: NodeSqliteExecutor;
  let userExecutor: NodeSqliteExecutor;
  let transitRepo: TransitRepository;
  let favoritesRepo: FavoritesRepository;

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'busao-rmr-repo-'));
    const zipPath = path.join(tempDir, 'seed.zip');
    const transitDbPath = path.join(tempDir, 'transit.db');
    const userDbPath = path.join(tempDir, 'user.db');

    await generateSeedZip(zipPath, { useOsrm: false });
    await ingestGtfsZipToSqlite(zipPath, transitDbPath, {
      bbox: RMR_BBOX,
      sourceLabel: 'test-seed',
      enrichSparseShapes: false,
    });

    transitExecutor = new NodeSqliteExecutor(transitDbPath, { readonly: true });
    userExecutor = new NodeSqliteExecutor(userDbPath);
    transitRepo = new TransitRepository(transitExecutor);
    favoritesRepo = new FavoritesRepository(userExecutor);
    await favoritesRepo.initUserSchema();
  });

  afterAll(async () => {
    await transitExecutor.closeAsync();
    await userExecutor.closeAsync();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('retorna paradas dentro do bounding box com classificação TI/BRT/Stop', async () => {
    const stops = await transitRepo.getStopsInBoundingBox(RMR_BBOX);
    expect(stops.length).toBeGreaterThan(25);
    expect(stops.some((s) => s.stopCategory === 'ti' && s.stopName === 'TI Rio Doce')).toBe(true);
    expect(stops.some((s) => s.stopCategory === 'brt')).toBe(true);
    expect(stops.some((s) => s.stopCategory === 'stop')).toBe(true);
  });

  it('busca paradas e linhas por nome ou número', async () => {
    const tiResults = await transitRepo.searchStopsAndRoutes('TI Rio Doce');
    expect(tiResults[0]?.kind).toBe('stop');
    if (tiResults[0]?.kind === 'stop') {
      expect(tiResults[0].stop.stopName).toBe('TI Rio Doce');
    }

    const lineResults = await transitRepo.searchStopsAndRoutes('2920');
    expect(lineResults[0]?.kind).toBe('route');
    if (lineResults[0]?.kind === 'route') {
      expect(lineResults[0].route.routeShortName).toBe('2920');
    }
  });

  it('ordena próximas chegadas crescentemente, filtra por linha e respeita pós-meia-noite', async () => {
    // Segunda-feira 14:00 America/Recife === 17:00Z
    const afternoon = new Date('2026-12-07T17:00:00.000Z');
    const arrivals = await transitRepo.getUpcomingArrivalsForStop('TI_RIO_DOCE', afternoon);
    expect(arrivals.length).toBeGreaterThan(0);

    for (let i = 1; i < arrivals.length; i += 1) {
      expect(arrivals[i]!.etaSeconds).toBeGreaterThanOrEqual(arrivals[i - 1]!.etaSeconds);
    }

    const filtered = await transitRepo.getUpcomingArrivalsForStop('TI_RIO_DOCE', afternoon, {
      routeIds: ['R2920'],
    });
    expect(filtered.length).toBeGreaterThan(0);
    expect(filtered.every((a) => a.routeId === 'R2920')).toBe(true);

    // Madrugada 00:40 America/Recife (2026-12-08 03:40Z) -> viagens >= 24:00 do dia 07
    const postMidnight = new Date('2026-12-08T03:40:00.000Z');
    const nightArrivals = await transitRepo.getUpcomingArrivalsForStop('TI_RIO_DOCE', postMidnight);
    expect(nightArrivals.length).toBeGreaterThan(0);
    expect(nightArrivals.some((a) => a.isPostMidnightService)).toBe(true);
  });

  it('retorna a grade completa do dia para uma parada e linha', async () => {
    const afternoon = new Date('2026-12-07T17:00:00.000Z');
    const schedule = await transitRepo.getFullDayScheduleForStopLine('TI_RIO_DOCE', 'R2920', afternoon);
    expect(schedule.length).toBeGreaterThan(50);
    expect(schedule.some((e) => e.isPast)).toBe(true);
    expect(schedule.some((e) => !e.isPast)).toBe(true);
  });

  it('persiste paradas e linhas favoritas no banco do usuário', async () => {
    expect(await favoritesRepo.toggleFavoriteStop('TI_RIO_DOCE')).toBe(true);
    expect(await favoritesRepo.toggleFavoriteRoute('R2920')).toBe(true);

    expect(await favoritesRepo.getFavoriteStopIds()).toEqual(['TI_RIO_DOCE']);
    expect(await favoritesRepo.getFavoriteRouteIds()).toEqual(['R2920']);

    expect(await favoritesRepo.toggleFavoriteRoute('R2920')).toBe(false);
    expect(await favoritesRepo.getFavoriteRouteIds()).toEqual([]);
  });
});
