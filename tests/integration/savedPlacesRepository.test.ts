import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { NodeSqliteExecutor } from '@/data/db/nodeSqliteAdapter';
import { SavedPlacesRepository } from '@/data/db/savedPlacesRepository';
import { RMR_BBOX } from '@/data/db/schema';
import { TransitRepository } from '@/data/db/transitRepository';
import { SqliteRoutingDataSource } from '@/data/routing/sqliteRoutingDataSource';
import { planTransitRoutes } from '@/domain/routing/raptor';
import { savedPlaceToEndpoint } from '@/domain/savedPlaces/savedPlaces';
import { useSavedPlacesStore } from '@/store/savedPlacesStore';

import { ingestGtfsZipToSqlite } from '../../scripts/gtfs-ingest-lib';
import { generateSeedZip } from '../../scripts/gtfs-seed-dev';

describe('Lugares salvos (better-sqlite3 real + RAPTOR local)', () => {
  let tempDir: string;
  let userDbPath: string;
  let transitExecutor: NodeSqliteExecutor;
  let dataSource: SqliteRoutingDataSource;

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'busao-rmr-saved-places-'));
    const zipPath = path.join(tempDir, 'seed.zip');
    const transitDbPath = path.join(tempDir, 'transit.db');
    userDbPath = path.join(tempDir, 'user.db');
    await generateSeedZip(zipPath, { useOsrm: false });
    await ingestGtfsZipToSqlite(zipPath, transitDbPath, {
      bbox: RMR_BBOX,
      sourceLabel: 'saved-places-seed',
      enrichSparseShapes: false,
    });
    transitExecutor = new NodeSqliteExecutor(transitDbPath, { readonly: true });
    dataSource = new SqliteRoutingDataSource(transitExecutor, new TransitRepository(transitExecutor));
  });

  afterAll(async () => {
    await transitExecutor.closeAsync();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('persiste lugares entre reaberturas do rmr-user.db e aplica unicidade no SQL', async () => {
    const first = new NodeSqliteExecutor(userDbPath);
    const repo = new SavedPlacesRepository(first);
    useSavedPlacesStore.getState().reset();
    await useSavedPlacesStore.getState().loadPlaces(repo);
    await useSavedPlacesStore.getState().addPlace(repo, {
      name: 'Casa', kind: 'home', address: 'Casa Caiada, Olinda', lat: -7.9792, lon: -34.8386,
    });
    await useSavedPlacesStore.getState().addPlace(repo, {
      name: 'Trabalho', kind: 'work', lat: -8.0593, lon: -34.8897,
    });
    await expect(
      repo.insertPlace({ name: 'casa', kind: 'other', lat: -8, lon: -34.9 })
    ).rejects.toThrow(/UNIQUE/);
    await first.closeAsync();

    const second = new NodeSqliteExecutor(userDbPath);
    const reopened = new SavedPlacesRepository(second);
    const places = await reopened.listPlaces();
    expect(places.map((p) => [p.name, p.kind])).toEqual([['Casa', 'home'], ['Trabalho', 'work']]);
    expect(await reopened.getPlaceByKind('home')).toMatchObject({ lat: -7.9792, address: 'Casa Caiada, Olinda' });
    expect(await reopened.getPlaceByKind('school')).toBeNull();
    await second.closeAsync();
  });

  it('planeja "Me leve pra casa" via RAPTOR a partir de coordenadas salvas reais', async () => {
    const executor = new NodeSqliteExecutor(userDbPath);
    const repo = new SavedPlacesRepository(executor);
    const homePlace = await repo.getPlaceByKind('home');
    expect(homePlace).not.toBeNull();

    // Segunda-feira 10:00 America/Recife === 13:00Z; origem = "localização atual" no Centro.
    const routes = await planTransitRoutes(
      {
        origin: { label: 'Sua localização', lat: -8.0593, lon: -34.8897, isCurrentLocation: true },
        destination: savedPlaceToEndpoint(homePlace!),
        now: new Date('2026-12-07T13:00:00.000Z'),
        maxWalkKm: 1.0,
      },
      dataSource
    );
    await executor.closeAsync();

    expect(routes.length).toBeGreaterThanOrEqual(1);
    expect(routes[0]!.legs.some((l) => l.kind === 'bus')).toBe(true);
  });
});
