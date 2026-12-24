import {
  buildAlightNotificationPayload,
  createInitialAlightProgress,
  evaluateAlightAlertStep,
  formatAlightDistance,
  formatAlightStageLabel,
  formatAlightStopsRemaining,
  prepareAlightRouteGeometry,
} from '@/domain/alightAlert/proximityEngine';
import type { AlightStopOption, AlightTripSequence, GpsFix } from '@/domain/alightAlert/types';

// Corredor reto norte-sul em Recife (~111,195 m por 0.001 grau de latitude)
const LAT_STEP = 0.002; // ~222 m por parada
const BASE_LON = -34.89;
const BASE_LAT = -8.04;

function makeStop(index: number, name: string): AlightStopOption {
  return {
    stopId: `S${index}`,
    stopName: name,
    stopLat: BASE_LAT - index * LAT_STEP,
    stopLon: BASE_LON,
    stopCategory: index === 0 ? 'ti' : 'stop',
    stopSequence: index + 1,
    arrivalSeconds: 36000 + index * 120,
    scheduledTime: `10:${String(index * 2).padStart(2, '0')}`,
    shapeDistTraveled: null,
  };
}

function makeLinearSequence(withShape = true): AlightTripSequence {
  const allTripStops = [
    makeStop(0, 'TI Embarque'),
    makeStop(1, 'Parada 1'),
    makeStop(2, 'Parada 2'),
    makeStop(3, 'Parada 3'),
    makeStop(4, 'Parada 4'),
    makeStop(5, 'Parada Alvo'),
    makeStop(6, 'Terminal Final'),
  ];

  const shape = withShape
    ? allTripStops.map((s, idx) => ({
        shapeId: 'SH_LINEAR',
        lat: s.stopLat,
        lon: s.stopLon,
        sequence: idx + 1,
        distTraveled: null,
      }))
    : [];

  return {
    tripId: 'T_LINEAR',
    routeId: 'R_LINEAR',
    routeShortName: '2920',
    tripHeadsign: 'TI CDU',
    shapeId: withShape ? 'SH_LINEAR' : null,
    boardStopId: 'S0',
    boardStopSequence: 1,
    stops: allTripStops.slice(1),
    allTripStops,
    shape,
  };
}

// 1 grau de longitude em latitude -8.05 ~= 110.1 km (0.001 deg ~= 110.1 m)
function fixAt(stopIndexFloat: number, lonOffsetMeters = 0, accuracyMeters = 10, t = 1): GpsFix {
  const lonDegOffset = lonOffsetMeters / 110100;
  return {
    lat: BASE_LAT - stopIndexFloat * LAT_STEP,
    lon: BASE_LON + lonDegOffset,
    accuracyMeters,
    timestampMs: t * 1000,
  };
}

describe('Motor de proximidade do alerta de desembarque (T11)', () => {
  it('transita monitoring -> approaching -> imminent -> arrived sem duplicar alertas com oscilação GPS', () => {
    const seq = makeLinearSequence(true);
    const geom = prepareAlightRouteGeometry({ sequence: seq, targetStopSequence: 6 }); // S5
    let state = createInitialAlightProgress(geom);

    expect(state.stage).toBe('monitoring');
    expect(state.stopsRemaining).toBe(5);
    expect(state.distanceRemainingMeters).toBeGreaterThan(1000);

    // 1. Longe (próximo à Parada 1 -> faltam 4 paradas, ~890m)
    let res = evaluateAlightAlertStep(geom, state, fixAt(1, 0, 10, 1));
    state = res.state;
    expect(state.stage).toBe('monitoring');
    expect(res.events).toEqual([]);

    // 2. Aproximação (faltam 2 paradas, ~445m <= 500m)
    res = evaluateAlightAlertStep(geom, state, fixAt(3, 0, 10, 2));
    state = res.state;
    expect(state.stage).toBe('approaching');
    expect(res.events.map((e) => e.kind)).toEqual(['approaching_alert']);

    // 3. Oscilação GPS para trás (~580m, dentro da banda de histerese 500+140=640m) -> mantém approaching e não duplica
    res = evaluateAlightAlertStep(geom, state, fixAt(2.4, 0, 12, 3));
    state = res.state;
    expect(state.stage).toBe('approaching');
    expect(res.events).toEqual([]);

    // 4. Volta para ~445m -> não duplica alerta de aproximação
    res = evaluateAlightAlertStep(geom, state, fixAt(3, 0, 10, 4));
    state = res.state;
    expect(state.stage).toBe('approaching');
    expect(res.events).toEqual([]);

    // 5. Desembarque iminente (1 parada, ~222m)
    res = evaluateAlightAlertStep(geom, state, fixAt(4, 0, 10, 5));
    state = res.state;
    expect(state.stage).toBe('imminent');
    expect(res.events.map((e) => e.kind)).toEqual(['imminent_alert']);

    // 6. Oscilação GPS para ~230m (dentro de 180+70=250m) -> mantém imminent sem duplicar
    res = evaluateAlightAlertStep(geom, state, fixAt(3.96, 0, 10, 6));
    state = res.state;
    expect(state.stage).toBe('imminent');
    expect(res.events).toEqual([]);

    // 7. Chegada no ponto (<= 55m)
    res = evaluateAlightAlertStep(geom, state, fixAt(4.9, 0, 8, 7));
    state = res.state;
    expect(state.stage).toBe('arrived');
    expect(state.stopsRemaining).toBe(0);
    expect(state.progressPercent).toBe(100);
    expect(res.events.map((e) => e.kind)).toEqual(['arrived_alert']);

    // 8. Repete no ponto -> zero eventos duplicados
    res = evaluateAlightAlertStep(geom, state, fixAt(5.0, 0, 8, 8));
    expect(res.events).toEqual([]);
  });

  it('salto direto de monitoring para imminent marca approaching como já disparado', () => {
    const seq = makeLinearSequence(true);
    const geom = prepareAlightRouteGeometry({ sequence: seq, targetStopSequence: 6 });
    let state = createInitialAlightProgress(geom);

    const res = evaluateAlightAlertStep(geom, state, fixAt(4.3, 0, 10, 1));
    state = res.state;
    expect(state.stage).toBe('imminent');
    expect(state.firedApproaching).toBe(true);
    expect(state.firedImminent).toBe(true);
    expect(res.events.map((e) => e.kind)).toEqual(['imminent_alert']);
  });

  it('trata desvio de rota com confirmação por fixes consecutivos, histerese e retorno', () => {
    const seq = makeLinearSequence(true);
    const geom = prepareAlightRouteGeometry({ sequence: seq, targetStopSequence: 6 });
    let state = createInitialAlightProgress(geom);

    // 1 fix anômalo (> 350 m) não entra em off_route ainda
    let res = evaluateAlightAlertStep(geom, state, fixAt(1, 460, 12, 1));
    state = res.state;
    expect(state.isOffRoute).toBe(false);
    expect(state.stage).toBe('monitoring');
    expect(state.consecutiveOffRouteFixes).toBe(1);
    expect(res.events).toEqual([]);

    // 2º fix consecutivo > 350 m ativa off_route
    res = evaluateAlightAlertStep(geom, state, fixAt(1.1, 470, 12, 2));
    state = res.state;
    expect(state.isOffRoute).toBe(true);
    expect(state.stage).toBe('off_route');
    expect(res.events.map((e) => e.kind)).toEqual(['off_route_detected']);

    // Oscilação em 280 m (entre 220 m e 350 m) mantém off_route
    res = evaluateAlightAlertStep(geom, state, fixAt(1.2, 280, 12, 3));
    state = res.state;
    expect(state.isOffRoute).toBe(true);
    expect(state.stage).toBe('off_route');
    expect(res.events).toEqual([]);

    // Retorno para <= 220 m sai de off_route e emite back_on_route
    res = evaluateAlightAlertStep(geom, state, fixAt(1.3, 180, 12, 4));
    state = res.state;
    expect(state.isOffRoute).toBe(false);
    expect(state.stage).toBe('monitoring');
    expect(res.events.map((e) => e.kind)).toEqual(['back_on_route']);
  });

  it('ainda dispara alerta iminente por Haversine direto se aproximar do alvo em desvio de rota', () => {
    const seq = makeLinearSequence(true);
    const geom = prepareAlightRouteGeometry({ sequence: seq, targetStopSequence: 6 });
    let state = createInitialAlightProgress(geom);

    state = evaluateAlightAlertStep(geom, state, fixAt(1, 500, 10, 1)).state;
    state = evaluateAlightAlertStep(geom, state, fixAt(1.5, 500, 10, 2)).state;
    expect(state.isOffRoute).toBe(true);

    // Move para 120 m lateralmente do ponto alvo (S5)
    const res = evaluateAlightAlertStep(geom, state, fixAt(5, 120, 10, 3));
    expect(res.state.stage).toBe('imminent');
    expect(res.events.map((e) => e.kind)).toContain('imminent_alert');
  });

  it('ignora fix GPS com baixa acurácia após já ter uma leitura válida', () => {
    const seq = makeLinearSequence(true);
    const geom = prepareAlightRouteGeometry({ sequence: seq, targetStopSequence: 6 });
    let state = createInitialAlightProgress(geom);

    state = evaluateAlightAlertStep(geom, state, fixAt(1, 0, 12, 1)).state;
    const before = state;

    const noisy = evaluateAlightAlertStep(geom, state, fixAt(4.9, 0, 260, 2));
    expect(noisy.events).toEqual([]);
    expect(noisy.state.stage).toBe(before.stage);
    expect(noisy.state.stopsRemaining).toBe(before.stopsRemaining);
    expect(noisy.state.gpsAccuracyMeters).toBe(260);
  });

  it('funciona em fallback sem shapes.txt usando apenas coordenadas das paradas', () => {
    const seq = makeLinearSequence(false);
    const geom = prepareAlightRouteGeometry({ sequence: seq, targetStopSequence: 6 });
    const state = createInitialAlightProgress(geom);

    expect(geom.polyline.length).toBe(seq.allTripStops.length);
    const res = evaluateAlightAlertStep(geom, state, fixAt(4, 0, 10, 1));
    expect(res.state.stage).toBe('imminent');
    expect(res.events.map((e) => e.kind)).toEqual(['imminent_alert']);
  });

  it('formata rótulos e payload de notificação corretamente', () => {
    const seq = makeLinearSequence(true);
    const geom = prepareAlightRouteGeometry({ sequence: seq, targetStopSequence: 6 });
    const state = createInitialAlightProgress(geom);
    const payload = buildAlightNotificationPayload('2920', state);

    expect(payload.routeShortName).toBe('2920');
    expect(payload.stopName).toBe('Parada Alvo');
    expect(payload.sourceLabel).toBe('GPS offline');
    expect(formatAlightDistance(450)).toBe('450 m');
    expect(formatAlightDistance(1250)).toBe('1,3 km');
    expect(formatAlightStopsRemaining(0)).toBe('No ponto');
    expect(formatAlightStopsRemaining(1)).toBe('1 parada');
    expect(formatAlightStopsRemaining(3)).toBe('3 paradas');
    expect(formatAlightStageLabel('approaching')).toBe('Aproximando');
    expect(formatAlightStageLabel('imminent')).toBe('Desça agora');
    expect(formatAlightStageLabel('off_route')).toBe('Fora da rota');
  });
});
