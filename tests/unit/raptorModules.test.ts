import type { ShapePoint, Stop, StopTime } from '@/domain/models/transit';
import {
  assemblePlannedItinerary,
  createBusLeg,
  createEndpointWalkLeg,
  createTransferWalkLeg,
  NEXT_SHIFT_NOTICE,
  sliceShapeGeometry,
} from '@/domain/routing/itineraryBuilder';
import {
  attachSiblingPlatforms,
  pickFallbackAccessStops,
} from '@/domain/routing/legacyRaptorTransfers';
import type { SpatialAccessStop, TopologyCandidateChain } from '@/domain/routing/patternGraph';
import {
  type ChainEvalCaches,
  evaluateChainTimetable,
} from '@/domain/routing/patternTimetable';
import type { RoutingDataSource, RoutingDepartureCandidate } from '@/domain/routing/types';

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

function makeDep(overrides: Partial<RoutingDepartureCandidate> = {}): RoutingDepartureCandidate {
  return {
    tripId: 'T1',
    routeId: 'R2920',
    routeShortName: '2920',
    routeLongName: 'TI Rio Doce / CDU',
    directionId: 0,
    tripHeadsign: '',
    shapeId: 'SH1',
    boardStopId: 'S1',
    boardStopSequence: 1,
    arrivalSeconds: 36000,
    departureSeconds: 36000,
    ...overrides,
  };
}

describe('Módulos extraídos do RAPTOR (itineraryBuilder, legacyRaptorTransfers, patternTimetable)', () => {
  const s1 = makeStop('S1', 'TI Rio Doce - Embarque 01', -7.962, -34.841, 'ti', 'TI_RD');
  const s2 = makeStop('S2', 'Parada Intermediária', -7.99, -34.86, 'stop');
  const s3 = makeStop('S3', 'TI PE-15 - Embarque 02', -8.01, -34.87, 'ti', 'TI_PE15');

  describe('sliceShapeGeometry', () => {
    it('recorta o shape projetado em ordem quando alightProj.index > boardProj.index', () => {
      const shape: ShapePoint[] = [
        { shapeId: 'SH1', lat: -7.96, lon: -34.84, sequence: 1, distTraveled: 0 },
        { shapeId: 'SH1', lat: -7.962, lon: -34.841, sequence: 2, distTraveled: 250 },
        { shapeId: 'SH1', lat: -7.99, lon: -34.86, sequence: 3, distTraveled: 3500 },
        { shapeId: 'SH1', lat: -8.01, lon: -34.87, sequence: 4, distTraveled: 6000 },
        { shapeId: 'SH1', lat: -8.03, lon: -34.89, sequence: 5, distTraveled: 8500 },
      ];

      const geom = sliceShapeGeometry(shape, s1, s3, [], new Map(), 1, 3);
      expect(geom).toEqual([
        { lat: -7.962, lon: -34.841 },
        { lat: -7.99, lon: -34.86 },
        { lat: -8.01, lon: -34.87 },
      ]);
    });

    it('faz fallback para coordenadas de stopTimes quando shape está vazio ou não avança', () => {
      const stopTimes: StopTime[] = [
        { tripId: 'T1', stopId: 'S1', arrivalSeconds: 100, departureSeconds: 100, stopSequence: 1, shapeDistTraveled: 0 },
        { tripId: 'T1', stopId: 'S2', arrivalSeconds: 300, departureSeconds: 300, stopSequence: 2, shapeDistTraveled: 3000 },
        { tripId: 'T1', stopId: 'S3', arrivalSeconds: 500, departureSeconds: 500, stopSequence: 3, shapeDistTraveled: 6000 },
      ];
      const stopsById = new Map([
        ['S1', s1],
        ['S2', s2],
        ['S3', s3],
      ]);

      const fromEmptyShape = sliceShapeGeometry([], s1, s3, stopTimes, stopsById, 1, 3);
      expect(fromEmptyShape).toHaveLength(3);
      expect(fromEmptyShape[1]).toEqual({ lat: s2.stopLat, lon: s2.stopLon });

      const nonAdvancingShape: ShapePoint[] = [
        { shapeId: 'SH1', lat: -8.01, lon: -34.87, sequence: 1, distTraveled: 0 },
        { shapeId: 'SH1', lat: -7.962, lon: -34.841, sequence: 2, distTraveled: 6000 },
      ];
      const fromNonAdvancing = sliceShapeGeometry(
        nonAdvancingShape,
        s1,
        s3,
        stopTimes,
        stopsById,
        1,
        3
      );
      expect(fromNonAdvancing).toHaveLength(3);
    });

    it('faz fallback para linha reta entre embarque e desembarque sem shape nem stopTimes', () => {
      const geom = sliceShapeGeometry([], s1, s3, [], new Map(), 1, 2);
      expect(geom).toEqual([
        { lat: s1.stopLat, lon: s1.stopLon },
        { lat: s3.stopLat, lon: s3.stopLon },
      ]);
    });
  });

  describe('builders de pernas e itinerário', () => {
    it('cria WalkLegs de ponta e baldeação com duração apropriada dentro/fora de TI', () => {
      const endpoint = createEndpointWalkLeg({
        fromLabel: 'Casa',
        toLabel: 'TI Rio Doce',
        fromLat: -7.96,
        fromLon: -34.84,
        toLat: s1.stopLat,
        toLon: s1.stopLon,
        distanceMeters: 250,
        durationSeconds: 200,
      });
      expect(endpoint.isTransfer).toBe(false);
      expect(endpoint.durationSeconds).toBe(200);

      const tiTransfer = createTransferWalkLeg({
        fromStop: s1,
        toStop: s3,
        distanceMeters: 0,
        walkSeconds: 30,
        isInsideTi: true,
      });
      expect(tiTransfer.isTransfer).toBe(true);
      expect(tiTransfer.isInsideTi).toBe(true);
      expect(tiTransfer.durationSeconds).toBe(120);

      const streetTransfer = createTransferWalkLeg({
        fromStop: s2,
        toStop: s3,
        distanceMeters: 180,
        walkSeconds: 144,
        isInsideTi: false,
      });
      expect(streetTransfer.durationSeconds).toBe(144);
    });

    it('define directionTag Ida/Volta, sufixo de id, fareInfo, score e aviso de próximo turno', () => {
      const idaLeg = createBusLeg({
        dep: makeDep({ directionId: 0, tripHeadsign: '' }),
        boardStop: s1,
        alightStop: s3,
        boardSeconds: 36000,
        alightSeconds: 37200,
        stopCount: 5,
        geometry: [],
      });
      expect(idaLeg.directionTag).toBe('Ida');
      expect(idaLeg.tripHeadsign).toBe('TI PE-15');
      expect(idaLeg.boardTime).toBe('10:00');
      expect(idaLeg.alightTime).toBe('10:20');

      const voltaLeg = createBusLeg({
        dep: makeDep({ directionId: 1, tripHeadsign: 'Rio Doce', routeShortName: '1981' }),
        boardStop: s3,
        alightStop: s1,
        boardSeconds: 36000,
        alightSeconds: 36010,
        stopCount: 2,
        geometry: [],
      });
      expect(voltaLeg.directionTag).toBe('Volta');
      expect(voltaLeg.durationSeconds).toBe(60);

      const normal = assemblePlannedItinerary({
        index: 3,
        legs: [idaLeg],
        busLegs: [idaLeg],
        transferWalkMeters: [],
        totalWalkMeters: 200,
        totalWalkSeconds: 160,
        departureSeconds: 35840,
        arrivalSeconds: 37200,
        isNextShiftFallback: false,
      });
      expect(normal.id).toBe('2920-0_3');
      expect(normal.fareInfo.kind).toBe('direct');
      expect(normal.scoreSeconds).toBeGreaterThan(0);
      expect(normal.scheduleNotice).toBeNull();

      const fallback = assemblePlannedItinerary({
        index: 0,
        legs: [idaLeg, voltaLeg],
        busLegs: [idaLeg, voltaLeg],
        transferWalkMeters: [0],
        totalWalkMeters: 200,
        totalWalkSeconds: 160,
        departureSeconds: 16200,
        arrivalSeconds: 18000,
        isNextShiftFallback: true,
      });
      expect(fallback.id).toBe('2920-0_1981-1_0');
      expect(fallback.transfersCount).toBe(1);
      expect(fallback.isNextShiftFallback).toBe(true);
      expect(fallback.scheduleNotice).toBe(NEXT_SHIFT_NOTICE);
    });
  });

  describe('pickFallbackAccessStops e attachSiblingPlatforms', () => {
    it('filtra por raio em ordem crescente e herda distância para plataformas irmãs', () => {
      const p1 = makeStop('RD_P1', 'TI Rio Doce - Plat 1', -7.962, -34.841, 'ti', 'TI_RD');
      const p2 = makeStop('RD_P2', 'TI Rio Doce - Plat 2', -7.9625, -34.8415, 'ti', 'TI_RD');
      const near = makeStop('NEAR', 'Parada Próxima', -7.961, -34.84, 'stop');
      const far = makeStop('FAR', 'Parada Longe', -8.02, -34.9, 'stop');

      const map = pickFallbackAccessStops(-7.961, -34.8402, [far, p1, near], 1000);
      expect(Array.from(map.keys())).toEqual(['NEAR', 'RD_P1']);
      expect(map.has('FAR')).toBe(false);

      attachSiblingPlatforms(map, [p2, far]);
      expect(map.has('RD_P2')).toBe(true);
      expect(map.get('RD_P2')?.walkMeters).toBe(map.get('RD_P1')?.walkMeters);
      expect(map.has('FAR')).toBe(false);
    });
  });

  describe('evaluateChainTimetable com ChainEvalCaches', () => {
    it('deduplica consultas de partida e par de paradas entre cadeias compartilhadas', async () => {
      const getNextDepartureForRouteStop = jest.fn(async () => makeDep());
      const getTripStopTimesForPair = jest.fn(async () => ({
        alightSeconds: 37200,
        alightStopSequence: 3,
        stopTimes: [
          { tripId: 'T1', stopId: 'S1', arrivalSeconds: 36000, departureSeconds: 36000, stopSequence: 1, shapeDistTraveled: 0 },
          { tripId: 'T1', stopId: 'S2', arrivalSeconds: 36600, departureSeconds: 36600, stopSequence: 2, shapeDistTraveled: 2000 },
          { tripId: 'T1', stopId: 'S3', arrivalSeconds: 37200, departureSeconds: 37200, stopSequence: 3, shapeDistTraveled: 5000 },
        ],
        stopsById: new Map([
          ['S1', s1],
          ['S2', s2],
          ['S3', s3],
        ]),
      }));

      const dataSource = {
        getStopsInBoundingBox: async () => [],
        getSiblingStationStops: async () => [],
        getActiveServiceIdsForDate: async () => ['W'],
        getUpcomingDeparturesFromStops: async () => [],
        getTripStopTimesWithStops: async () => new Map(),
        getShapePoints: async () => [],
        getNextDepartureForRouteStop,
        getTripStopTimesForPair,
      } as RoutingDataSource;

      const access: SpatialAccessStop = { stop: s1, walkMeters: 100, walkSeconds: 80 };
      const destAccess: SpatialAccessStop = { stop: s3, walkMeters: 120, walkSeconds: 96 };
      const chain: TopologyCandidateChain = {
        signature: 'R2920-0',
        originAccess: access,
        destAccess,
        legs: [
          {
            pattern: {
              routeId: 'R2920',
              routeShortName: '2920',
              routeLongName: 'TI Rio Doce / CDU',
              directionId: 0,
              tripHeadsign: 'CDU',
              shapeId: 'SH1',
              stopIds: ['S1', 'S2', 'S3'],
              stopSeqs: [1, 2, 3],
              avgOffsetSeconds: [0, 600, 1200],
            },
            boardStop: s1,
            boardPos: 0,
            alightStop: s3,
            alightPos: 2,
          },
        ],
        transfers: [],
        totalWalkMeters: 220,
        estimatedDurationSeconds: 1376,
        estimatedScore: 1400,
      };

      const caches: ChainEvalCaches = {
        serviceKey: 'W',
        depCache: new Map(),
        tripPairCache: new Map(),
      };

      const [first, second] = await Promise.all([
        evaluateChainTimetable(chain, ['W'], 35900, dataSource, caches),
        evaluateChainTimetable(chain, ['W'], 35900, dataSource, caches),
      ]);

      expect(first).not.toBeNull();
      expect(second).not.toBeNull();
      expect(first?.evaluatedLegs[0]?.stopCount).toBe(2);
      expect(getNextDepartureForRouteStop).toHaveBeenCalledTimes(1);
      expect(getTripStopTimesForPair).toHaveBeenCalledTimes(1);
    });
  });
});
