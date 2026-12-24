import { clamp, haversineDistanceMeters } from '@/domain/geo/haversine';
import {
  buildShapeCumulativeDistances,
  projectStopOntoShape,
} from '@/domain/geo/shapeInterpolation';
import type { ShapePoint } from '@/domain/models/transit';

import {
  type AlightAlertEvent,
  type AlightAlertStage,
  type AlightAlertThresholds,
  type AlightEvaluationResult,
  type AlightMonitorProgress,
  type AlightStopOption,
  type AlightTripSequence,
  DEFAULT_ALIGHT_ALERT_THRESHOLDS,
  type GpsFix,
  type PreparedAlightRouteGeometry,
  type ProjectedAlightStop,
} from './types';

export interface PolylineProjection {
  distanceOnPolylineMeters: number;
  lateralOffsetMeters: number;
  segmentIndex: number;
}

function buildMetricCumulativeDistances(polyline: readonly ShapePoint[]): number[] {
  if (polyline.length === 0) return [];
  const metricShape = polyline.map((pt) => ({ ...pt, distTraveled: null }));
  return buildShapeCumulativeDistances(metricShape);
}

export function prepareAlightRouteGeometry(params: {
  sequence: AlightTripSequence;
  targetStopSequence: number;
}): PreparedAlightRouteGeometry {
  const { sequence, targetStopSequence } = params;
  const allStops = sequence.allTripStops;
  if (allStops.length === 0) {
    throw new Error('A viagem não possui paradas cadastradas para monitoramento.');
  }

  const polyline: ShapePoint[] =
    sequence.shape.length >= 2
      ? sequence.shape.map((pt) => ({ ...pt, distTraveled: null }))
      : allStops.map((stop, idx) => ({
          shapeId: sequence.shapeId ?? `fallback-${sequence.tripId}`,
          lat: stop.stopLat,
          lon: stop.stopLon,
          sequence: idx + 1,
          distTraveled: null,
        }));

  const cumulativeMeters = buildMetricCumulativeDistances(polyline);

  const projectedStops: ProjectedAlightStop[] = [];
  let prevIdx = 0;
  for (const stop of allStops) {
    const proj = projectStopOntoShape(
      { lat: stop.stopLat, lon: stop.stopLon },
      polyline,
      cumulativeMeters,
      prevIdx
    );
    prevIdx = proj.index;
    projectedStops.push({
      ...stop,
      shapeIndex: proj.index,
      distOnPolyline: proj.distance,
    });
  }

  const boardStop =
    projectedStops.find((s) => s.stopSequence === sequence.boardStopSequence) ??
    projectedStops.find((s) => s.stopId === sequence.boardStopId) ??
    projectedStops[0]!;

  const targetStop =
    projectedStops.find((s) => s.stopSequence === targetStopSequence) ??
    projectedStops[projectedStops.length - 1]!;

  const totalSegmentMeters = Math.max(
    1,
    Math.max(0, targetStop.distOnPolyline - boardStop.distOnPolyline)
  );

  return {
    routeShortName: sequence.routeShortName,
    tripId: sequence.tripId,
    polyline,
    cumulativeMeters,
    stops: projectedStops,
    boardStop,
    targetStop,
    totalSegmentMeters,
  };
}

export function projectPointOntoPolyline(
  lat: number,
  lon: number,
  polyline: readonly ShapePoint[],
  cumulativeMeters: readonly number[],
  lastProjectedDistanceMeters: number | null = null
): PolylineProjection {
  if (polyline.length === 0) {
    return { distanceOnPolylineMeters: 0, lateralOffsetMeters: 0, segmentIndex: 0 };
  }
  if (polyline.length === 1) {
    return {
      distanceOnPolylineMeters: 0,
      lateralOffsetMeters: haversineDistanceMeters(lat, lon, polyline[0]!.lat, polyline[0]!.lon),
      segmentIndex: 0,
    };
  }

  const cosLat = Math.cos((lat * Math.PI) / 180);
  let bestScore = Infinity;
  let bestLateral = Infinity;
  let bestDistance = 0;
  let bestSegmentIndex = 0;

  for (let i = 0; i < polyline.length - 1; i += 1) {
    const p0 = polyline[i]!;
    const p1 = polyline[i + 1]!;

    const dx = (p1.lon - p0.lon) * cosLat;
    const dy = p1.lat - p0.lat;
    const px = (lon - p0.lon) * cosLat;
    const py = lat - p0.lat;
    const lenSq = dx * dx + dy * dy;
    const t = lenSq > 0 ? clamp((px * dx + py * dy) / lenSq, 0, 1) : 0;

    const projLat = p0.lat + (p1.lat - p0.lat) * t;
    const projLon = p0.lon + (p1.lon - p0.lon) * t;
    const lateral = haversineDistanceMeters(lat, lon, projLat, projLon);

    const d0 = cumulativeMeters[i] ?? 0;
    const d1 = cumulativeMeters[i + 1] ?? d0;
    const distOnPoly = d0 + (d1 - d0) * t;

    let score = lateral;
    if (
      lastProjectedDistanceMeters !== null &&
      distOnPoly < lastProjectedDistanceMeters - 300
    ) {
      score += 180;
    }

    if (score < bestScore) {
      bestScore = score;
      bestLateral = lateral;
      bestDistance = distOnPoly;
      bestSegmentIndex = i;
    }
  }

  return {
    distanceOnPolylineMeters: bestDistance,
    lateralOffsetMeters: bestLateral,
    segmentIndex: bestSegmentIndex,
  };
}

function findNearestStop(
  lat: number,
  lon: number,
  stops: readonly ProjectedAlightStop[]
): ProjectedAlightStop | null {
  let nearest: ProjectedAlightStop | null = null;
  let bestDist = Infinity;
  for (const stop of stops) {
    const d = haversineDistanceMeters(lat, lon, stop.stopLat, stop.stopLon);
    if (d < bestDist) {
      bestDist = d;
      nearest = stop;
    }
  }
  return nearest;
}

function toPlainStopOption(stop: ProjectedAlightStop): AlightStopOption {
  return {
    stopId: stop.stopId,
    stopName: stop.stopName,
    stopLat: stop.stopLat,
    stopLon: stop.stopLon,
    stopCategory: stop.stopCategory,
    stopSequence: stop.stopSequence,
    arrivalSeconds: stop.arrivalSeconds,
    scheduledTime: stop.scheduledTime,
    shapeDistTraveled: stop.shapeDistTraveled,
  };
}

export function createInitialAlightProgress(
  geometry: PreparedAlightRouteGeometry
): AlightMonitorProgress {
  const stopsRemaining = geometry.stops.filter(
    (s) =>
      s.stopSequence > geometry.boardStop.stopSequence &&
      s.stopSequence <= geometry.targetStop.stopSequence
  ).length;
  const distanceRemainingMeters = Math.max(
    0,
    Math.round(geometry.targetStop.distOnPolyline - geometry.boardStop.distOnPolyline)
  );

  return {
    stage: 'monitoring',
    stopsRemaining,
    distanceRemainingMeters,
    lateralOffsetMeters: 0,
    nearestStop: toPlainStopOption(geometry.boardStop),
    targetStop: toPlainStopOption(geometry.targetStop),
    isOffRoute: false,
    passedTarget: false,
    progressPercent: 5,
    firedApproaching: false,
    firedImminent: false,
    firedArrived: false,
    consecutiveOffRouteFixes: 0,
    lastProjectedDistanceMeters: null,
    lastFixTimestampMs: null,
    gpsAccuracyMeters: null,
  };
}

export function formatAlightDistance(meters: number): string {
  const safe = Math.max(0, Math.round(meters));
  if (safe >= 1000) {
    return `${(safe / 1000).toFixed(1).replace('.', ',')} km`;
  }
  return `${safe} m`;
}

export function formatAlightStopsRemaining(stopsRemaining: number): string {
  const safe = Math.max(0, Math.round(stopsRemaining));
  if (safe === 0) return 'No ponto';
  if (safe === 1) return '1 parada';
  return `${safe} paradas`;
}

export function formatAlightStageLabel(stage: AlightAlertStage): string {
  switch (stage) {
    case 'arrived':
      return 'Chegou ao ponto';
    case 'imminent':
      return 'Desça agora';
    case 'approaching':
      return 'Aproximando';
    case 'off_route':
      return 'Fora da rota';
    case 'monitoring':
      return 'Monitorando';
  }
}

export function evaluateAlightAlertStep(
  geometry: PreparedAlightRouteGeometry,
  prevState: AlightMonitorProgress,
  fix: GpsFix,
  thresholds: AlightAlertThresholds = DEFAULT_ALIGHT_ALERT_THRESHOLDS
): AlightEvaluationResult {
  const accuracy =
    fix.accuracyMeters !== undefined && fix.accuracyMeters !== null && Number.isFinite(fix.accuracyMeters)
      ? Math.max(0, fix.accuracyMeters)
      : null;

  if (
    accuracy !== null &&
    accuracy > thresholds.maxAcceptableAccuracyMeters &&
    prevState.lastFixTimestampMs !== null
  ) {
    return {
      state: { ...prevState, gpsAccuracyMeters: accuracy },
      events: [],
    };
  }

  const projection = projectPointOntoPolyline(
    fix.lat,
    fix.lon,
    geometry.polyline,
    geometry.cumulativeMeters,
    prevState.lastProjectedDistanceMeters
  );
  const directMeters = haversineDistanceMeters(
    fix.lat,
    fix.lon,
    geometry.targetStop.stopLat,
    geometry.targetStop.stopLon
  );
  const lateralOffsetMeters = Math.round(projection.lateralOffsetMeters);
  const events: AlightAlertEvent[] = [];

  let isOffRoute = prevState.isOffRoute;
  let consecutiveOffRouteFixes = prevState.consecutiveOffRouteFixes;

  if (!prevState.isOffRoute) {
    if (projection.lateralOffsetMeters > thresholds.offRouteMeters) {
      consecutiveOffRouteFixes += 1;
      if (consecutiveOffRouteFixes >= thresholds.offRouteConsecutiveFixes) {
        isOffRoute = true;
        events.push({
          kind: 'off_route_detected',
          title: `Linha ${geometry.routeShortName} · Desvio de rota`,
          body: `Você está a ${formatAlightDistance(lateralOffsetMeters)} do trajeto previsto. Monitorando em linha reta até ${geometry.targetStop.stopName}.`,
          hapticPattern: 'none',
        });
      }
    } else {
      consecutiveOffRouteFixes = 0;
    }
  } else if (projection.lateralOffsetMeters <= thresholds.backOnRouteMeters) {
    isOffRoute = false;
    consecutiveOffRouteFixes = 0;
    events.push({
      kind: 'back_on_route',
      title: `Linha ${geometry.routeShortName} · Rota retomada`,
      body: `De volta ao trajeto até ${geometry.targetStop.stopName}.`,
      hapticPattern: 'none',
    });
  }

  const targetDist = geometry.targetStop.distOnPolyline;
  const projectedDist = projection.distanceOnPolylineMeters;
  const nearestProjected = findNearestStop(fix.lat, fix.lon, geometry.stops);

  let passedTarget = false;
  let distanceRemainingMeters = Math.round(directMeters);
  let stopsRemaining = 0;

  if (!isOffRoute) {
    const routeRemaining = Math.max(0, targetDist - projectedDist);
    const isAtStop = directMeters <= thresholds.arrivedMeters;
    const isPastStopOnRoute =
      projectedDist > targetDist + thresholds.arrivedMeters &&
      projection.lateralOffsetMeters <= thresholds.arrivedMeters * 2;
    passedTarget = isAtStop || isPastStopOnRoute;
    distanceRemainingMeters = isAtStop
      ? Math.round(directMeters)
      : Math.round(Math.max(routeRemaining, projection.lateralOffsetMeters));
    stopsRemaining = passedTarget
      ? 0
      : geometry.stops.filter(
          (s) =>
            s.stopSequence <= geometry.targetStop.stopSequence &&
            s.distOnPolyline > projectedDist + 25
        ).length;
  } else {
    passedTarget = directMeters <= thresholds.arrivedMeters;
    distanceRemainingMeters = Math.round(directMeters);
    if (passedTarget) {
      stopsRemaining = 0;
    } else if (nearestProjected) {
      stopsRemaining = geometry.stops.filter(
        (s) =>
          s.stopSequence > nearestProjected.stopSequence &&
          s.stopSequence <= geometry.targetStop.stopSequence
      ).length;
    } else {
      stopsRemaining = prevState.stopsRemaining;
    }
  }

  const hitArrived = passedTarget || distanceRemainingMeters <= thresholds.arrivedMeters;
  const hitImminent =
    !hitArrived &&
    (stopsRemaining <= thresholds.imminentStops ||
      distanceRemainingMeters <= thresholds.imminentMeters);
  const hitApproaching =
    !hitArrived &&
    !hitImminent &&
    (stopsRemaining <= thresholds.approachStops ||
      distanceRemainingMeters <= thresholds.approachMeters);

  let firedApproaching = prevState.firedApproaching;
  let firedImminent = prevState.firedImminent;
  let firedArrived = prevState.firedArrived;

  if (hitArrived && !prevState.firedArrived) {
    firedApproaching = true;
    firedImminent = true;
    firedArrived = true;
    events.push({
      kind: 'arrived_alert',
      title: `Desça agora · ${geometry.targetStop.stopName}`,
      body: `Você chegou ao seu ponto de desembarque na linha ${geometry.routeShortName}.`,
      hapticPattern: 'success',
    });
  } else if (hitImminent && !prevState.firedImminent) {
    firedApproaching = true;
    firedImminent = true;
    events.push({
      kind: 'imminent_alert',
      title: `Desembarque iminente · Linha ${geometry.routeShortName}`,
      body: `Faltam ${formatAlightStopsRemaining(stopsRemaining)} (${formatAlightDistance(distanceRemainingMeters)}) para ${geometry.targetStop.stopName}.`,
      hapticPattern: 'heavy',
    });
  } else if (hitApproaching && !prevState.firedApproaching) {
    firedApproaching = true;
    events.push({
      kind: 'approaching_alert',
      title: `Prepare-se para descer · Linha ${geometry.routeShortName}`,
      body: `Faltam ${formatAlightStopsRemaining(stopsRemaining)} (${formatAlightDistance(distanceRemainingMeters)}) para ${geometry.targetStop.stopName}.`,
      hapticPattern: 'warning',
    });
  }

  let stage: AlightAlertStage;
  if (hitArrived || (prevState.stage === 'arrived' && distanceRemainingMeters <= 250)) {
    stage = 'arrived';
  } else if (
    hitImminent ||
    (prevState.stage === 'imminent' &&
      distanceRemainingMeters <=
        thresholds.imminentMeters + thresholds.imminentHysteresisMeters)
  ) {
    stage = 'imminent';
  } else if (isOffRoute) {
    stage = 'off_route';
  } else if (
    hitApproaching ||
    (prevState.stage === 'approaching' &&
      distanceRemainingMeters <=
        thresholds.approachMeters + thresholds.approachHysteresisMeters)
  ) {
    stage = 'approaching';
  } else {
    stage = 'monitoring';
  }

  const ratio = 1 - clamp(distanceRemainingMeters / geometry.totalSegmentMeters, 0, 1);
  const progressPercent = hitArrived ? 100 : clamp(Math.round(ratio * 100), 5, 99);

  return {
    state: {
      stage,
      stopsRemaining,
      distanceRemainingMeters,
      lateralOffsetMeters,
      nearestStop: nearestProjected ? toPlainStopOption(nearestProjected) : prevState.nearestStop,
      targetStop: toPlainStopOption(geometry.targetStop),
      isOffRoute,
      passedTarget,
      progressPercent,
      firedApproaching,
      firedImminent,
      firedArrived,
      consecutiveOffRouteFixes,
      lastProjectedDistanceMeters: isOffRoute ? prevState.lastProjectedDistanceMeters : projectedDist,
      lastFixTimestampMs: fix.timestampMs,
      gpsAccuracyMeters: accuracy,
    },
    events,
  };
}

export function buildAlightNotificationPayload(
  routeShortName: string,
  progress: AlightMonitorProgress
) {
  const stageLabel = formatAlightStageLabel(progress.stage);
  const stopsLabel = formatAlightStopsRemaining(progress.stopsRemaining);
  const distanceLabel = formatAlightDistance(progress.distanceRemainingMeters);

  return {
    routeShortName,
    stopName: progress.targetStop.stopName,
    etaLabel: stopsLabel,
    distanceLabel,
    statusText: `${stageLabel} · ${stopsLabel} até ${progress.targetStop.stopName}`,
    sourceLabel: 'GPS offline',
    progressPercent: progress.progressPercent,
  };
}
