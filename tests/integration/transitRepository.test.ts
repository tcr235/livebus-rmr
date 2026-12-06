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

    // Zoom < 15: apenas TI/BRT no viewport do Derby (exclui paradas comuns e paradas distantes)
    const derbyBox = { minLat: -8.062, maxLat: -8.046, minLon: -34.905, maxLon: -34.890 };
    const tiBrtOnly = await transitRepo.getStopsInBoundingBox(derbyBox, {
      categories: ['ti', 'brt'],
    });
    expect(tiBrtOnly.some((s) => s.stopId === 'BRT_DERBY')).toBe(true);
    expect(tiBrtOnly.some((s) => s.stopCategory === 'stop')).toBe(false);
    expect(tiBrtOnly.some((s) => s.stopId === 'TI_RIO_DOCE')).toBe(false);

    // Zoom >= 15: inclui paradas comuns apenas dentro do viewport do Derby
    const derbyWithRegular = await transitRepo.getStopsInBoundingBox(derbyBox, {
      categories: ['ti', 'brt', 'stop'],
    });
    expect(derbyWithRegular.some((s) => s.stopId === 'STOP_DERBY_PRACA')).toBe(true);
    expect(derbyWithRegular.some((s) => s.stopId === 'STOP_CASA_CAIADA')).toBe(false);

    // Zoom < 10.5: array vazio sem consultar paradas
    const zoomOut = await transitRepo.getStopsInBoundingBox(RMR_BBOX, { categories: [] });
    expect(zoomOut).toEqual([]);
  });

  it('busca paradas e linhas nos dois sentidos (Ida e Volta) com geometria por sentido', async () => {
    const tiResults = await transitRepo.searchStopsAndRoutes('TI Rio Doce');
    expect(tiResults[0]?.kind).toBe('stop');
    if (tiResults[0]?.kind === 'stop') {
      expect(tiResults[0].stop.stopName).toBe('TI Rio Doce');
    }

    const lineResults = await transitRepo.searchStopsAndRoutes('2920');
    const routeDirs = lineResults.filter((r) => r.kind === 'route');
    expect(routeDirs.length).toBeGreaterThanOrEqual(2);
    expect(routeDirs.some((r) => r.kind === 'route' && r.directionId === 0 && r.directionTag === 'Ida')).toBe(
      true
    );
    expect(routeDirs.some((r) => r.kind === 'route' && r.directionId === 1 && r.directionTag === 'Volta')).toBe(
      true
    );

    const volta = routeDirs.find((r) => r.kind === 'route' && r.directionId === 1);
    if (volta?.kind === 'route') {
      expect(volta.directionLabel).toContain('TI CDU');
      expect(volta.directionLabel).toContain('TI Rio Doce');
      const geo = await transitRepo.getRouteDirectionGeometry(
        volta.route.routeId,
        volta.directionId,
        volta.shapeId
      );
      expect(geo.shape.length).toBeGreaterThan(2);
      expect(geo.stops[0]?.stopId).toBe('TI_CDU');
      expect(geo.stops[geo.stops.length - 1]?.stopId).toBe('TI_RIO_DOCE');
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
