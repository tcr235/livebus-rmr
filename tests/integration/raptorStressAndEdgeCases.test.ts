import fs from 'node:fs';
import path from 'node:path';

import { NodeSqliteExecutor } from '@/data/db/nodeSqliteAdapter';
import { TransitRepository } from '@/data/db/transitRepository';
import { SqliteRoutingDataSource } from '@/data/routing/sqliteRoutingDataSource';
import { categorizeRoutes } from '@/domain/routing/categorizeRoutes';
import { planTransitRoutes } from '@/domain/routing/raptor';

const OFFICIAL_DB_PATH = path.resolve(process.cwd(), 'assets/db/rmr-transit.db');
const hasOfficialDb = fs.existsSync(OFFICIAL_DB_PATH);
const BENCHMARK_BUDGET_MS = 500;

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
  'Estresse, Casos de Borda e Benchmark < 500ms no rmr-transit.db (T06)',
  () => {
    let exec: NodeSqliteExecutor;
    let dataSource: SqliteRoutingDataSource;

    beforeAll(async () => {
      exec = new NodeSqliteExecutor(OFFICIAL_DB_PATH, { readonly: true });
      const repo = new TransitRepository(exec);
      dataSource = new SqliteRoutingDataSource(exec, repo);

      await Promise.all([
        dataSource.getRoutePatternNetwork(),
        dataSource.getActiveServiceIdsForDate('20261209', 'wednesday'),
        dataSource.getActiveServiceIdsForDate('20261207', 'monday'),
        dataSource.getActiveServiceIdsForDate('20261208', 'tuesday'),
        dataSource.getActiveServiceIdsForDate('20261206', 'sunday'),
      ]);

      // Aquece o índice espacial e plano de consulta do SQLite antes dos benchmarks
      await planTransitRoutes(
        {
          origin: REAL_RMR_PAIRS[0].origin,
          destination: REAL_RMR_PAIRS[0].destination,
          now: new Date('2026-12-09T11:30:00.000Z'),
          maxWalkKm: null,
        },
        dataSource
      );
    });

    afterAll(async () => {
      await exec.closeAsync();
    });

    it('mantém tempo < 500ms para os 6 pares reais em dia útil típico e domingo', async () => {
      const scenarios = [
        // Quarta-feira 08:30 Recife (2026-12-08 é feriado municipal no Recife)
        { label: 'Quarta 08:30', now: new Date('2026-12-09T11:30:00.000Z') },
        // Domingo 15:30 Recife
        { label: 'Domingo 15:30', now: new Date('2026-12-06T18:30:00.000Z') },
      ];

      for (const scenario of scenarios) {
        for (const pair of REAL_RMR_PAIRS) {
          const t0 = performance.now();
          const routes = await planTransitRoutes(
            {
              origin: pair.origin,
              destination: pair.destination,
              now: scenario.now,
              maxWalkKm: null,
            },
            dataSource
          );
          const elapsedMs = performance.now() - t0;

          expect(routes.length).toBeGreaterThanOrEqual(1);
          expect(elapsedMs).toBeLessThan(BENCHMARK_BUDGET_MS);
        }
      }
    });

    it('retorna [] em < 50ms quando origem = destino ou distância < 50m no banco real', async () => {
      const weekdayMorning = new Date('2026-12-09T11:30:00.000Z');
      const cases = [
        { origin: REAL_RMR_PAIRS[0].origin, destination: REAL_RMR_PAIRS[0].origin },
        { origin: REAL_RMR_PAIRS[3].origin, destination: REAL_RMR_PAIRS[3].origin },
        {
          origin: { label: 'Ponto A', lat: -8.0522, lon: -34.9508 },
          destination: { label: 'Ponto B (~20m)', lat: -8.05238, lon: -34.9508 },
        },
      ];

      for (const c of cases) {
        const t0 = performance.now();
        const routes = await planTransitRoutes(
          { origin: c.origin, destination: c.destination, now: weekdayMorning, maxWalkKm: null },
          dataSource
        );
        const elapsedMs = performance.now() - t0;

        expect(routes).toEqual([]);
        expect(elapsedMs).toBeLessThan(50);
      }
    });

    it('encontra rotas reais na virada de meia-noite (23:50 -> 00:xx) e no carryover (00:10) em < 500ms', async () => {
      // Segunda 23:50 Recife -> virada para terça
      const monday2350 = new Date('2026-12-08T02:50:00.000Z');
      for (const pair of [REAL_RMR_PAIRS[0], REAL_RMR_PAIRS[1]]) {
        const t0 = performance.now();
        const routes = await planTransitRoutes(
          { origin: pair.origin, destination: pair.destination, now: monday2350, maxWalkKm: null },
          dataSource
        );
        const elapsedMs = performance.now() - t0;

        expect(routes.length).toBeGreaterThanOrEqual(1);
        expect(elapsedMs).toBeLessThan(BENCHMARK_BUDGET_MS);
        const overnight = routes.find(
          (r) => !r.isNextShiftFallback && r.arrivalSeconds >= 86400
        );
        expect(overnight).toBeDefined();
        expect(overnight!.arrivalSeconds).toBeGreaterThan(overnight!.departureSeconds);
        expect(overnight!.totalDurationSeconds).toBeGreaterThan(0);
        expect(overnight!.arrivalTime).toMatch(/^00:\d{2}$/);
      }

      // Terça 00:10 Recife (carryover de segunda com stop_times >= 86400)
      const tuesday0010 = new Date('2026-12-08T03:10:00.000Z');
      for (const pair of [REAL_RMR_PAIRS[1], REAL_RMR_PAIRS[0]]) {
        const t0 = performance.now();
        const routes = await planTransitRoutes(
          { origin: pair.origin, destination: pair.destination, now: tuesday0010, maxWalkKm: null },
          dataSource
        );
        const elapsedMs = performance.now() - t0;

        expect(routes.length).toBeGreaterThanOrEqual(1);
        expect(elapsedMs).toBeLessThan(BENCHMARK_BUDGET_MS);
        expect(routes.some((r) => !r.isNextShiftFallback)).toBe(true);
      }
    });

    it('preserva rotas de caminhada curta (<= 600m) no modo maxWalkKm = null em pares densos', async () => {
      const wednesdayMorning = new Date('2026-12-09T11:30:00.000Z');
      for (const pair of [REAL_RMR_PAIRS[0], REAL_RMR_PAIRS[1], REAL_RMR_PAIRS[4]]) {
        const t0 = performance.now();
        const routes = await planTransitRoutes(
          {
            origin: pair.origin,
            destination: pair.destination,
            now: wednesdayMorning,
            maxWalkKm: null,
            maxResults: 10,
          },
          dataSource
        );
        const elapsedMs = performance.now() - t0;

        expect(routes.length).toBeGreaterThanOrEqual(1);
        expect(elapsedMs).toBeLessThan(BENCHMARK_BUDGET_MS);

        const categorized = categorizeRoutes(routes);
        const minWalk = Math.min(...routes.map((r) => r.totalWalkMeters));
        expect(minWalk).toBeLessThanOrEqual(600);
        expect(categorized.winnersByCategory.least_walking?.totalWalkMeters).toBe(minWalk);
        expect(categorized.winnersByCategory.fastest).not.toBeNull();

        const allIds = [
          ...categorized.highlighted.map((c) => c.itinerary.id),
          ...categorized.remaining.map((r) => r.id),
        ];
        expect(new Set(allIds).size).toBe(allIds.length);
      }
    });

    it('respeita onlySingleFare: true em pares com integração TI/VEM em < 500ms', async () => {
      const wednesdayMorning = new Date('2026-12-09T11:30:00.000Z');
      for (const pair of [REAL_RMR_PAIRS[2], REAL_RMR_PAIRS[3]]) {
        const t0 = performance.now();
        const routes = await planTransitRoutes(
          {
            origin: pair.origin,
            destination: pair.destination,
            now: wednesdayMorning,
            maxWalkKm: null,
            onlySingleFare: true,
          },
          dataSource
        );
        const elapsedMs = performance.now() - t0;

        expect(routes.length).toBeGreaterThanOrEqual(1);
        expect(elapsedMs).toBeLessThan(BENCHMARK_BUDGET_MS);
        expect(routes.every((r) => r.fareInfo.isSingleFare && r.fareInfo.fareCount === 1)).toBe(
          true
        );
      }
    });
  }
);
