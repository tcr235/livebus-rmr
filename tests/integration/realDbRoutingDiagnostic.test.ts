import fs from 'node:fs';
import path from 'node:path';

import { NodeSqliteExecutor } from '@/data/db/nodeSqliteAdapter';
import { TransitRepository } from '@/data/db/transitRepository';
import { SqliteRoutingDataSource } from '@/data/routing/sqliteRoutingDataSource';
import { categorizeRoutes } from '@/domain/routing/categorizeRoutes';
import { planTransitRoutes } from '@/domain/routing/raptor';

const OFFICIAL_DB_PATH = path.resolve(process.cwd(), 'assets/db/rmr-transit.db');
const hasOfficialDb = fs.existsSync(OFFICIAL_DB_PATH);

const REAL_RMR_PAIRS = [
  {
    name: 'UFPE / Várzea -> Boa Vista',
    origin: { label: 'UFPE / Várzea', lat: -8.0522, lon: -34.9508 },
    destination: { label: 'Av. Conde da Boa Vista', lat: -8.0591, lon: -34.8895 },
  },
  {
    name: 'Bairro Novo (Olinda) -> Derby',
    origin: { label: 'Av. Getúlio Vargas - Bairro Novo', lat: -7.9975, lon: -34.8419 },
    destination: { label: 'Praça do Derby', lat: -8.0545, lon: -34.8989 },
  },
  {
    name: 'Casa Amarela -> Boa Viagem',
    origin: { label: 'Av. Norte - Casa Amarela', lat: -8.0265, lon: -34.9178 },
    destination: { label: 'Av. Conselheiro Aguiar - Boa Viagem', lat: -8.126, lon: -34.8992 },
  },
  {
    name: 'TI Rio Doce -> TI CDU',
    origin: { label: 'TI Rio Doce', lat: -7.96072, lon: -34.85103 },
    destination: { label: 'TI CDU', lat: -8.03883, lon: -34.943 },
  },
  {
    name: 'Rua da Aurora -> Shopping Recife',
    origin: { label: 'Rua da Aurora', lat: -8.0598, lon: -34.8794 },
    destination: { label: 'Shopping Recife', lat: -8.1189, lon: -34.9044 },
  },
  {
    name: 'Espinheiro -> Praça do Carmo (Olinda)',
    origin: { label: 'Rua do Espinheiro', lat: -8.041, lon: -34.894 },
    destination: { label: 'Praça do Carmo', lat: -8.0128, lon: -34.8479 },
  },
] as const;

(hasOfficialDb ? describe : describe.skip)(
  'Diagnóstico Real no Banco Grande Recife (assets/db/rmr-transit.db)',
  () => {
    let exec: NodeSqliteExecutor;
    let dataSource: SqliteRoutingDataSource;

    beforeAll(async () => {
      exec = new NodeSqliteExecutor(OFFICIAL_DB_PATH, { readonly: true });
      const repo = new TransitRepository(exec);
      dataSource = new SqliteRoutingDataSource(exec, repo);
      // Aquece o grafo de padrões e calendário em memória (executado na montagem/primeira busca)
      await Promise.all([
        dataSource.getRoutePatternNetwork(),
        dataSource.getActiveServiceIdsForDate('20261206', 'sunday'),
      ]);
      // Aquece o índice espacial de nós
      await planTransitRoutes(
        {
          origin: REAL_RMR_PAIRS[0].origin,
          destination: REAL_RMR_PAIRS[0].destination,
          now: new Date('2026-12-06T18:30:00.000Z'),
          maxWalkKm: null,
        },
        dataSource
      );
    });

    afterAll(async () => {
      await exec.closeAsync();
    });

    it('encontra rotas em < 2000ms para 6 pares reais de Recife e Olinda com maxWalkKm = null', async () => {
      const sundayAfternoon = new Date('2026-12-06T18:30:00.000Z'); // 15:30 America/Recife

      for (const pair of REAL_RMR_PAIRS) {
        const t0 = Date.now();
        const routes = await planTransitRoutes(
          {
            origin: pair.origin,
            destination: pair.destination,
            now: sundayAfternoon,
            maxWalkKm: null,
          },
          dataSource
        );
        const elapsedMs = Date.now() - t0;

        expect(routes.length).toBeGreaterThanOrEqual(1);
        expect(elapsedMs).toBeLessThan(2000);

        const categorized = categorizeRoutes(routes);
        const totalRendered = categorized.highlighted.length + categorized.remaining.length;
        expect(totalRendered).toBe(routes.length);
      }
    });

    it('preserva até 10 rotas Pareto-diversas e categoriza sem duplicatas', async () => {
      const weekdayMorning = new Date('2026-12-07T11:30:00.000Z'); // 08:30 America/Recife
      const routes = await planTransitRoutes(
        {
          origin: REAL_RMR_PAIRS[0].origin,
          destination: REAL_RMR_PAIRS[0].destination,
          now: weekdayMorning,
          maxWalkKm: null,
          maxResults: 10,
        },
        dataSource
      );

      expect(routes.length).toBeGreaterThanOrEqual(8);
      const categorized = categorizeRoutes(routes);
      expect(categorized.highlighted.length).toBeGreaterThanOrEqual(2);
      expect(categorized.remaining.length).toBeGreaterThanOrEqual(1);
      // Garante presença de rota com caminhada mais curta (<= 600 m) junto das expressas no modo Sem limite
      const minWalk = Math.min(...routes.map((r) => r.totalWalkMeters));
      expect(minWalk).toBeLessThanOrEqual(600);
      expect(categorized.winnersByCategory.least_walking?.totalWalkMeters).toBe(minWalk);
      const allIds = [
        ...categorized.highlighted.map((c) => c.itinerary.id),
        ...categorized.remaining.map((r) => r.id),
      ];
      expect(new Set(allIds).size).toBe(allIds.length);
    });

    it('mantém rotas disponíveis via fallback de calendário mesmo fora de [start_date, end_date]', async () => {
      const expiredFuture = new Date('2028-01-05T13:00:00.000Z'); // Quarta-feira após end_date oficial
      const routes = await planTransitRoutes(
        {
          origin: REAL_RMR_PAIRS[2].origin,
          destination: REAL_RMR_PAIRS[2].destination,
          now: expiredFuture,
          maxWalkKm: null,
        },
        dataSource
      );
      expect(routes.length).toBeGreaterThanOrEqual(1);
    });
  }
);
