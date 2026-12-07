import { HybridGeocodingProvider } from '@/data/geocoding/hybridGeocodingProvider';
import type { TransitRepository } from '@/data/db/transitRepository';
import type { Stop } from '@/domain/models/transit';
import { categorizeRoutes } from '@/domain/routing/categorizeRoutes';
import { classifyFareIntegration } from '@/domain/routing/fareIntegration';
import { planTransitRoutes } from '@/domain/routing/raptor';
import { computeItineraryScore, rankAndDeduplicateItineraries } from '@/domain/routing/scoring';
import type { BusLeg, PlannedItinerary, RoutingDataSource } from '@/domain/routing/types';
import { estimateWalkMetrics, formatWalkDistance } from '@/domain/routing/walking';

function makeStop(
  stopId: string,
  stopName: string,
  lat: number,
  lon: number,
  category: Stop['stopCategory'],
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
    durationSeconds: params.alightSeconds - params.boardSeconds,
    stopCount: 5,
    geometry: [
      { lat: params.boardStop.stopLat, lon: params.boardStop.stopLon },
      { lat: params.alightStop.stopLat, lon: params.alightStop.stopLon },
    ],
  };
}

describe('Motor de Roteamento RMR (Caminhada, Integração, Score, RAPTOR & Geocoding)', () => {
  const sOrigin = makeStop('S_ORIG', 'Parada Origem', -8.0, -34.85, 'stop');
  const sTiPlat1 = makeStop('TI_P1', 'TI PE-15 - Embarque 01', -8.01, -34.86, 'ti', 'TI_PE15');
  const sTiPlat2 = makeStop('TI_P2', 'TI PE-15 - Embarque 02', -8.0102, -34.8602, 'ti', 'TI_PE15');
  const sStreetA = makeStop('S_ST_A', 'Parada Derby A', -8.0545, -34.8989, 'stop');
  const sStreetB = makeStop('S_ST_B', 'Parada Derby B', -8.0550, -34.8992, 'stop');
  const sDest = makeStop('S_DEST', 'Parada Destino', -8.07, -34.90, 'stop');

  describe('Caminhada realista e distância formatada', () => {
    it('aplica fator de malha urbana 1.25x a 4.5 km/h', () => {
      const m = estimateWalkMetrics(-8.05, -34.89, -8.0545, -34.89); // ~500m linha reta
      expect(m.distanceMeters).toBeGreaterThanOrEqual(600);
      expect(m.distanceMeters).toBeLessThanOrEqual(650);
      expect(m.durationSeconds).toBe(Math.round(m.distanceMeters / 1.25));
      expect(formatWalkDistance(450)).toBe('450 m');
      expect(formatWalkDistance(1250)).toBe('1,3 km');
    });
  });

  describe('Regras de Integração Tarifária (RMR)', () => {
    it('classifica 1 ônibus como 1 passagem · Direto', () => {
      const leg1 = makeBusLeg({
        routeId: 'R2920',
        shortName: '2920',
        boardStop: sOrigin,
        alightStop: sDest,
        boardSeconds: 36000,
        alightSeconds: 37800,
      });
      const fare = classifyFareIntegration([leg1], []);
      expect(fare.kind).toBe('direct');
      expect(fare.fareCount).toBe(1);
      expect(fare.isSingleFare).toBe(true);
      expect(fare.badgeTone).toBe('success');
      expect(fare.badgeLabel).toBe('1 passagem · Direto');
    });

    it('classifica baldeação dentro de TI como 1 passagem · Integração física (TI)', () => {
      const leg1 = makeBusLeg({
        routeId: 'R1981',
        shortName: '1981',
        boardStop: sOrigin,
        alightStop: sTiPlat1,
        boardSeconds: 36000,
        alightSeconds: 37200,
      });
      const leg2 = makeBusLeg({
        routeId: 'R2920',
        shortName: '2920',
        boardStop: sTiPlat2,
        alightStop: sDest,
        boardSeconds: 37500,
        alightSeconds: 39000,
      });
      const fare = classifyFareIntegration([leg1, leg2], [0]);
      expect(fare.kind).toBe('physical_ti');
      expect(fare.fareCount).toBe(1);
      expect(fare.isSingleFare).toBe(true);
      expect(fare.badgeTone).toBe('success');
    });

    it('classifica baldeação fora de TI em <= 120 min como Integração temporal (VEM)', () => {
      const leg1 = makeBusLeg({
        routeId: 'R1981',
        shortName: '1981',
        boardStop: sOrigin,
        alightStop: sStreetA,
        boardSeconds: 36000,
        alightSeconds: 37200,
      });
      const leg2 = makeBusLeg({
        routeId: 'R2450',
        shortName: '2450',
        boardStop: sStreetB,
        alightStop: sDest,
        boardSeconds: 38000, // 33 min depois (< 2h)
        alightSeconds: 39200,
      });
      const fare = classifyFareIntegration([leg1, leg2], [80]);
      expect(fare.kind).toBe('temporal_vem');
      expect(fare.fareCount).toBe(1);
      expect(fare.isSingleFare).toBe(true);
      expect(fare.badgeTone).toBe('info');
    });

    it('classifica sem integração quando excede 2h, faz 2 trocas fora de TI ou repete linha', () => {
      const leg1 = makeBusLeg({
        routeId: 'R1981',
        shortName: '1981',
        boardStop: sOrigin,
        alightStop: sStreetA,
        boardSeconds: 36000,
        alightSeconds: 37200,
      });
      const leg2Late = makeBusLeg({
        routeId: 'R2450',
        shortName: '2450',
        boardStop: sStreetB,
        alightStop: sDest,
        boardSeconds: 36000 + 7500, // > 120 min
        alightSeconds: 36000 + 8500,
      });
      const lateFare = classifyFareIntegration([leg1, leg2Late], [80]);
      expect(lateFare.kind).toBe('no_integration');
      expect(lateFare.fareCount).toBe(2);
      expect(lateFare.isSingleFare).toBe(false);
      expect(lateFare.badgeTone).toBe('warning');

      // 2 trocas fora de TI = excede 1 integração temporal (paga 2 passagens)
      const leg2 = makeBusLeg({
        routeId: 'R2450',
        shortName: '2450',
        boardStop: sStreetB,
        alightStop: sStreetA,
        boardSeconds: 37500,
        alightSeconds: 38400,
      });
      const leg3 = makeBusLeg({
        routeId: 'R860',
        shortName: '860',
        boardStop: sStreetB,
        alightStop: sDest,
        boardSeconds: 38700,
        alightSeconds: 39600,
      });
      const twoStreetTransfers = classifyFareIntegration([leg1, leg2, leg3], [80, 80]);
      expect(twoStreetTransfers.kind).toBe('no_integration');
      expect(twoStreetTransfers.fareCount).toBe(2);
      expect(twoStreetTransfers.isSingleFare).toBe(false);

      // Reembarque na mesma linha fora de TI também não integra
      const sameLine = classifyFareIntegration(
        [
          leg1,
          makeBusLeg({
            routeId: 'R1981',
            shortName: '1981',
            boardStop: sStreetB,
            alightStop: sDest,
            boardSeconds: 37500,
            alightSeconds: 39000,
          }),
        ],
        [60]
      );
      expect(sameLine.kind).toBe('no_integration');
      expect(sameLine.fareCount).toBe(2);
    });
  });

  describe('Score Multi-Critério (Tempo + Menos Ônibus + Passagem)', () => {
    it('prefere ônibus direto de 35 min frente a opção de 2 ônibus de 30 min, mas aceita 2 ônibus muito mais rápido', () => {
      const makeCand = (
        id: string,
        durationMin: number,
        busCount: number,
        isSingleFare: boolean
      ): PlannedItinerary => {
        const fareInfo = isSingleFare
          ? classifyFareIntegration(
              [
                makeBusLeg({
                  routeId: 'R1',
                  shortName: id,
                  boardStop: sOrigin,
                  alightStop: sDest,
                  boardSeconds: 36000,
                  alightSeconds: 36000 + durationMin * 60,
                }),
              ],
              []
            )
          : {
              kind: 'no_integration' as const,
              fareCount: 2,
              isSingleFare: false,
              badgeLabel: 'Sem integração · 2 passagens',
              badgeTone: 'warning' as const,
              note: null,
            };

        const leg = makeBusLeg({
          routeId: id,
          shortName: id,
          boardStop: sOrigin,
          alightStop: sDest,
          boardSeconds: 36000,
          alightSeconds: 36000 + durationMin * 60,
        });

        return {
          id,
          legs: [leg],
          totalDurationSeconds: durationMin * 60,
          totalWalkMeters: 200,
          totalWalkSeconds: 160,
          busCount,
          transfersCount: busCount - 1,
          departureSeconds: 36000,
          arrivalSeconds: 36000 + durationMin * 60,
          departureTime: '10:00',
          arrivalTime: '10:35',
          fareInfo,
          scoreSeconds: computeItineraryScore({
            totalDurationSeconds: durationMin * 60,
            transfersCount: busCount - 1,
            fareInfo,
          }),
          highlights: [],
        };
      };

      const direct35 = makeCand('DIR35', 35, 1, true);
      const twoBus30 = makeCand('TWO30', 30, 2, true);
      const twoBus15 = makeCand('TWO15', 15, 2, true);
      const twoFare24 = makeCand('PAY24', 24, 2, false);

      const ranked = rankAndDeduplicateItineraries([twoBus30, direct35, twoBus15, twoFare24]);
      expect(ranked.map((r) => r.id)).toEqual(['TWO15', 'DIR35', 'TWO30', 'PAY24']);
      expect(ranked[1]?.highlights).toContain('direct');

      const singleOnly = rankAndDeduplicateItineraries(
        [twoBus30, direct35, twoBus15, twoFare24],
        { onlySingleFare: true }
      );
      expect(singleOnly.some((r) => r.id === 'PAY24')).toBe(false);
    });
  });

  describe('RAPTOR com respeito rigoroso ao limite maxWalkKm', () => {
    it('descarta rotas cuja soma das caminhadas ultrapasse maxWalkKm', async () => {
      // Parada inicial a ~500m a pé da origem; parada final a ~500m a pé do destino => total ~1.000m
      const stopBoard = makeStop('B1', 'Embarque', -8.0036, -34.85, 'stop'); // ~400m -> 500m malha
      const stopAlight = makeStop('A1', 'Desembarque', -8.06, -34.90, 'stop');
      const allStops = [stopBoard, stopAlight];

      const mockSource: RoutingDataSource = {
        getStopsInBoundingBox: async (bbox) =>
          allStops.filter(
            (s) =>
              s.stopLat >= bbox.minLat &&
              s.stopLat <= bbox.maxLat &&
              s.stopLon >= bbox.minLon &&
              s.stopLon <= bbox.maxLon
          ),
        getSiblingStationStops: async () => [],
        getActiveServiceIdsForDate: async () => ['WEEKDAY'],
        getUpcomingDeparturesFromStops: async ({ stopIds }) => {
          if (!stopIds.includes('B1')) return [];
          return [
            {
              tripId: 'T1',
              routeId: 'R100',
              routeShortName: '100',
              routeLongName: 'Teste',
              directionId: 0,
              tripHeadsign: 'Centro',
              shapeId: null,
              boardStopId: 'B1',
              boardStopSequence: 1,
              arrivalSeconds: 36600,
              departureSeconds: 36600,
            },
          ];
        },
        getTripStopTimesWithStops: async () =>
          new Map([
            [
              'T1',
              {
                tripId: 'T1',
                stopTimes: [
                  {
                    tripId: 'T1',
                    stopId: 'B1',
                    arrivalSeconds: 36600,
                    departureSeconds: 36600,
                    stopSequence: 1,
                    shapeDistTraveled: 0,
                  },
                  {
                    tripId: 'T1',
                    stopId: 'A1',
                    arrivalSeconds: 37800,
                    departureSeconds: 37800,
                    stopSequence: 2,
                    shapeDistTraveled: 6000,
                  },
                ],
                stopsById: new Map([
                  ['B1', stopBoard],
                  ['A1', stopAlight],
                ]),
              },
            ],
          ]),
        getShapePoints: async () => [],
      };

      const baseReq = {
        origin: { label: 'Origem', lat: -8.0, lon: -34.85 },
        destination: { label: 'Destino', lat: -8.0636, lon: -34.90 },
        now: new Date('2026-12-07T13:00:00.000Z'), // 10:00 Recife
      };

      // ~500m origem + ~500m destino = ~1000m -> falha com 0.8 km, passa com 1.5 km e com null (sem limite)
      const tight = await planTransitRoutes({ ...baseReq, maxWalkKm: 0.8 }, mockSource);
      expect(tight).toEqual([]);

      const relaxed = await planTransitRoutes({ ...baseReq, maxWalkKm: 1.5 }, mockSource);
      expect(relaxed).toHaveLength(1);
      expect(relaxed[0]!.totalWalkMeters).toBeLessThanOrEqual(1500);
      expect(relaxed[0]!.fareInfo.kind).toBe('direct');

      // maxWalkKm: null aceita qualquer caminhada (expansão progressiva até 5km)
      const farOrigin = { label: 'Origem Longe (2.2km)', lat: -7.984, lon: -34.85 };
      const unlimited = await planTransitRoutes(
        { origin: farOrigin, destination: baseReq.destination, now: baseReq.now, maxWalkKm: null },
        mockSource
      );
      expect(unlimited).toHaveLength(1);
      expect(unlimited[0]!.totalWalkMeters).toBeGreaterThan(2000);
      expect(unlimited[0]!.fareInfo.kind).toBe('direct');
    });

    it('suporta baldeação a pé entre paradas distintas próximas (<= 450m) e fallback no próximo turno na madrugada', async () => {
      const sB = makeStop('SB', 'Embarque Bairro', -8.0, -34.85, 'stop');
      const sXfer1 = makeStop('SX1', 'Avenida Conde 1', -8.03, -34.88, 'stop');
      const sXfer2 = makeStop('SX2', 'Avenida Conde 2', -8.0315, -34.8810, 'stop'); // ~200m -> ~250m malha
      const sD = makeStop('SD', 'Destino Sul', -8.08, -34.90, 'stop');
      const all = [sB, sXfer1, sXfer2, sD];

      const mockStreetXfer: RoutingDataSource = {
        getStopsInBoundingBox: async (bbox) =>
          all.filter(
            (s) =>
              s.stopLat >= bbox.minLat &&
              s.stopLat <= bbox.maxLat &&
              s.stopLon >= bbox.minLon &&
              s.stopLon <= bbox.maxLon
          ),
        getSiblingStationStops: async () => [],
        getActiveServiceIdsForDate: async () => ['WEEKDAY'],
        getUpcomingDeparturesFromStops: async ({ stopIds, minDepartureSeconds, maxDepartureSeconds }) => {
          const out = [];
          // Partida manhã 05:00 (18000s) e 10:00 (36000s) -> madrugada 02:30 (9000s) cai no próximo turno
          for (const depBase of [18000, 36000]) {
            if (stopIds.includes('SB') && depBase >= minDepartureSeconds && depBase <= maxDepartureSeconds) {
              out.push({
                tripId: `T1_${depBase}`,
                routeId: 'R10',
                routeShortName: '10',
                routeLongName: 'Linha A',
                directionId: 0,
                tripHeadsign: 'Centro',
                shapeId: null,
                boardStopId: 'SB',
                boardStopSequence: 1,
                arrivalSeconds: depBase,
                departureSeconds: depBase,
              });
            }
            const leg2Dep = depBase + 900;
            if (stopIds.includes('SX2') && leg2Dep >= minDepartureSeconds && leg2Dep <= maxDepartureSeconds) {
              out.push({
                tripId: `T2_${depBase}`,
                routeId: 'R20',
                routeShortName: '20',
                routeLongName: 'Linha B',
                directionId: 0,
                tripHeadsign: 'Sul',
                shapeId: null,
                boardStopId: 'SX2',
                boardStopSequence: 1,
                arrivalSeconds: leg2Dep,
                departureSeconds: leg2Dep,
              });
            }
          }
          return out;
        },
        getTripStopTimesWithStops: async (tripIds) => {
          const map = new Map();
          for (const tid of tripIds) {
            const base = Number(tid.split('_')[1] ?? '36000');
            if (tid.startsWith('T1_')) {
              map.set(tid, {
                tripId: tid,
                stopTimes: [
                  { tripId: tid, stopId: 'SB', arrivalSeconds: base, departureSeconds: base, stopSequence: 1, shapeDistTraveled: 0 },
                  { tripId: tid, stopId: 'SX1', arrivalSeconds: base + 600, departureSeconds: base + 600, stopSequence: 2, shapeDistTraveled: 4000 },
                ],
                stopsById: new Map([['SB', sB], ['SX1', sXfer1]]),
              });
            } else {
              map.set(tid, {
                tripId: tid,
                stopTimes: [
                  { tripId: tid, stopId: 'SX2', arrivalSeconds: base + 900, departureSeconds: base + 900, stopSequence: 1, shapeDistTraveled: 0 },
                  { tripId: tid, stopId: 'SD', arrivalSeconds: base + 1800, departureSeconds: base + 1800, stopSequence: 2, shapeDistTraveled: 5000 },
                ],
                stopsById: new Map([['SX2', sXfer2], ['SD', sD]]),
              });
            }
          }
          return map;
        },
        getShapePoints: async () => [],
      };

      const routes = await planTransitRoutes(
        {
          origin: { label: 'O', lat: -8.0, lon: -34.85 },
          destination: { label: 'D', lat: -8.08, lon: -34.90 },
          now: new Date('2026-12-07T12:55:00.000Z'), // 09:55 Recife
          maxWalkKm: null,
        },
        mockStreetXfer
      );
      expect(routes).toHaveLength(1);
      expect(routes[0]!.busCount).toBe(2);
      expect(routes[0]!.fareInfo.kind).toBe('temporal_vem');
      expect(routes[0]!.isNextShiftFallback).toBe(false);

      // Madrugada 01:30 Recife (04:30Z) -> próxima viagem às 05:00 (> 3h à frente), aciona fallback próximo turno
      const nightRoutes = await planTransitRoutes(
        {
          origin: { label: 'O', lat: -8.0, lon: -34.85 },
          destination: { label: 'D', lat: -8.08, lon: -34.90 },
          now: new Date('2026-12-07T04:30:00.000Z'),
          maxWalkKm: null,
        },
        mockStreetXfer
      );
      expect(nightRoutes).toHaveLength(1);
      expect(nightRoutes[0]!.isNextShiftFallback).toBe(true);
      expect(nightRoutes[0]!.scheduleNotice).toMatch(/próximo turno/i);
    });

    it('no modo maxWalkKm = null preserva rota de caminhada curta (<= 300 m) junto com expressa longa (> 2 km)', async () => {
      // Origem (-8.000, -34.850) -> Destino (-8.080, -34.900), now = 09:55 (35700s)
      // Rota curta a pé: parada perto (~250m + 28m = 278m), viagem lenta (~78 min total)
      // Rota rápida longa a pé: parada longe (~2.02km + 28m > 2km, 27 min a pé), expresso 10 min (~38 min total)
      const sNearO = makeStop('NEAR_O', 'Parada da Rua', -8.0018, -34.850, 'stop');
      const sFarO = makeStop('FAR_O', 'Corredor Expresso', -8.0145, -34.850, 'stop');
      const sNearD = makeStop('NEAR_D', 'Parada Destino', -8.0802, -34.900, 'stop');

      const allStops = [sNearO, sFarO, sNearD];
      const mockUnbounded: RoutingDataSource = {
        getStopsInBoundingBox: async (b) =>
          allStops.filter(
            (s) =>
              s.stopLat >= b.minLat &&
              s.stopLat <= b.maxLat &&
              s.stopLon >= b.minLon &&
              s.stopLon <= b.maxLon
          ),
        getSiblingStationStops: async () => [],
        getActiveServiceIdsForDate: async () => ['S1'],
        getUpcomingDeparturesFromStops: async ({ stopIds, minDepartureSeconds, maxDepartureSeconds }) => {
          const out = [];
          const slowDep = 36000; // 10:00 (caminhada de 200s chega às 09:58:20)
          const expressDep = 37380; // 10:23 (caminhada de ~27min chega às 10:21:54)
          if (stopIds.includes('NEAR_O') && slowDep >= minDepartureSeconds && slowDep <= maxDepartureSeconds) {
            out.push({
              tripId: 'T_SLOW_SHORT_WALK',
              routeId: 'R_LOCAL',
              routeShortName: '100',
              routeLongName: 'Local Bairro',
              directionId: 0,
              tripHeadsign: 'Destino',
              shapeId: null,
              boardStopId: 'NEAR_O',
              boardStopSequence: 1,
              arrivalSeconds: slowDep,
              departureSeconds: slowDep,
            });
          }
          if (stopIds.includes('FAR_O') && expressDep >= minDepartureSeconds && expressDep <= maxDepartureSeconds) {
            out.push({
              tripId: 'T_FAST_LONG_WALK',
              routeId: 'R_EXPRESS',
              routeShortName: '999',
              routeLongName: 'Expresso Avenida',
              directionId: 0,
              tripHeadsign: 'Destino',
              shapeId: null,
              boardStopId: 'FAR_O',
              boardStopSequence: 1,
              arrivalSeconds: expressDep,
              departureSeconds: expressDep,
            });
          }
          return out;
        },
        getTripStopTimesWithStops: async (tripIds) => {
          const map = new Map();
          for (const tid of tripIds) {
            if (tid === 'T_SLOW_SHORT_WALK') {
              map.set(tid, {
                tripId: tid,
                stopTimes: [
                  { tripId: tid, stopId: 'NEAR_O', arrivalSeconds: 36000, departureSeconds: 36000, stopSequence: 1, shapeDistTraveled: 0 },
                  { tripId: tid, stopId: 'NEAR_D', arrivalSeconds: 40500, departureSeconds: 40500, stopSequence: 2, shapeDistTraveled: 8000 },
                ],
                stopsById: new Map([['NEAR_O', sNearO], ['NEAR_D', sNearD]]),
              });
            } else if (tid === 'T_FAST_LONG_WALK') {
              map.set(tid, {
                tripId: tid,
                stopTimes: [
                  { tripId: tid, stopId: 'FAR_O', arrivalSeconds: 37380, departureSeconds: 37380, stopSequence: 1, shapeDistTraveled: 0 },
                  { tripId: tid, stopId: 'NEAR_D', arrivalSeconds: 37980, departureSeconds: 37980, stopSequence: 2, shapeDistTraveled: 7000 },
                ],
                stopsById: new Map([['FAR_O', sFarO], ['NEAR_D', sNearD]]),
              });
            }
          }
          return map;
        },
        getShapePoints: async () => [],
      };

      const routes = await planTransitRoutes(
        {
          origin: { label: 'Casa', lat: -8.0, lon: -34.85 },
          destination: { label: 'Trabalho', lat: -8.08, lon: -34.90 },
          now: new Date('2026-12-07T12:55:00.000Z'), // 09:55 Recife
          maxWalkKm: null,
        },
        mockUnbounded
      );

      expect(routes).toHaveLength(2);
      const categorized = categorizeRoutes(routes);
      expect(categorized.winnersByCategory.least_walking?.totalWalkMeters).toBeLessThan(400);
      expect(categorized.winnersByCategory.fastest?.legs.some((l) => l.kind === 'bus' && l.routeShortName === '999')).toBe(true);
      expect(categorized.winnersByCategory.least_walking?.legs.some((l) => l.kind === 'bus' && l.routeShortName === '100')).toBe(true);
    });
  });

  describe('HybridGeocodingProvider (SQLite Local + Photon + Nominatim fallback)', () => {
    const fakeRepo = {
      searchStopsAndRoutes: async (q: string) => {
        if (!q.toLowerCase().includes('derby')) return [];
        return [
          {
            kind: 'stop' as const,
            stop: makeStop('STOP_DERBY', 'Praça do Derby', -8.0545, -34.8989, 'stop'),
          },
        ];
      },
    } as unknown as TransitRepository;

    it('combina parada local com resultados Photon válidos dentro do bbox RMR', async () => {
      const fetchFn = jest.fn(async (url: string) => {
        if (url.includes('nominatim.openstreetmap.org')) {
          return { ok: true, json: async () => [] };
        }
        expect(url).toContain('photon.komoot.io');
        return {
          ok: true,
          json: async () => ({
            features: [
              {
                geometry: { coordinates: [-34.8995, -8.0555] },
                properties: { osm_id: 1, name: 'Hospital Restauração', district: 'Derby', city: 'Recife' },
              },
              {
                // Fora da RMR (São Paulo) -> deve ser descartado
                geometry: { coordinates: [-46.633, -23.55] },
                properties: { osm_id: 2, name: 'Praça da Sé', city: 'São Paulo' },
              },
            ],
          }),
        };
      });

      const provider = new HybridGeocodingProvider(fakeRepo, {
        fetchFn: fetchFn as unknown as typeof fetch,
      });
      const results = await provider.search('Derby');
      expect(results.some((r) => r.source === 'local_stop' && r.label === 'Praça do Derby')).toBe(true);
      expect(results.some((r) => r.source === 'photon' && r.label === 'Hospital Restauração')).toBe(true);
      expect(results.some((r) => r.label === 'Praça da Sé')).toBe(false);
    });

    it('faz fallback para Nominatim se Photon falhar e preserva paradas locais 100% offline', async () => {
      const fetchNominatimOk = jest.fn(async (url: string) => {
        if (url.includes('photon')) {
          throw new Error('photon down');
        }
        return {
          ok: true,
          json: async () => [
            {
              place_id: 42,
              lat: '-8.054',
              lon: '-34.898',
              name: 'Parque do Derby',
              address: { suburb: 'Derby', city: 'Recife' },
            },
          ],
        };
      });

      const provider1 = new HybridGeocodingProvider(fakeRepo, {
        fetchFn: fetchNominatimOk as unknown as typeof fetch,
      });
      const res1 = await provider1.search('Derby');
      expect(res1.some((r) => r.source === 'nominatim' && r.label === 'Parque do Derby')).toBe(true);

      // Totalmente offline
      const fetchOffline = jest.fn(async () => {
        throw new Error('offline');
      });
      const providerOffline = new HybridGeocodingProvider(fakeRepo, {
        fetchFn: fetchOffline as unknown as typeof fetch,
      });
      const resOffline = await providerOffline.search('Derby');
      expect(resOffline).toHaveLength(1);
      expect(resOffline[0]?.source).toBe('local_stop');
    });
  });
});
