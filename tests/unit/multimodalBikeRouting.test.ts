import type { BikeStation } from '@/domain/models/micromobility';
import type { Stop } from '@/domain/models/transit';
import { categorizeRoutes, filterCategorizedRoutes } from '@/domain/routing/categorizeRoutes';
import { planMultimodalBikeRoutes } from '@/domain/routing/multimodalBikeRouter';
import type { BusLeg, PlannedItinerary, RoutingDataSource } from '@/domain/routing/types';

function makeStop(id: string, name: string, lat: number, lon: number): Stop {
  return {
    stopId: id,
    stopCode: id,
    stopName: name,
    stopLat: lat,
    stopLon: lon,
    locationType: 0,
    parentStation: null,
    stopCategory: 'stop',
  };
}

function makeStation(id: string, name: string, lat: number, lon: number, freeBikes = 6): BikeStation {
  return {
    id,
    name,
    lat,
    lon,
    freeBikes,
    emptySlots: 6,
    address: name,
    lastUpdated: 1_700_000_000_000,
    isRealtime: true,
  };
}

function makeBusLeg(routeShortName: string): BusLeg {
  return {
    kind: 'bus',
    routeId: routeShortName,
    routeShortName,
    routeLongName: `Linha ${routeShortName}`,
    tripId: `T_${routeShortName}`,
    directionId: 0,
    directionTag: 'Ida',
    tripHeadsign: 'Centro',
    shapeId: null,
    boardStop: makeStop('SB', 'Parada A', -8.01, -34.86),
    alightStop: makeStop('SA', 'Parada B', -8.06, -34.88),
    boardSeconds: 36000,
    alightSeconds: 37200,
    boardTime: '10:00',
    alightTime: '10:20',
    durationSeconds: 1200,
    stopCount: 5,
    geometry: [],
  };
}

function makeBusItinerary(id: string, durationSec: number, walkMeters: number, fareCount = 1): PlannedItinerary {
  return {
    id,
    legs: [makeBusLeg(id)],
    totalDurationSeconds: durationSec,
    totalWalkMeters: walkMeters,
    totalWalkSeconds: Math.round(walkMeters / 1.25),
    busCount: 1,
    transfersCount: 0,
    departureSeconds: 36000,
    arrivalSeconds: 36000 + durationSec,
    departureTime: '10:00',
    arrivalTime: '10:30',
    fareInfo: {
      kind: 'direct',
      fareCount,
      isSingleFare: fareCount === 1,
      badgeLabel: `${fareCount} passagem · Direto`,
      badgeTone: 'success',
      note: null,
    },
    scoreSeconds: durationSec + Math.round(walkMeters * 0.25),
    highlights: [],
  };
}

describe('Roteamento Multimodal Ônibus + Bike e Promoção de Categoria', () => {
  it('categorizeRoutes coloca Bike+Bus em Bônus quando não vence categoria e promove ao superar Ônibus', () => {
    const busFast = makeBusItinerary('bus-fast', 1500, 700, 1);
    const busShortWalk = makeBusItinerary('bus-walk', 2100, 250, 1);

    const bikeNonWinner: PlannedItinerary = {
      ...makeBusItinerary('bike-bonus', 1800, 420, 1),
      isMultimodalBike: true,
      fareInfo: {
        kind: 'direct',
        fareCount: 1,
        isSingleFare: true,
        hasBikeRental: true,
        badgeLabel: '1 passagem + Bike PE',
        badgeTone: 'info',
        note: 'Inclui Bike PE',
      },
    };

    const resBonusOnly = categorizeRoutes([busFast, busShortWalk, bikeNonWinner]);
    expect(resBonusOnly.highlighted.every((c) => !c.itinerary.isMultimodalBike)).toBe(true);
    expect(resBonusOnly.bonusBike.map((b) => b.id)).toEqual(['bike-bonus']);

    const filterBonus = filterCategorizedRoutes(resBonusOnly, 'multimodal_bike');
    expect(filterBonus.bonusBike.map((b) => b.id)).toEqual(['bike-bonus']);

    // Agora Bike+Bus é estritamente MAIS RÁPIDA (1100s < 1500s) -> promovida ao destaque e removida de Bônus
    const bikeFastWinner: PlannedItinerary = {
      ...bikeNonWinner,
      id: 'bike-fastest-winner',
      totalDurationSeconds: 1100,
      scoreSeconds: 1100,
    };

    const resPromoted = categorizeRoutes([busFast, busShortWalk, bikeFastWinner]);
    expect(resPromoted.winnersByCategory.fastest?.id).toBe('bike-fastest-winner');
    expect(resPromoted.highlighted[0]!.itinerary.id).toBe('bike-fastest-winner');
    expect(resPromoted.bonusBike).toEqual([]);
  });

  it('planMultimodalBikeRoutes encontra First-mile Bike + Ônibus com custo explícito e respeita maxWalkKm a pé', async () => {
    // Origem (-8.000, -34.850) a 180m da Estação Bike 1 (-8.0014, -34.850)
    // Estação Bike 2 (-8.015, -34.850) fica ~1.5km ao sul junto à Parada Troncal (-8.0155, -34.850)
    // Ônibus leva da Parada Troncal até o Destino (-8.080, -34.900)
    const st1 = makeStation('ST1', 'Estação Bike Origem', -8.0014, -34.85, 5);
    const st2 = makeStation('ST2', 'Estação Bike Troncal', -8.015, -34.85, 3);
    const stopTroncal = makeStop('STOP_T', 'Parada Troncal', -8.0155, -34.85);
    const stopDest = makeStop('STOP_D', 'Parada Destino', -8.0802, -34.9);

    const ds: RoutingDataSource = {
      getStopsInBoundingBox: async (b) =>
        [stopTroncal, stopDest].filter(
          (s) =>
            s.stopLat >= b.minLat &&
            s.stopLat <= b.maxLat &&
            s.stopLon >= b.minLon &&
            s.stopLon <= b.maxLon
        ),
      getSiblingStationStops: async () => [],
      getActiveServiceIdsForDate: async () => ['S1'],
      getUpcomingDeparturesFromStops: async ({ stopIds, minDepartureSeconds, maxDepartureSeconds }) => {
        const dep = 36900; // 10:15
        if (stopIds.includes('STOP_T') && dep >= minDepartureSeconds && dep <= maxDepartureSeconds) {
          return [
            {
              tripId: 'T_TRONCAL',
              routeId: 'R_500',
              routeShortName: '500',
              routeLongName: 'Troncal Sul',
              directionId: 0,
              tripHeadsign: 'Destino',
              shapeId: null,
              boardStopId: 'STOP_T',
              boardStopSequence: 1,
              arrivalSeconds: dep,
              departureSeconds: dep,
            },
          ];
        }
        return [];
      },
      getTripStopTimesWithStops: async () =>
        new Map([
          [
            'T_TRONCAL',
            {
              tripId: 'T_TRONCAL',
              stopTimes: [
                { tripId: 'T_TRONCAL', stopId: 'STOP_T', arrivalSeconds: 36900, departureSeconds: 36900, stopSequence: 1, shapeDistTraveled: 0 },
                { tripId: 'T_TRONCAL', stopId: 'STOP_D', arrivalSeconds: 38100, departureSeconds: 38100, stopSequence: 2, shapeDistTraveled: 8000 },
              ],
              stopsById: new Map([['STOP_T', stopTroncal], ['STOP_D', stopDest]]),
            },
          ],
        ]),
      getShapePoints: async () => [],
    };

    const multimodal = await planMultimodalBikeRoutes({
      request: {
        origin: { label: 'Origem', lat: -8.0, lon: -34.85 },
        destination: { label: 'Destino', lat: -8.08, lon: -34.9 },
        now: new Date('2026-12-07T13:00:00.000Z'), // 10:00 Recife
        maxWalkKm: 0.6,
      },
      dataSource: ds,
      bikeStations: [st1, st2],
    });

    expect(multimodal).toHaveLength(1);
    expect(multimodal[0]!.isMultimodalBike).toBe(true);
    expect(multimodal[0]!.fareInfo.hasBikeRental).toBe(true);
    expect(multimodal[0]!.fareInfo.badgeLabel).toBe('1 passagem + Bike PE');
    expect(multimodal[0]!.legs.some((l) => l.kind === 'bike')).toBe(true);
    expect(multimodal[0]!.totalWalkMeters).toBeLessThanOrEqual(600);
  });
});
