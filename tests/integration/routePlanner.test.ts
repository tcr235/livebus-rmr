import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { NodeSqliteExecutor } from '@/data/db/nodeSqliteAdapter';
import { RMR_BBOX } from '@/data/db/schema';
import { TransitRepository } from '@/data/db/transitRepository';
import { SqliteRoutingDataSource } from '@/data/routing/sqliteRoutingDataSource';
import { planTransitRoutes } from '@/domain/routing/raptor';

import { ingestGtfsZipToSqlite } from '../../scripts/gtfs-ingest-lib';
import { generateSeedZip } from '../../scripts/gtfs-seed-dev';

describe('Planejador de Rotas RAPTOR (Integração com SQLite Real)', () => {
  let tempDir: string;
  let transitExecutor: NodeSqliteExecutor;
  let transitRepo: TransitRepository;
  let dataSource: SqliteRoutingDataSource;

  // Segunda-feira 10:00 America/Recife === 13:00Z
  const morningNow = new Date('2026-12-07T13:00:00.000Z');

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'busao-rmr-route-'));
    const zipPath = path.join(tempDir, 'seed.zip');
    const dbPath = path.join(tempDir, 'transit.db');

    await generateSeedZip(zipPath, { useOsrm: false });
    await ingestGtfsZipToSqlite(zipPath, dbPath, {
      bbox: RMR_BBOX,
      sourceLabel: 'route-test-seed',
      enrichSparseShapes: false,
    });

    transitExecutor = new NodeSqliteExecutor(dbPath, { readonly: true });
    transitRepo = new TransitRepository(transitExecutor);
    dataSource = new SqliteRoutingDataSource(transitExecutor, transitRepo);
  });

  afterAll(async () => {
    await transitExecutor.closeAsync();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('encontra rota direta (1 passagem · Direto) entre Casa Caiada e Conde da Boa Vista com polilinha real', async () => {
    const routes = await planTransitRoutes(
      {
        origin: { label: 'Casa Caiada', lat: -7.9792, lon: -34.8386 },
        destination: { label: 'Conde da Boa Vista', lat: -8.0593, lon: -34.8897 },
        now: morningNow,
        maxWalkKm: 1.0,
      },
      dataSource
    );

    expect(routes.length).toBeGreaterThanOrEqual(1);
    const bestDirect = routes.find((r) => r.busCount === 1);
    expect(bestDirect).toBeDefined();
    expect(bestDirect!.fareInfo.kind).toBe('direct');
    expect(bestDirect!.fareInfo.fareCount).toBe(1);
    expect(bestDirect!.totalWalkMeters).toBeLessThanOrEqual(1000);

    const busLeg = bestDirect!.legs.find((l) => l.kind === 'bus');
    expect(busLeg?.kind).toBe('bus');
    if (busLeg?.kind === 'bus') {
      expect(busLeg.geometry.length).toBeGreaterThan(2);
    }
  });

  it('encontra rota com baldeação em TI mantendo 1 passagem (Integração física TI)', async () => {
    // TI Rio Doce -> Boa Viagem (exige baldeação em TI PE-15 / TI Joana Bezerra via 1909 + 2040 ou 2920 + 2040 em TI CDU)
    const routes = await planTransitRoutes(
      {
        origin: { label: 'Próximo TI Rio Doce', lat: -7.9621, lon: -34.8416 },
        destination: { label: 'Boa Viagem Praça', lat: -8.1262, lon: -34.8994 },
        now: morningNow,
        maxWalkKm: 1.0,
      },
      dataSource
    );

    expect(routes.length).toBeGreaterThanOrEqual(1);
    const tiIntegrated = routes.find((r) => r.fareInfo.kind === 'physical_ti');
    expect(tiIntegrated).toBeDefined();
    expect(tiIntegrated!.busCount).toBe(2);
    expect(tiIntegrated!.fareInfo.fareCount).toBe(1);
    expect(tiIntegrated!.fareInfo.isSingleFare).toBe(true);
    expect(tiIntegrated!.totalWalkMeters).toBeLessThanOrEqual(1000);
  });

  it('respeita rigorosamente maxWalkKm quando a origem está distante da parada mais próxima', async () => {
    // Ponto deslocado ~600m a pé (> 0.3 km, < 1.2 km) da Praça do Derby (-8.0545, -34.8989)
    const originFarFromStop = { label: 'Ponto Afastado', lat: -8.0590, lon: -34.9010 };
    const dest = { label: 'TI CDU', lat: -8.0537, lon: -34.9469 };

    const tooTight = await planTransitRoutes(
      { origin: originFarFromStop, destination: dest, now: morningNow, maxWalkKm: 0.5 },
      dataSource
    );
    expect(tooTight).toEqual([]);

    const enoughWalk = await planTransitRoutes(
      { origin: originFarFromStop, destination: dest, now: morningNow, maxWalkKm: 1.5 },
      dataSource
    );
    expect(enoughWalk.length).toBeGreaterThanOrEqual(1);
    expect(enoughWalk.every((r) => r.totalWalkMeters <= 1500)).toBe(true);
  });
});
