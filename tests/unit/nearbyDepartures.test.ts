import {
  formatSecondsToHHMM,
  getRecifeServiceContexts,
  parseGtfsTimeToSeconds,
} from '@/domain/gtfs/time';
import type { Arrival, Stop } from '@/domain/models/transit';
import {
  buildNearbyStopWithWalk,
  computeWalkSlack,
  formatEtaShort,
  formatWalkDurationShort,
  groupNearbyDepartures,
  type NearbyStopWithWalk,
} from '@/domain/nearby/nearbyDepartures';

const STOP_BOA_VISTA: Stop = {
  stopId: 'STOP_CONDE_BOA_VISTA',
  stopCode: 'RE204',
  stopName: 'Av. Conde da Boa Vista - Soledade',
  stopLat: -8.0591,
  stopLon: -34.8895,
  locationType: 0,
  stopCategory: 'stop',
};

const STOP_BRT_BOA_VISTA: Stop = {
  stopId: 'BRT_BOA_VISTA',
  stopCode: 'BRT06',
  stopName: 'Estação BRT Conde da Boa Vista',
  stopLat: -8.0604,
  stopLon: -34.8878,
  locationType: 0,
  stopCategory: 'brt',
};

function makeStopWithWalk(
  stop: Stop,
  straightDistanceMeters: number,
  walkDistanceMeters: number,
  walkDurationSeconds: number
): NearbyStopWithWalk {
  return {
    stop,
    straightDistanceMeters,
    walkDistanceMeters,
    walkDurationSeconds,
  };
}

function makeArrival(overrides: Partial<Arrival>): Arrival {
  return {
    tripId: 'T1',
    routeId: 'R1981',
    routeShortName: '1981',
    routeLongName: 'Rio Doce / Conde da Boa Vista',
    tripHeadsign: 'Conde da Boa Vista',
    directionId: 0,
    shapeId: 'SH1',
    stopId: STOP_BOA_VISTA.stopId,
    stopSequence: 1,
    arrivalSeconds: 36600,
    departureSeconds: 36600,
    scheduledTime: '10:10',
    etaSeconds: 600,
    serviceDateStr: '20261207',
    isPostMidnightService: false,
    ...overrides,
  };
}

describe('nearbyDepartures (domínio puro)', () => {
  describe('computeWalkSlack', () => {
    it('classifica folga >= 2 min e == 1 min como leave_in / Dá tempo', () => {
      const comfortable = computeWalkSlack(600, 240);
      expect(comfortable).toMatchObject({
        etaSeconds: 600,
        walkDurationSeconds: 240,
        slackSeconds: 360,
        leaveInMinutes: 6,
        canCatch: true,
        urgency: 'leave_in',
        leaveLabel: 'Saia em 6 min',
        statusLabel: 'Dá tempo',
      });

      const exactOneMin = computeWalkSlack(180, 120);
      expect(exactOneMin).toMatchObject({
        slackSeconds: 60,
        leaveInMinutes: 1,
        canCatch: true,
        urgency: 'leave_in',
        leaveLabel: 'Saia em 1 min',
        statusLabel: 'Dá tempo',
      });
    });

    it('classifica folga entre 0 e 59s como leave_now / Dá tempo', () => {
      expect(computeWalkSlack(150, 120)).toMatchObject({
        slackSeconds: 30,
        leaveInMinutes: 0,
        canCatch: true,
        urgency: 'leave_now',
        leaveLabel: 'Saia agora',
        statusLabel: 'Dá tempo',
      });

      expect(computeWalkSlack(0, 0)).toMatchObject({
        slackSeconds: 0,
        canCatch: true,
        urgency: 'leave_now',
        leaveLabel: 'Saia agora',
        statusLabel: 'Dá tempo',
      });
    });

    it('classifica folga entre -60 e -1s como tight e < -60s como missed', () => {
      expect(computeWalkSlack(100, 145)).toMatchObject({
        slackSeconds: -45,
        canCatch: false,
        urgency: 'tight',
        leaveLabel: 'Apertado',
        statusLabel: 'Apertado',
      });

      expect(computeWalkSlack(60, 240)).toMatchObject({
        slackSeconds: -180,
        canCatch: false,
        urgency: 'missed',
        leaveLabel: 'Não dá tempo',
        statusLabel: 'Sem tempo',
      });
    });
  });

  describe('formatadores e buildNearbyStopWithWalk', () => {
    it('formata duração de caminhada e ETA curtos corretamente', () => {
      expect(formatWalkDurationShort(0)).toBe('na parada');
      expect(formatWalkDurationShort(45)).toBe('< 1 min a pé');
      expect(formatWalkDurationShort(180)).toBe('3 min a pé');
      expect(formatEtaShort(20)).toBe('agora');
      expect(formatEtaShort(300)).toBe('5 min');
    });

    it('calcula distância e caminhada a partir de âncora usando Haversine + malha urbana', () => {
      const result = buildNearbyStopWithWalk(STOP_BOA_VISTA, -8.0598, -34.8887);
      expect(result.straightDistanceMeters).toBeGreaterThan(80);
      expect(result.straightDistanceMeters).toBeLessThan(200);
      expect(result.walkDistanceMeters).toBeGreaterThanOrEqual(result.straightDistanceMeters);
      expect(result.walkDurationSeconds).toBeGreaterThanOrEqual(30);
    });
  });

  describe('groupNearbyDepartures', () => {
    it('agrupa por linha e sentido (headsign) mantendo Ida e Volta separados', () => {
      const stops = [makeStopWithWalk(STOP_BOA_VISTA, 100, 125, 100)];
      const arrivals = [
        makeArrival({
          tripId: 'T_IDA_1',
          directionId: 0,
          tripHeadsign: 'Conde da Boa Vista',
          etaSeconds: 300,
          scheduledTime: '10:05',
        }),
        makeArrival({
          tripId: 'T_IDA_2',
          directionId: 0,
          tripHeadsign: 'Conde da Boa Vista',
          etaSeconds: 900,
          scheduledTime: '10:15',
        }),
        makeArrival({
          tripId: 'T_VOLTA_1',
          directionId: 1,
          tripHeadsign: 'Rio Doce',
          etaSeconds: 420,
          scheduledTime: '10:07',
        }),
      ];

      const groups = groupNearbyDepartures({ stops, arrivals, favoriteRouteIds: [] });
      expect(groups).toHaveLength(2);
      expect(groups[0]!.directionId).toBe(0);
      expect(groups[0]!.primary.arrival.tripId).toBe('T_IDA_1');
      expect(groups[0]!.subsequentDepartures.map((d) => d.arrival.tripId)).toEqual(['T_IDA_2']);
      expect(groups[1]!.directionId).toBe(1);
      expect(groups[1]!.tripHeadsign).toBe('Rio Doce');
    });

    it('deduplica o mesmo tripId em múltiplas paradas do corredor escolhendo a melhor parada', () => {
      const stops = [
        makeStopWithWalk(STOP_BOA_VISTA, 120, 150, 120),
        makeStopWithWalk(STOP_BRT_BOA_VISTA, 280, 350, 280),
      ];
      const arrivals = [
        // Na parada mais próxima já passou do tempo (eta 90s < walk 120s)
        makeArrival({
          tripId: 'T_SHARED',
          stopId: STOP_BOA_VISTA.stopId,
          etaSeconds: 90,
          scheduledTime: '10:01',
        }),
        // Mais adiante no corredor dá tempo (eta 360s >= walk 280s)
        makeArrival({
          tripId: 'T_SHARED',
          stopId: STOP_BRT_BOA_VISTA.stopId,
          etaSeconds: 360,
          scheduledTime: '10:06',
        }),
      ];

      const groups = groupNearbyDepartures({ stops, arrivals, favoriteRouteIds: [] });
      expect(groups).toHaveLength(1);
      expect(groups[0]!.primary.stop.stopId).toBe(STOP_BRT_BOA_VISTA.stopId);
      expect(groups[0]!.primary.slack.canCatch).toBe(true);
      expect(groups[0]!.subsequentDepartures).toEqual([]);
    });

    it('seleciona a primeira partida alcançável como primary e faz fallback para missed se nenhuma der tempo', () => {
      const stops = [makeStopWithWalk(STOP_BOA_VISTA, 250, 312, 250)];
      const arrivals = [
        makeArrival({ tripId: 'T_MISSED', routeId: 'R1', routeShortName: '100', etaSeconds: 60 }),
        makeArrival({ tripId: 'T_OK', routeId: 'R1', routeShortName: '100', etaSeconds: 420 }),
        makeArrival({ tripId: 'T_NEXT', routeId: 'R1', routeShortName: '100', etaSeconds: 900 }),
        makeArrival({ tripId: 'T_ONLY_MISSED', routeId: 'R2', routeShortName: '200', etaSeconds: 30 }),
      ];

      const groups = groupNearbyDepartures({ stops, arrivals, favoriteRouteIds: [] });
      expect(groups).toHaveLength(2);
      // Grupo alcançável vem antes do missed
      expect(groups[0]!.routeId).toBe('R1');
      expect(groups[0]!.primary.arrival.tripId).toBe('T_OK');
      expect(groups[0]!.subsequentDepartures.map((d) => d.arrival.tripId)).toEqual(['T_NEXT']);
      expect(groups[1]!.routeId).toBe('R2');
      expect(groups[1]!.primary.slack.urgency).toBe('missed');
    });

    it('fixa linhas favoritas no topo mesmo com ETA maior e resolve stopIdAliasMap de TI', () => {
      const tiParent: Stop = {
        stopId: 'TI_RIO_DOCE',
        stopCode: 'TI01',
        stopName: 'TI Rio Doce',
        stopLat: -7.9619,
        stopLon: -34.8414,
        locationType: 1,
        stopCategory: 'ti',
      };
      const stops = [makeStopWithWalk(tiParent, 150, 188, 150)];
      const arrivals = [
        makeArrival({
          tripId: 'T_FAST',
          routeId: 'R860',
          routeShortName: '860',
          stopId: 'TI_RIO_DOCE_PLAT_A',
          etaSeconds: 240,
        }),
        makeArrival({
          tripId: 'T_FAV',
          routeId: 'R2920',
          routeShortName: '2920',
          stopId: 'TI_RIO_DOCE_PLAT_B',
          etaSeconds: 900,
        }),
      ];

      const groups = groupNearbyDepartures({
        stops,
        arrivals,
        favoriteRouteIds: ['R2920'],
        stopIdAliasMap: {
          TI_RIO_DOCE_PLAT_A: 'TI_RIO_DOCE',
          TI_RIO_DOCE_PLAT_B: 'TI_RIO_DOCE',
        },
      });

      expect(groups).toHaveLength(2);
      expect(groups[0]!.routeId).toBe('R2920');
      expect(groups[0]!.isFavoriteRoute).toBe(true);
      expect(groups[0]!.primary.stop.stopId).toBe('TI_RIO_DOCE');
      expect(groups[1]!.routeId).toBe('R860');
      expect(groups[1]!.isFavoriteRoute).toBe(false);
    });

    it('calcula folga corretamente em horários pós-meia-noite (>= 24:00:00) em America/Recife', () => {
      // 2026-12-08T03:25:00Z === 2026-12-08 00:25:00 America/Recife
      const now = new Date('2026-12-08T03:25:00.000Z');
      const contexts = getRecifeServiceContexts(now);
      const carryoverCtx = contexts.find((c) => c.isPostMidnightCarryover);
      expect(carryoverCtx).toBeDefined();
      expect(carryoverCtx!.dateStr).toBe('20261207');
      expect(carryoverCtx!.effectiveSeconds).toBe(86400 + 25 * 60);

      const arrivalSeconds = parseGtfsTimeToSeconds('24:35:00');
      expect(arrivalSeconds).toBe(88500);
      const etaSeconds = arrivalSeconds - carryoverCtx!.effectiveSeconds;
      expect(etaSeconds).toBe(600);

      const stops = [makeStopWithWalk(STOP_BOA_VISTA, 200, 250, 200)];
      const arrivals = [
        makeArrival({
          tripId: 'T_NIGHT',
          arrivalSeconds,
          departureSeconds: arrivalSeconds,
          scheduledTime: formatSecondsToHHMM(arrivalSeconds),
          etaSeconds,
          serviceDateStr: carryoverCtx!.dateStr,
          isPostMidnightService: true,
        }),
      ];

      const groups = groupNearbyDepartures({ stops, arrivals, favoriteRouteIds: [] });
      expect(groups).toHaveLength(1);
      expect(groups[0]!.primary.arrival.scheduledTime).toBe('00:35');
      expect(groups[0]!.primary.arrival.isPostMidnightService).toBe(true);
      expect(groups[0]!.primary.slack).toMatchObject({
        slackSeconds: 400,
        leaveInMinutes: 6,
        canCatch: true,
        leaveLabel: 'Saia em 6 min',
        statusLabel: 'Dá tempo',
      });
    });
  });
});
