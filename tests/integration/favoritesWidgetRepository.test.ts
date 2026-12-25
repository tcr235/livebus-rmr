import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { FavoritesRepository } from '@/data/db/favoritesRepository';
import { NodeSqliteExecutor } from '@/data/db/nodeSqliteAdapter';
import { RMR_BBOX } from '@/data/db/schema';
import { TransitRepository } from '@/data/db/transitRepository';
import { loadWidgetConfig, saveWidgetConfig } from '@/data/widget/widgetConfigRepository';
import { loadFavoritesWidgetPayload } from '@/data/widget/widgetDataService';
import { WIDGET_SOURCE_LABEL } from '@/domain/widget/types';

import { ingestGtfsZipToSqlite } from '../../scripts/gtfs-ingest-lib';
import { generateSeedZip } from '../../scripts/gtfs-seed-dev';

describe('Widget de tela inicial — integração SQLite real (T13)', () => {
  let tempDir: string;
  let transitExecutor: NodeSqliteExecutor;
  let userExecutor: NodeSqliteExecutor;
  let transitRepo: TransitRepository;
  let favoritesRepo: FavoritesRepository;

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'busao-rmr-widget-db-'));
    const zipPath = path.join(tempDir, 'seed.zip');
    const transitDbPath = path.join(tempDir, 'transit.db');
    const userDbPath = path.join(tempDir, 'user.db');

    await generateSeedZip(zipPath, { useOsrm: false });
    await ingestGtfsZipToSqlite(zipPath, transitDbPath, {
      bbox: RMR_BBOX,
      sourceLabel: 'widget-test-seed',
      enrichSparseShapes: false,
    });

    transitExecutor = new NodeSqliteExecutor(transitDbPath, { readonly: true });
    userExecutor = new NodeSqliteExecutor(userDbPath);
    transitRepo = new TransitRepository(transitExecutor);
    favoritesRepo = new FavoritesRepository(userExecutor);
    await favoritesRepo.initUserSchema();
  });

  beforeEach(async () => {
    await userExecutor.execAsync(
      'DELETE FROM user_favorite_stops; DELETE FROM user_favorite_routes; DELETE FROM user_preferences;'
    );
  });

  afterAll(async () => {
    await transitExecutor.closeAsync();
    await userExecutor.closeAsync();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('retorna estado vazio quando não há paradas nem linhas favoritas', async () => {
    const now = new Date('2026-12-07T13:15:00.000Z');
    const result = await loadFavoritesWidgetPayload({ transitRepo, favoritesRepo, now });

    expect(result.payload.isEmpty).toBe(true);
    expect(result.payload.emptyReason).toBe('no_favorites');
    expect(result.payload.sourceLabel).toBe(WIDGET_SOURCE_LABEL);
    expect(result.payload.blocks).toEqual([]);
  });

  it('cruza paradas favoritas com stop_times reais (dia útil e madrugada >= 24:00:00 em America/Recife)', async () => {
    await favoritesRepo.toggleFavoriteStop('TI_RIO_DOCE');
    await favoritesRepo.toggleFavoriteStop('BRT_DERBY');

    // Segunda-feira 10:15 America/Recife === 13:15Z
    const morning = new Date('2026-12-07T13:15:00.000Z');
    const resMorning = await loadFavoritesWidgetPayload({ transitRepo, favoritesRepo, now: morning });

    expect(resMorning.payload.isEmpty).toBe(false);
    expect(resMorning.payload.sourceLabel).toBe('Estimado · Tabela');
    expect(resMorning.payload.blocks).toHaveLength(2);
    for (const block of resMorning.payload.blocks) {
      expect(block.departures.length).toBeGreaterThan(0);
      expect(block.departures.length).toBeLessThanOrEqual(3);
      for (let i = 1; i < block.departures.length; i += 1) {
        expect(block.departures[i]!.etaSeconds).toBeGreaterThanOrEqual(
          block.departures[i - 1]!.etaSeconds
        );
      }
    }

    // 2026-12-08 00:40 America/Recife === 03:40Z -> serviço de segunda-feira com viagens >= 24:00:00
    const postMidnight = new Date('2026-12-08T03:40:00.000Z');
    const resNight = await loadFavoritesWidgetPayload({
      transitRepo,
      favoritesRepo,
      now: postMidnight,
    });
    const rioDoceBlock = resNight.payload.blocks.find((b) => b.stopId === 'TI_RIO_DOCE');
    expect(rioDoceBlock).toBeDefined();
    expect(rioDoceBlock!.departures.length).toBeGreaterThan(0);
    expect(rioDoceBlock!.departures.some((d) => d.isPostMidnightService)).toBe(true);
  });

  it('respeita seleção explícita de parada e filtro de linha salvos em user_preferences', async () => {
    await favoritesRepo.toggleFavoriteStop('TI_RIO_DOCE');
    await favoritesRepo.toggleFavoriteStop('BRT_DERBY');
    await favoritesRepo.toggleFavoriteRoute('R2920');

    await saveWidgetConfig(favoritesRepo, {
      selectedStopIds: ['TI_RIO_DOCE'],
      onlyFavoriteRoutes: true,
      selectedRouteIds: ['R2920'],
    });

    const loadedConfig = await loadWidgetConfig(favoritesRepo);
    expect(loadedConfig).toEqual({
      selectedStopIds: ['TI_RIO_DOCE'],
      onlyFavoriteRoutes: true,
      selectedRouteIds: ['R2920'],
    });

    const res = await loadFavoritesWidgetPayload({
      transitRepo,
      favoritesRepo,
      now: new Date('2026-12-07T13:15:00.000Z'),
    });

    expect(res.payload.blocks).toHaveLength(1);
    expect(res.payload.blocks[0]!.stopId).toBe('TI_RIO_DOCE');
    expect(res.payload.blocks[0]!.departures.length).toBeGreaterThan(0);
    expect(res.payload.blocks[0]!.departures.every((d) => d.routeId === 'R2920')).toBe(true);
  });

  it('faz fallback para paradas principais quando o usuário favoritou apenas linhas', async () => {
    await favoritesRepo.toggleFavoriteRoute('R2920');

    const res = await loadFavoritesWidgetPayload({
      transitRepo,
      favoritesRepo,
      now: new Date('2026-12-07T13:15:00.000Z'),
    });

    expect(res.favoriteStops).toEqual([]);
    expect(res.favoriteRoutes.map((r) => r.routeId)).toEqual(['R2920']);
    expect(res.payload.blocks.length).toBeGreaterThanOrEqual(1);
    expect(res.payload.blocks.length).toBeLessThanOrEqual(2);
    for (const block of res.payload.blocks) {
      expect(block.departures.every((d) => d.routeId === 'R2920')).toBe(true);
    }
  });
});
