import type { DayOfWeekKey, Stop, StopTime } from '@/domain/models/transit';
import { categorizeRoutes } from '@/domain/routing/categorizeRoutes';
import { classifyFareIntegration } from '@/domain/routing/fareIntegration';
import { MIN_TRANSIT_TRIP_DISTANCE_METERS, planTransitRoutes } from '@/domain/routing/raptor';
import type {
  BusLeg,
  RoutePattern,
  RoutingDataSource,
  RoutingDepartureCandidate,
} from '@/domain/routing/types';

function makeStop(
  stopId: string,
  stopName: string,
  lat: number,
  lon: number,
  category: Stop['stopCategory'] = 'stop',
  parentStation: string | null = null
): Stop {
  return {
    stopId,
    stopCode: null,
    stopName,
    stopLat: lat,
    stopLon: lon,
    locationType: category === 'ti' && !parentStation ? 1 : 0,
    parentStation,
    stopCategory: category,
  };
}

interface SyntheticTrip {
  tripId: string;
  routeId: string;
  routeShortName: string;
  routeLongName: string;
  directionId: number;
  serviceId: string;
  stops: { stop: Stop; seconds: number }[];
}

function makeBusLeg(params: {
  routeId: string;
  shortName: string;
  boardStop: Stop;
  alightStop: Stop;
  boardSeconds: number;
  alightSeconds: number;
}): BusLeg {
  return {
    kind: 'bus',
    routeId: params.routeId,
    routeShortName: params.shortName,
    routeLongName: `Linha ${params.shortName}`,
    tripId: `T_${params.routeId}`,
    directionId: 0,
    directionTag: 'Ida',
    tripHeadsign: params.alightStop.stopName,
    shapeId: null,
    boardStop: params.boardStop,
    alightStop: params.alightStop,
    boardSeconds: params.boardSeconds,
    alightSeconds: params.alightSeconds,
    boardTime: '10:00',
    alightTime: '10:30',
    durationSeconds: Math.max(60, params.alightSeconds - params.boardSeconds),
    stopCount: 2,
    geometry: [],
  };
}

function createSyntheticDataSource(params: {
  stops: Stop[];
  trips: SyntheticTrip[];
  servicesByDay: Partial<Record<DayOfWeekKey, string[]>>;
  includePatternNetwork: boolean;
}): RoutingDataSource {
  const stopsById = new Map<string, Stop>();
  for (const s of params.stops) {
    stopsById.set(s.stopId, s);
  }

  const tripById = new Map<string, SyntheticTrip>();
  for (const t of params.trips) {
    tripById.set(t.tripId, t);
  }

  const toCandidate = (trip: SyntheticTrip, idx: number): RoutingDepartureCandidate => {
    const entry = trip.stops[idx]!;
    return {
      tripId: trip.tripId,
      routeId: trip.routeId,
      routeShortName: trip.routeShortName,
      routeLongName: trip.routeLongName,
      directionId: trip.directionId,
      tripHeadsign: trip.stops[trip.stops.length - 1]!.stop.stopName,
      shapeId: null,
      boardStopId: entry.stop.stopId,
      boardStopSequence: idx + 1,
      arrivalSeconds: entry.seconds,
      departureSeconds: entry.seconds,
    };
  };

  const base: RoutingDataSource = {
    getStopsInBoundingBox: async (bbox) =>
      params.stops.filter(
        (s) =>
          s.stopLat >= bbox.minLat &&
          s.stopLat <= bbox.maxLat &&
          s.stopLon >= bbox.minLon &&
          s.stopLon <= bbox.maxLon
      ),
    getSiblingStationStops: async (stopIds) => {
      const parentKeys = new Set<string>();
      for (const id of stopIds) {
        const s = stopsById.get(id);
        if (!s) continue;
        if (s.parentStation) parentKeys.add(s.parentStation);
        if (s.locationType === 1 || s.stopCategory === 'ti' || s.stopCategory === 'brt') {
          parentKeys.add(s.stopId);
        }
      }
      if (parentKeys.size === 0) return [];
      return params.stops.filter(
        (s) => (s.parentStation && parentKeys.has(s.parentStation)) || parentKeys.has(s.stopId)
      );
    },
    getActiveServiceIdsForDate: async (_dateStr, dayOfWeek) => params.servicesByDay[dayOfWeek] ?? [],
    getUpcomingDeparturesFromStops: async ({
      stopIds,
      serviceIds,
      minDepartureSeconds,
      maxDepartureSeconds,
    }) => {
      const stopSet = new Set(stopIds);
      const serviceSet = new Set(serviceIds);
      const out: RoutingDepartureCandidate[] = [];
      for (const trip of params.trips) {
        if (!serviceSet.has(trip.serviceId)) continue;
        for (let i = 0; i < trip.stops.length - 1; i += 1) {
          const entry = trip.stops[i]!;
          if (
            stopSet.has(entry.stop.stopId) &&
            entry.seconds >= minDepartureSeconds &&
            entry.seconds <= maxDepartureSeconds
          ) {
            out.push(toCandidate(trip, i));
          }
        }
      }
      return out.sort((a, b) => a.departureSeconds - b.departureSeconds);
    },
    getTripStopTimesWithStops: async (tripIds) => {
      const map = new Map();
      for (const tid of tripIds) {
        const trip = tripById.get(tid);
        if (!trip) continue;
        const stopTimes: StopTime[] = trip.stops.map((entry, idx) => ({
          tripId: trip.tripId,
          stopId: entry.stop.stopId,
          arrivalSeconds: entry.seconds,
          departureSeconds: entry.seconds,
          stopSequence: idx + 1,
          shapeDistTraveled: idx * 1000,
        }));
        const localStops = new Map<string, Stop>();
        for (const entry of trip.stops) {
          localStops.set(entry.stop.stopId, entry.stop);
        }
        map.set(tid, { tripId: tid, stopTimes, stopsById: localStops });
      }
      return map;
    },
    getShapePoints: async () => [],
  };

  if (!params.includePatternNetwork) {
    return base;
  }

  const patternsByKey = new Map<string, RoutePattern>();
  for (const trip of params.trips) {
    const key = `${trip.routeId}:${trip.directionId}`;
    if (patternsByKey.has(key)) continue;
    const baseSec = trip.stops[0]!.seconds;
    patternsByKey.set(key, {
      routeId: trip.routeId,
      routeShortName: trip.routeShortName,
      routeLongName: trip.routeLongName,
      directionId: trip.directionId,
      tripHeadsign: trip.stops[trip.stops.length - 1]!.stop.stopName,
      shapeId: null,
      stopIds: trip.stops.map((x) => x.stop.stopId),
      stopSeqs: trip.stops.map((_, idx) => idx + 1),
      avgOffsetSeconds: trip.stops.map((x) => Math.max(0, x.seconds - baseSec)),
    });
  }

  return {
    ...base,
    getRoutePatternNetwork: async () => ({
      stopsById,
      patterns: Array.from(patternsByKey.values()),
    }),
    getNextDepartureForRouteStop: async ({
      routeId,
      directionId,
      stopId,
      serviceIds,
      minDepartureSeconds,
      maxDepartureSeconds,
    }) => {
      const serviceSet = new Set(serviceIds);
      const candidates: RoutingDepartureCandidate[] = [];
      for (const trip of params.trips) {
        if (
          trip.routeId !== routeId ||
          trip.directionId !== directionId ||
          !serviceSet.has(trip.serviceId)
        ) {
          continue;
        }
        for (let i = 0; i < trip.stops.length - 1; i += 1) {
          const entry = trip.stops[i]!;
          if (
            entry.stop.stopId === stopId &&
            entry.seconds >= minDepartureSeconds &&
            entry.seconds <= maxDepartureSeconds
          ) {
            candidates.push(toCandidate(trip, i));
          }
        }
      }
      candidates.sort((a, b) => a.departureSeconds - b.departureSeconds);
      return candidates[0] ?? null;
    },
    getTripStopTimesForPair: async ({ tripId, boardStopSequence, alightStopId }) => {
      const trip = tripById.get(tripId);
      if (!trip) return null;
      const alightIdx = trip.stops.findIndex(
        (entry, idx) => idx + 1 > boardStopSequence && entry.stop.stopId === alightStopId
      );
      if (alightIdx < 0) return null;
      const stopTimes: StopTime[] = trip.stops
        .filter((_, idx) => idx + 1 >= boardStopSequence)
        .map((entry, offset) => ({
          tripId: trip.tripId,
          stopId: entry.stop.stopId,
          arrivalSeconds: entry.seconds,
          departureSeconds: entry.seconds,
          stopSequence: boardStopSequence + offset,
          shapeDistTraveled: offset * 1000,
        }));
      const localStops = new Map<string, Stop>();
      for (const entry of trip.stops) {
        localStops.set(entry.stop.stopId, entry.stop);
      }
      return {
        alightSeconds: trip.stops[alightIdx]!.seconds,
        alightStopSequence: alightIdx + 1,
        stopTimes,
        stopsById: localStops,
      };
    },
  };
}

const engines = [
  { name: 'Pattern-Guided RAPTOR', includePatternNetwork: true },
  { name: 'Legacy RAPTOR', includePatternNetwork: false },
] as const;

describe('RAPTOR — Testes de Estresse e Casos de Borda (T06)', () => {
  describe.each(engines)('$name', ({ includePatternNetwork }) => {
    it('retorna [] imediatamente quando origem = destino, mesmo stopId, distância < 50m ou NaN', async () => {
      const sA = makeStop('SA', 'Parada A', -8.05, -34.89);
      const sB = makeStop('SB', 'Parada B', -8.07, -34.91);
      const ds = createSyntheticDataSource({
        stops: [sA, sB],
        trips: [
          {
            tripId: 'T1',
            routeId: 'R1',
            routeShortName: '100',
            routeLongName: 'Teste',
            directionId: 0,
            serviceId: 'MON',
            stops: [
              { stop: sA, seconds: 36000 },
              { stop: sB, seconds: 37200 },
            ],
          },
        ],
        servicesByDay: { monday: ['MON'] },
        includePatternNetwork,
      });

      const serviceSpy = jest.spyOn(ds, 'getActiveServiceIdsForDate');
      const bboxSpy = jest.spyOn(ds, 'getStopsInBoundingBox');
      const netSpy = ds.getRoutePatternNetwork ? jest.spyOn(ds, 'getRoutePatternNetwork') : null;
      const now = new Date('2026-12-07T13:00:00.000Z'); // segunda 10:00 Recife

      expect(MIN_TRANSIT_TRIP_DISTANCE_METERS).toBe(50);

      // Coordenadas idênticas
      expect(
        await planTransitRoutes(
          {
            origin: { label: 'A', lat: -8.05, lon: -34.89 },
            destination: { label: 'A', lat: -8.05, lon: -34.89 },
            now,
            maxWalkKm: null,
          },
          ds
        )
      ).toEqual([]);

      // Mesmo stopId mesmo com coordenadas deslocadas
      expect(
        await planTransitRoutes(
          {
            origin: { label: 'Parada A', lat: -8.05, lon: -34.89, stopId: 'SA' },
            destination: { label: 'Parada A', lat: -8.055, lon: -34.895, stopId: 'SA' },
            now,
            maxWalkKm: null,
          },
          ds
        )
      ).toEqual([]);

      // Distância < 50 m (~25 m)
      expect(
        await planTransitRoutes(
          {
            origin: { label: 'P1', lat: -8.05, lon: -34.89 },
            destination: { label: 'P2', lat: -8.05022, lon: -34.89 },
            now,
            maxWalkKm: null,
          },
          ds
        )
      ).toEqual([]);

      // Coordenadas inválidas (NaN)
      expect(
        await planTransitRoutes(
          {
            origin: { label: 'Bad', lat: Number.NaN, lon: -34.89 },
            destination: { label: 'Dest', lat: -8.07, lon: -34.91 },
            now,
            maxWalkKm: null,
          },
          ds
        )
      ).toEqual([]);

      expect(serviceSpy).not.toHaveBeenCalled();
      expect(bboxSpy).not.toHaveBeenCalled();
      if (netSpy) {
        expect(netSpy).not.toHaveBeenCalled();
      }
    });

    it('cruza a virada de meia-noite (23:50 -> 00:20) em rota direta sem perder continuidade temporal', async () => {
      const sO = makeStop('SO', 'Origem Noite', -8.05, -34.89);
      const sD = makeStop('SD', 'Destino Madrugada', -8.08, -34.92);
      const ds = createSyntheticDataSource({
        stops: [sO, sD],
        trips: [
          {
            tripId: 'T_MID',
            routeId: 'R_NIGHT',
            routeShortName: '1975',
            routeLongName: 'Bacurau Direto',
            directionId: 0,
            serviceId: 'MON',
            stops: [
              { stop: sO, seconds: 86100 }, // 23:55
              { stop: sD, seconds: 87600 }, // 24:20 -> 00:20
            ],
          },
        ],
        servicesByDay: { monday: ['MON'], tuesday: ['TUE'] },
        includePatternNetwork,
      });

      const now2350 = new Date('2026-12-08T02:50:00.000Z'); // segunda 23:50 Recife
      const routes = await planTransitRoutes(
        {
          origin: { label: 'Origem', lat: sO.stopLat, lon: sO.stopLon },
          destination: { label: 'Destino', lat: sD.stopLat, lon: sD.stopLon },
          now: now2350,
          maxWalkKm: null,
        },
        ds
      );

      expect(routes).toHaveLength(1);
      const route = routes[0]!;
      expect(route.isNextShiftFallback).toBe(false);
      expect(route.departureTime).toBe('23:55');
      expect(route.arrivalTime).toBe('00:20');
      expect(route.arrivalSeconds).toBe(87600);
      expect(route.arrivalSeconds).toBeGreaterThan(route.departureSeconds);
      expect(route.totalDurationSeconds).toBeGreaterThan(0);
      expect(route.totalDurationSeconds).toBeLessThan(3600);
    });

    it('cruza a meia-noite (23:50 -> 00:20) com baldeação a pé mantendo Integração temporal VEM', async () => {
      const sO = makeStop('SO', 'Origem', -8.04, -34.89);
      const sX1 = makeStop('SX1', 'Troca A', -8.055, -34.90);
      const sX2 = makeStop('SX2', 'Troca B', -8.0556, -34.9004); // ~80m -> ~100m malha
      const sD = makeStop('SD', 'Destino', -8.08, -34.92);

      const ds = createSyntheticDataSource({
        stops: [sO, sX1, sX2, sD],
        trips: [
          {
            tripId: 'T_L1',
            routeId: 'R101',
            routeShortName: '101',
            routeLongName: 'Noturno 1',
            directionId: 0,
            serviceId: 'MON',
            stops: [
              { stop: sO, seconds: 85920 }, // 23:52
              { stop: sX1, seconds: 86640 }, // 24:04
            ],
          },
          {
            tripId: 'T_L2',
            routeId: 'R202',
            routeShortName: '202',
            routeLongName: 'Noturno 2',
            directionId: 0,
            serviceId: 'MON',
            stops: [
              { stop: sX2, seconds: 86940 }, // 24:09 (5 min depois, >= 150s espera)
              { stop: sD, seconds: 87600 }, // 24:20
            ],
          },
        ],
        servicesByDay: { monday: ['MON'], tuesday: ['TUE'] },
        includePatternNetwork,
      });

      const now2350 = new Date('2026-12-08T02:50:00.000Z'); // segunda 23:50 Recife
      const routes = await planTransitRoutes(
        {
          origin: { label: 'Origem', lat: sO.stopLat, lon: sO.stopLon },
          destination: { label: 'Destino', lat: sD.stopLat, lon: sD.stopLon },
          now: now2350,
          maxWalkKm: null,
        },
        ds
      );

      expect(routes).toHaveLength(1);
      const route = routes[0]!;
      expect(route.busCount).toBe(2);
      expect(route.isNextShiftFallback).toBe(false);
      expect(route.departureTime).toBe('23:52');
      expect(route.arrivalTime).toBe('00:20');
      expect(route.fareInfo.kind).toBe('temporal_vem');
      expect(route.fareInfo.fareCount).toBe(1);
      expect(route.fareInfo.isSingleFare).toBe(true);
    });

    it('prioriza bacurau de carryover (24:10) às 00:05 em vez de esperar viagem do dia atual às 03:00', async () => {
      const sO = makeStop('SO', 'Origem', -8.04, -34.89);
      const sD = makeStop('SD', 'Destino', -8.08, -34.92);

      const ds = createSyntheticDataSource({
        stops: [sO, sD],
        trips: [
          {
            tripId: 'T_CARRY',
            routeId: 'R_BAC',
            routeShortName: '1975',
            routeLongName: 'Bacurau Carryover',
            directionId: 0,
            serviceId: 'MON',
            stops: [
              { stop: sO, seconds: 87000 }, // 24:10 (00:10 de terça, ligado a segunda)
              { stop: sD, seconds: 88200 }, // 24:30 (00:30)
            ],
          },
          {
            tripId: 'T_TUE_LATE',
            routeId: 'R_TUE',
            routeShortName: '300',
            routeLongName: 'Madrugada Tarde',
            directionId: 0,
            serviceId: 'TUE',
            stops: [
              { stop: sO, seconds: 10800 }, // 03:00
              { stop: sD, seconds: 12000 }, // 03:20
            ],
          },
        ],
        servicesByDay: { monday: ['MON'], tuesday: ['TUE'] },
        includePatternNetwork,
      });

      const now0005 = new Date('2026-12-08T03:05:00.000Z'); // terça 00:05 Recife
      const routes = await planTransitRoutes(
        {
          origin: { label: 'Origem', lat: sO.stopLat, lon: sO.stopLon },
          destination: { label: 'Destino', lat: sD.stopLat, lon: sD.stopLon },
          now: now0005,
          maxWalkKm: null,
        },
        ds
      );

      expect(routes.length).toBeGreaterThanOrEqual(1);
      expect(routes[0]!.isNextShiftFallback).toBe(false);
      expect(routes[0]!.departureTime).toBe('00:10');
      expect(routes[0]!.arrivalTime).toBe('00:30');
    });

    it('integra 3 ônibus combinando TI física + temporal VEM em 1 passagem e filtra com onlySingleFare', async () => {
      const sO = makeStop('SO', 'Origem', -8.0, -34.85);
      const sTiP1 = makeStop('TI_P1', 'TI PE-15 - Plat 1', -8.02, -34.86, 'ti', 'TI_PE15');
      const sTiP2 = makeStop('TI_P2', 'TI PE-15 - Plat 2', -8.0202, -34.8602, 'ti', 'TI_PE15');
      const sSt1 = makeStop('ST1', 'Rua A', -8.045, -34.88, 'stop');
      const sSt2 = makeStop('ST2', 'Rua B', -8.0456, -34.8804, 'stop'); // ~100m malha
      const sD = makeStop('SD', 'Destino', -8.08, -34.90);

      const ds = createSyntheticDataSource({
        stops: [sO, sTiP1, sTiP2, sSt1, sSt2, sD],
        trips: [
          {
            tripId: 'T1',
            routeId: 'R1',
            routeShortName: '1981',
            routeLongName: 'Alimentadora',
            directionId: 0,
            serviceId: 'MON',
            stops: [
              { stop: sO, seconds: 36000 }, // 10:00
              { stop: sTiP1, seconds: 36900 }, // 10:15
            ],
          },
          {
            tripId: 'T2',
            routeId: 'R2',
            routeShortName: '1909',
            routeLongName: 'Troncal',
            directionId: 0,
            serviceId: 'MON',
            stops: [
              { stop: sTiP2, seconds: 37200 }, // 10:20 (TI: 120s+ ok)
              { stop: sSt1, seconds: 38400 }, // 10:40
            ],
          },
          {
            tripId: 'T3',
            routeId: 'R3',
            routeShortName: '2450',
            routeLongName: 'Circular Rua',
            directionId: 0,
            serviceId: 'MON',
            stops: [
              { stop: sSt2, seconds: 39000 }, // 10:50 (50 min após 1º embarque <= 2h)
              { stop: sD, seconds: 40200 }, // 11:10
            ],
          },
        ],
        servicesByDay: { monday: ['MON'] },
        includePatternNetwork,
      });

      const now = new Date('2026-12-07T12:59:00.000Z'); // 09:59 Recife
      const routes = await planTransitRoutes(
        {
          origin: { label: 'Origem', lat: sO.stopLat, lon: sO.stopLon },
          destination: { label: 'Destino', lat: sD.stopLat, lon: sD.stopLon },
          now,
          maxWalkKm: null,
          maxTransfers: 2,
          onlySingleFare: true,
        },
        ds
      );

      expect(routes).toHaveLength(1);
      const combo = routes[0]!;
      expect(combo.busCount).toBe(3);
      expect(combo.transfersCount).toBe(2);
      expect(combo.fareInfo.kind).toBe('temporal_vem');
      expect(combo.fareInfo.fareCount).toBe(1);
      expect(combo.fareInfo.isSingleFare).toBe(true);
    });
  });

  describe('Regras de fronteira tarifária TI + VEM (domínio puro)', () => {
    const sO = makeStop('O', 'Origem', -8.0, -34.85);
    const sTi1 = makeStop('TI1', 'TI CDU - 1', -8.03, -34.90, 'ti', 'TI_CDU');
    const sTi2 = makeStop('TI2', 'TI CDU - 2', -8.0301, -34.9001, 'ti', 'TI_CDU');
    const sTi3 = makeStop('TI3', 'TI Joana - 1', -8.06, -34.91, 'ti', 'TI_JB');
    const sTi4 = makeStop('TI4', 'TI Joana - 2', -8.0601, -34.9101, 'ti', 'TI_JB');
    const sStA = makeStop('SA', 'Parada A', -8.04, -34.88);
    const sStB = makeStop('SB', 'Parada B', -8.0405, -34.8805);
    const sD = makeStop('D', 'Destino', -8.09, -34.92);

    it('cobre ordem inversa (VEM -> TI), fronteira exata 7200s vs 7201s e 2 TIs vs 2 ruas', () => {
      // VEM -> TI (1 passagem)
      const vemThenTi = classifyFareIntegration(
        [
          makeBusLeg({ routeId: 'R1', shortName: '1', boardStop: sO, alightStop: sStA, boardSeconds: 36000, alightSeconds: 36900 }),
          makeBusLeg({ routeId: 'R2', shortName: '2', boardStop: sStB, alightStop: sTi1, boardSeconds: 37200, alightSeconds: 38400 }),
          makeBusLeg({ routeId: 'R3', shortName: '3', boardStop: sTi2, alightStop: sD, boardSeconds: 38700, alightSeconds: 39600 }),
        ],
        [80, 0]
      );
      expect(vemThenTi.kind).toBe('temporal_vem');
      expect(vemThenTi.fareCount).toBe(1);
      expect(vemThenTi.isSingleFare).toBe(true);

      // Fronteira exata 7200s (integra) vs 7201s (2 passagens)
      const atExactLimit = classifyFareIntegration(
        [
          makeBusLeg({ routeId: 'R1', shortName: '1', boardStop: sO, alightStop: sStA, boardSeconds: 36000, alightSeconds: 42900 }),
          makeBusLeg({ routeId: 'R2', shortName: '2', boardStop: sStB, alightStop: sD, boardSeconds: 43200, alightSeconds: 44000 }),
        ],
        [80]
      );
      expect(atExactLimit.kind).toBe('temporal_vem');
      expect(atExactLimit.fareCount).toBe(1);

      const pastLimit = classifyFareIntegration(
        [
          makeBusLeg({ routeId: 'R1', shortName: '1', boardStop: sO, alightStop: sStA, boardSeconds: 36000, alightSeconds: 42900 }),
          makeBusLeg({ routeId: 'R2', shortName: '2', boardStop: sStB, alightStop: sD, boardSeconds: 43201, alightSeconds: 44000 }),
        ],
        [80]
      );
      expect(pastLimit.kind).toBe('no_integration');
      expect(pastLimit.fareCount).toBe(2);
      expect(pastLimit.isSingleFare).toBe(false);

      // 2 baldeações dentro de TI (1 passagem física)
      const twoTis = classifyFareIntegration(
        [
          makeBusLeg({ routeId: 'R1', shortName: '1', boardStop: sO, alightStop: sTi1, boardSeconds: 36000, alightSeconds: 36900 }),
          makeBusLeg({ routeId: 'R2', shortName: '2', boardStop: sTi2, alightStop: sTi3, boardSeconds: 37200, alightSeconds: 44000 }),
          makeBusLeg({ routeId: 'R3', shortName: '3', boardStop: sTi4, alightStop: sD, boardSeconds: 44500, alightSeconds: 46000 }),
        ],
        [0, 0]
      );
      expect(twoTis.kind).toBe('physical_ti');
      expect(twoTis.fareCount).toBe(1);
      expect(twoTis.isSingleFare).toBe(true);
    });
  });

  describe('Estresse maxWalkKm = null preservando rotas de caminhada curta', () => {
    it('preserva rota local lenta (~150m) contra 15 expressas (2-2.8km) e 12 médias (750-950m)', async () => {
      const originLat = -8.0;
      const originLon = -34.85;
      const sDest = makeStop('DEST_SHARED', 'Destino Comum', -8.09, -34.90, 'stop');
      const sShort = makeStop('SHORT_LOCAL', 'Parada da Esquina', -8.001, -34.85, 'stop'); // ~139m malha

      const stops: Stop[] = [sDest, sShort];
      const trips: SyntheticTrip[] = [
        {
          tripId: 'T_LOCAL_SLOW',
          routeId: 'R_LOCAL',
          routeShortName: '100',
          routeLongName: 'Local Bairro',
          directionId: 0,
          serviceId: 'MON',
          stops: [
            { stop: sShort, seconds: 36000 }, // 10:00
            { stop: sDest, seconds: 40500 }, // 11:15 (75 min)
          ],
        },
      ];

      // 12 rotas médias rápidas (750-950m a pé)
      for (let i = 0; i < 12; i += 1) {
        const latOffset = 0.0054 + i * 0.00012; // ~600m..750m linha reta -> ~750..940m malha
        const stop = makeStop(`MID_${i}`, `Avenida Média ${i}`, originLat - latOffset, originLon + 0.0003 * (i % 3), 'stop');
        stops.push(stop);
        const boardSec = 36900 + i * 10;
        trips.push({
          tripId: `T_MID_${i}`,
          routeId: `R_MID_${i}`,
          routeShortName: `M${i + 1}`,
          routeLongName: `Média Rápida ${i}`,
          directionId: 0,
          serviceId: 'MON',
          stops: [
            { stop, seconds: boardSec },
            { stop: sDest, seconds: boardSec + 1100 + i * 15 },
          ],
        });
      }

      // 15 corredores expressos ultra-rápidos (2.0-2.8km a pé)
      for (let i = 0; i < 15; i += 1) {
        const latOffset = 0.0145 + i * 0.0004; // ~1.6..2.2km linha reta -> ~2.0..2.8km malha
        const stop = makeStop(`EXP_${i}`, `TI Expresso ${i}`, originLat - latOffset, originLon + 0.0004 * (i % 3), 'ti', `PARENT_EXP_${i}`);
        stops.push(stop);
        const boardSec = 38100 + i * 10;
        trips.push({
          tripId: `T_EXP_${i}`,
          routeId: `R_EXP_${i}`,
          routeShortName: `E${i + 1}`,
          routeLongName: `Expresso ${i}`,
          directionId: 0,
          serviceId: 'MON',
          stops: [
            { stop, seconds: boardSec },
            { stop: sDest, seconds: boardSec + 420 + i * 10 },
          ],
        });
      }

      const ds = createSyntheticDataSource({
        stops,
        trips,
        servicesByDay: { monday: ['MON'] },
        includePatternNetwork: true,
      });

      const now = new Date('2026-12-07T12:55:00.000Z'); // 09:55 Recife
      for (const maxResults of [10, 5]) {
        const routes = await planTransitRoutes(
          {
            origin: { label: 'Casa', lat: originLat, lon: originLon },
            destination: { label: 'Trabalho', lat: sDest.stopLat, lon: sDest.stopLon },
            now,
            maxWalkKm: null,
            maxResults,
          },
          ds
        );

        expect(routes.length).toBe(maxResults);
        const categorized = categorizeRoutes(routes);
        const leastWalk = categorized.winnersByCategory.least_walking;
        expect(leastWalk).not.toBeNull();
        expect(leastWalk!.totalWalkMeters).toBeLessThan(250);
        expect(
          leastWalk!.legs.some((leg) => leg.kind === 'bus' && leg.routeShortName === '100')
        ).toBe(true);
        expect(
          categorized.winnersByCategory.fastest!.legs.some(
            (leg) => leg.kind === 'bus' && leg.routeShortName.startsWith('M')
          ) ||
            categorized.winnersByCategory.fastest!.legs.some(
              (leg) => leg.kind === 'bus' && leg.routeShortName.startsWith('E')
            )
        ).toBe(true);
      }
    });
  });
});
