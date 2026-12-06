import {
  categorizeRoutes,
  filterCategorizedRoutes,
  ROUTE_CATEGORY_ORDER,
} from '@/domain/routing/categorizeRoutes';
import { rankAndDeduplicateItineraries } from '@/domain/routing/scoring';
import type { BusLeg, FareIntegrationInfo, PlannedItinerary } from '@/domain/routing/types';
import type { Stop } from '@/domain/models/transit';

function makeStop(id: string, name: string): Stop {
  return {
    stopId: id,
    stopCode: id,
    stopName: name,
    stopLat: -8.05,
    stopLon: -34.9,
    locationType: 0,
    parentStation: null,
    stopCategory: 'stop',
  };
}

function makeBusLeg(routeId: string, routeShortName: string, directionId = 0): BusLeg {
  return {
    kind: 'bus',
    routeId,
    routeShortName,
    routeLongName: `Linha ${routeShortName}`,
    tripId: `T_${routeId}`,
    directionId,
    directionTag: directionId === 1 ? 'Volta' : 'Ida',
    tripHeadsign: 'Centro',
    shapeId: `SH_${routeId}`,
    boardStop: makeStop('S1', 'Parada A'),
    alightStop: makeStop('S2', 'Parada B'),
    boardSeconds: 36000,
    alightSeconds: 37200,
    boardTime: '10:00',
    alightTime: '10:20',
    durationSeconds: 1200,
    stopCount: 5,
    geometry: [],
  };
}

function makeItinerary(params: {
  id: string;
  routeSig?: string[];
  durationSec: number;
  walkMeters: number;
  transfers: number;
  fareInfo: FareIntegrationInfo;
  scoreSeconds: number;
}): PlannedItinerary {
  const routes =
    params.routeSig ??
    Array.from({ length: params.transfers + 1 }, (_, idx) => `R_${params.id}_${idx}`);

  return {
    id: params.id,
    legs: routes.map((r) => makeBusLeg(r, r)),
    totalDurationSeconds: params.durationSec,
    totalWalkMeters: params.walkMeters,
    totalWalkSeconds: Math.round(params.walkMeters / 1.25),
    busCount: routes.length,
    transfersCount: params.transfers,
    departureSeconds: 36000,
    arrivalSeconds: 36000 + params.durationSec,
    departureTime: '10:00',
    arrivalTime: '10:30',
    fareInfo: params.fareInfo,
    scoreSeconds: params.scoreSeconds,
    highlights: [],
  };
}

const DIRECT_FARE: FareIntegrationInfo = {
  kind: 'direct',
  fareCount: 1,
  isSingleFare: true,
  badgeLabel: '1 passagem · Direto',
  badgeTone: 'success',
  note: null,
};

const TI_FARE: FareIntegrationInfo = {
  kind: 'physical_ti',
  fareCount: 1,
  isSingleFare: true,
  badgeLabel: '1 passagem · Integração TI',
  badgeTone: 'success',
  note: null,
};

const TEMPORAL_FARE: FareIntegrationInfo = {
  kind: 'temporal_vem',
  fareCount: 1,
  isSingleFare: true,
  badgeLabel: '1 passagem · Integração VEM',
  badgeTone: 'info',
  note: null,
};

const TWO_FARES: FareIntegrationInfo = {
  kind: 'no_integration',
  fareCount: 2,
  isSingleFare: false,
  badgeLabel: '2 passagens',
  badgeTone: 'warning',
  note: null,
};

describe('categorizeRoutes e preservação Pareto', () => {
  it('identifica 4 vencedores distintos e envia demais rotas para Outras opções sem duplicar', () => {
    const fastest = makeItinerary({
      id: 'it-fast',
      durationSec: 1200,
      walkMeters: 900,
      transfers: 1,
      fareInfo: TWO_FARES,
      scoreSeconds: 2100,
    });
    const leastWalk = makeItinerary({
      id: 'it-walk',
      durationSec: 1800,
      walkMeters: 120,
      transfers: 1,
      fareInfo: TWO_FARES,
      scoreSeconds: 2400,
    });
    const cheapest = makeItinerary({
      id: 'it-cheap',
      durationSec: 1700,
      walkMeters: 500,
      transfers: 1,
      fareInfo: TI_FARE,
      scoreSeconds: 2250,
    });
    const fewestTransfers = makeItinerary({
      id: 'it-direct',
      durationSec: 1500,
      walkMeters: 600,
      transfers: 0,
      fareInfo: { ...DIRECT_FARE, fareCount: 2, isSingleFare: false }, // força cheapest vencer por TI_FARE acima
      scoreSeconds: 2150,
    });
    const extra1 = makeItinerary({
      id: 'it-extra-1',
      durationSec: 2000,
      walkMeters: 700,
      transfers: 1,
      fareInfo: TEMPORAL_FARE,
      scoreSeconds: 2300,
    });
    const extra2 = makeItinerary({
      id: 'it-extra-2',
      durationSec: 2400,
      walkMeters: 850,
      transfers: 2,
      fareInfo: TWO_FARES,
      scoreSeconds: 2900,
    });

    const result = categorizeRoutes([
      extra2,
      leastWalk,
      fastest,
      extra1,
      cheapest,
      fewestTransfers,
    ]);

    expect(result.winnersByCategory.fastest?.id).toBe('it-fast');
    expect(result.winnersByCategory.least_walking?.id).toBe('it-walk');
    expect(result.winnersByCategory.cheapest?.id).toBe('it-cheap');
    expect(result.winnersByCategory.fewest_transfers?.id).toBe('it-direct');

    expect(result.highlighted.map((c) => c.itinerary.id)).toEqual([
      'it-fast',
      'it-walk',
      'it-cheap',
      'it-direct',
    ]);
    expect(result.remaining.map((r) => r.id)).toEqual(['it-extra-1', 'it-extra-2']);
  });

  it('deduplica quando uma mesma rota vence múltiplas categorias e agrupa selos no card único', () => {
    const superstar = makeItinerary({
      id: 'it-star',
      durationSec: 1100,
      walkMeters: 650,
      transfers: 0,
      fareInfo: DIRECT_FARE,
      scoreSeconds: 1100,
    });
    const shortWalk = makeItinerary({
      id: 'it-short-walk',
      durationSec: 1650,
      walkMeters: 150,
      transfers: 1,
      fareInfo: TI_FARE,
      scoreSeconds: 1900,
    });
    const another = makeItinerary({
      id: 'it-other',
      durationSec: 2100,
      walkMeters: 800,
      transfers: 1,
      fareInfo: TEMPORAL_FARE,
      scoreSeconds: 2300,
    });

    const result = categorizeRoutes([another, shortWalk, superstar]);

    expect(result.highlighted).toHaveLength(2);
    expect(result.highlighted[0]!.itinerary.id).toBe('it-star');
    expect(result.highlighted[0]!.categories).toEqual(['fastest', 'cheapest', 'fewest_transfers']);
    expect(result.highlighted[1]!.itinerary.id).toBe('it-short-walk');
    expect(result.highlighted[1]!.categories).toEqual(['least_walking']);
    expect(result.remaining.map((r) => r.id)).toEqual(['it-other']);
  });

  it('aplica desempates corretos em duração, passagens, tipo de integração e filtro por categoria', () => {
    const tieFastCheap = makeItinerary({
      id: 'it-a',
      durationSec: 1500,
      walkMeters: 400,
      transfers: 1,
      fareInfo: TI_FARE,
      scoreSeconds: 1900,
    });
    const tieFastExpensive = makeItinerary({
      id: 'it-b',
      durationSec: 1500,
      walkMeters: 200,
      transfers: 1,
      fareInfo: TWO_FARES,
      scoreSeconds: 2200,
    });
    const tieFastTemporal = makeItinerary({
      id: 'it-c',
      durationSec: 1500,
      walkMeters: 500,
      transfers: 1,
      fareInfo: TEMPORAL_FARE,
      scoreSeconds: 1950,
    });

    const categorized = categorizeRoutes([tieFastExpensive, tieFastTemporal, tieFastCheap]);

    // Mais rápida: empate 1500s -> 1 passagem vence 2 -> TI vence temporal (ou igual walk: it-a tem 400m vs 500m)
    expect(categorized.winnersByCategory.fastest?.id).toBe('it-a');
    // Mais econômica: TI/direto vence integração temporal quando duração empata
    expect(categorized.winnersByCategory.cheapest?.id).toBe('it-a');
    // Menos caminhada: 200m vence
    expect(categorized.winnersByCategory.least_walking?.id).toBe('it-b');

    const onlyWalk = filterCategorizedRoutes(categorized, 'least_walking');
    expect(onlyWalk.highlighted).toHaveLength(1);
    expect(onlyWalk.highlighted[0]!.itinerary.id).toBe('it-b');
    expect(onlyWalk.remaining).toEqual([]);

    expect(ROUTE_CATEGORY_ORDER).toEqual([
      'fastest',
      'least_walking',
      'cheapest',
      'fewest_transfers',
    ]);
  });

  it('rankAndDeduplicateItineraries preserva vencedores Pareto mesmo quando há mais de 10 opções', () => {
    const candidates: PlannedItinerary[] = [];
    for (let i = 0; i < 12; i += 1) {
      candidates.push(
        makeItinerary({
          id: `it-norm-${i}`,
          routeSig: [`R${i}`],
          durationSec: 1500 + i * 30,
          walkMeters: 700 + i * 10,
          transfers: 1,
          fareInfo: TWO_FARES,
          scoreSeconds: 1800 + i * 30,
        })
      );
    }

    // Opção muito menos caminhada, porém com score um pouco maior que os top 10
    const bestWalker = makeItinerary({
      id: 'it-pareto-walker',
      routeSig: ['RWALK'],
      durationSec: 2100,
      walkMeters: 90,
      transfers: 1,
      fareInfo: TWO_FARES,
      scoreSeconds: 2600,
    });
    // Opção tarifa única que também perderia no corte ingênuo por score
    const bestEconomical = makeItinerary({
      id: 'it-pareto-cheap',
      routeSig: ['RCHEAP'],
      durationSec: 2200,
      walkMeters: 650,
      transfers: 0,
      fareInfo: DIRECT_FARE,
      scoreSeconds: 2650,
    });

    const ranked = rankAndDeduplicateItineraries([...candidates, bestWalker, bestEconomical], {
      maxResults: 10,
    });

    const ids = ranked.map((r) => r.id);
    expect(ranked).toHaveLength(10);
    expect(ids).toContain('it-pareto-walker');
    expect(ids).toContain('it-pareto-cheap');
  });
});
