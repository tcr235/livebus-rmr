import type { BusMotionStatus, ShapePoint, StopTime } from '@/domain/models/transit';

import { clamp, haversineDistanceMeters, initialBearingDegrees } from './haversine';

export interface InterpolatedPosition {
  lat: number;
  lon: number;
  bearing: number;
  progress: number;
  etaSeconds: number;
  distanceToTargetMeters: number;
  status: BusMotionStatus;
}

export function buildShapeCumulativeDistances(shape: readonly ShapePoint[]): number[] {
  if (shape.length === 0) {
    return [];
  }

  let hasValidShapeDist = true;
  let prevDist = -1;
  const distFromField: number[] = [];
  for (const pt of shape) {
    if (pt.distTraveled === null || !Number.isFinite(pt.distTraveled) || pt.distTraveled < prevDist) {
      hasValidShapeDist = false;
      break;
    }
    prevDist = pt.distTraveled;
    distFromField.push(pt.distTraveled);
  }

  if (hasValidShapeDist && distFromField[distFromField.length - 1]! > 0) {
    return distFromField;
  }

  const cumulative: number[] = [0];
  let acc = 0;
  for (let i = 1; i < shape.length; i += 1) {
    const prev = shape[i - 1]!;
    const curr = shape[i]!;
    acc += haversineDistanceMeters(prev.lat, prev.lon, curr.lat, curr.lon);
    cumulative.push(acc);
  }
  return cumulative;
}

export function projectStopOntoShape(
  stop: { lat: number; lon: number },
  shape: readonly ShapePoint[],
  cumulativeDistances: readonly number[],
  minIndex = 0
): { index: number; distance: number } {
  if (shape.length === 0) {
    return { index: 0, distance: 0 };
  }

  const startIdx = clamp(minIndex, 0, shape.length - 1);
  let bestIdx = startIdx;
  let bestDistMeters = Infinity;

  for (let i = startIdx; i < shape.length; i += 1) {
    const pt = shape[i]!;
    const d = haversineDistanceMeters(stop.lat, stop.lon, pt.lat, pt.lon);
    if (d < bestDistMeters) {
      bestDistMeters = d;
      bestIdx = i;
    }
  }

  return {
    index: bestIdx,
    distance: cumulativeDistances[bestIdx] ?? 0,
  };
}

export function interpolateCoordinateAtDistance(
  shape: readonly ShapePoint[],
  cumulativeDistances: readonly number[],
  targetDistance: number
): { lat: number; lon: number; bearing: number } {
  if (shape.length === 0) {
    return { lat: 0, lon: 0, bearing: 0 };
  }
  if (shape.length === 1) {
    return { lat: shape[0]!.lat, lon: shape[0]!.lon, bearing: 0 };
  }

  const totalDist = cumulativeDistances[cumulativeDistances.length - 1] ?? 0;
  const clampedDist = clamp(targetDistance, cumulativeDistances[0] ?? 0, totalDist);

  for (let i = 1; i < shape.length; i += 1) {
    const d0 = cumulativeDistances[i - 1]!;
    const d1 = cumulativeDistances[i]!;
    if (clampedDist <= d1 || i === shape.length - 1) {
      const p0 = shape[i - 1]!;
      const p1 = shape[i]!;
      const span = d1 - d0;
      const ratio = span > 0 ? clamp((clampedDist - d0) / span, 0, 1) : 0;
      const lat = p0.lat + (p1.lat - p0.lat) * ratio;
      const lon = p0.lon + (p1.lon - p0.lon) * ratio;
      const bearing = initialBearingDegrees(p0.lat, p0.lon, p1.lat, p1.lon);
      return { lat, lon, bearing };
    }
  }

  const last = shape[shape.length - 1]!;
  const prev = shape[shape.length - 2]!;
  return {
    lat: last.lat,
    lon: last.lon,
    bearing: initialBearingDegrees(prev.lat, prev.lon, last.lat, last.lon),
  };
}

export interface InterpolateTripParams {
  stopTimes: readonly StopTime[];
  stopCoords: ReadonlyMap<string, { lat: number; lon: number }>;
  shape: readonly ShapePoint[];
  targetStopSequence: number;
  tNowSeconds: number;
  delaySeconds: number;
}

function resolveStopDistanceOnShape(
  stopTime: StopTime,
  stopCoords: ReadonlyMap<string, { lat: number; lon: number }>,
  shape: readonly ShapePoint[],
  cumulativeDistances: readonly number[],
  minIndex: number,
  useShapeDistTraveled: boolean
): { index: number; distance: number } {
  if (
    useShapeDistTraveled &&
    stopTime.shapeDistTraveled !== null &&
    Number.isFinite(stopTime.shapeDistTraveled)
  ) {
    return { index: minIndex, distance: stopTime.shapeDistTraveled };
  }
  const coord = stopCoords.get(stopTime.stopId);
  if (!coord || shape.length === 0) {
    return { index: minIndex, distance: 0 };
  }
  return projectStopOntoShape(coord, shape, cumulativeDistances, minIndex);
}

export function interpolateTripPosition(params: InterpolateTripParams): InterpolatedPosition | null {
  const { stopTimes, stopCoords, shape, targetStopSequence, tNowSeconds, delaySeconds } = params;
  if (stopTimes.length === 0) {
    return null;
  }

  const targetStop =
    stopTimes.find((st) => st.stopSequence === targetStopSequence) ??
    stopTimes[stopTimes.length - 1]!;
  const firstStop = stopTimes[0]!;
  const lastStop = stopTimes[stopTimes.length - 1]!;

  const tEff = tNowSeconds - delaySeconds;
  const etaSeconds = Math.max(0, Math.round(targetStop.arrivalSeconds + delaySeconds - tNowSeconds));

  const hasShape = shape.length > 0;
  const cumulative = hasShape ? buildShapeCumulativeDistances(shape) : [];
  const canUseShapeDistTraveled =
    hasShape &&
    shape.every((pt) => pt.distTraveled !== null) &&
    stopTimes.every((st) => st.shapeDistTraveled !== null);

  const targetProj = resolveStopDistanceOnShape(
    targetStop,
    stopCoords,
    shape,
    cumulative,
    0,
    canUseShapeDistTraveled
  );

  // Caso de borda 1: ônibus ainda não saiu do terminal
  if (tEff < firstStop.departureSeconds) {
    const startCoord = hasShape
      ? interpolateCoordinateAtDistance(shape, cumulative, cumulative[0] ?? 0)
      : {
          ...(stopCoords.get(firstStop.stopId) ?? { lat: 0, lon: 0 }),
          bearing: 0,
        };
    const startDist = resolveStopDistanceOnShape(
      firstStop,
      stopCoords,
      shape,
      cumulative,
      0,
      canUseShapeDistTraveled
    ).distance;

    return {
      lat: startCoord.lat,
      lon: startCoord.lon,
      bearing: startCoord.bearing,
      progress: 0,
      etaSeconds,
      distanceToTargetMeters: Math.max(0, Math.round(targetProj.distance - startDist)),
      status: 'awaiting_departure',
    };
  }

  // Encontra o trecho ativo (prevStop, nextStop) com projeção monotônica no shape
  let prevStop = firstStop;
  let nextStop = stopTimes[1] ?? firstStop;
  let prevProjIdx = 0;

  if (tEff >= lastStop.arrivalSeconds) {
    prevStop = stopTimes[Math.max(0, stopTimes.length - 2)]!;
    nextStop = lastStop;
  } else {
    for (let i = 0; i < stopTimes.length - 1; i += 1) {
      const curr = stopTimes[i]!;
      const next = stopTimes[i + 1]!;
      if (tEff <= next.arrivalSeconds || i === stopTimes.length - 2) {
        prevStop = curr;
        nextStop = next;
        break;
      }
      if (!canUseShapeDistTraveled && hasShape) {
        const coord = stopCoords.get(curr.stopId);
        if (coord) {
          prevProjIdx = projectStopOntoShape(coord, shape, cumulative, prevProjIdx).index;
        }
      }
    }
  }

  const prevDep = prevStop.departureSeconds;
  const nextArr = nextStop.arrivalSeconds;
  // Caso de borda 2: timestamps consecutivos iguais (prevDep === nextArr)
  const segmentFraction =
    nextArr <= prevDep ? 1 : clamp((tEff - prevDep) / Math.max(1, nextArr - prevDep), 0, 1);

  if (hasShape) {
    const prevProj = resolveStopDistanceOnShape(
      prevStop,
      stopCoords,
      shape,
      cumulative,
      prevProjIdx,
      canUseShapeDistTraveled
    );
    const nextProj = resolveStopDistanceOnShape(
      nextStop,
      stopCoords,
      shape,
      cumulative,
      prevProj.index,
      canUseShapeDistTraveled
    );

    const currentDist = prevProj.distance + segmentFraction * (nextProj.distance - prevProj.distance);
    const coord = interpolateCoordinateAtDistance(shape, cumulative, currentDist);

    const totalStartDist = resolveStopDistanceOnShape(
      firstStop,
      stopCoords,
      shape,
      cumulative,
      0,
      canUseShapeDistTraveled
    ).distance;
    const totalEndDist = Math.max(totalStartDist + 1, targetProj.distance);
    const overallProgress = clamp((currentDist - totalStartDist) / (totalEndDist - totalStartDist), 0, 1);

    const distanceToTargetMeters = Math.max(0, Math.round(targetProj.distance - currentDist));
    const status: BusMotionStatus = etaSeconds <= 60 ? 'arriving' : 'in_transit';

    return {
      lat: coord.lat,
      lon: coord.lon,
      bearing: coord.bearing,
      progress: overallProgress,
      etaSeconds,
      distanceToTargetMeters,
      status,
    };
  }

  // Fallback caso não exista shape cadastrado para a viagem
  const prevCoord = stopCoords.get(prevStop.stopId) ?? { lat: 0, lon: 0 };
  const nextCoord = stopCoords.get(nextStop.stopId) ?? prevCoord;
  const lat = prevCoord.lat + (nextCoord.lat - prevCoord.lat) * segmentFraction;
  const lon = prevCoord.lon + (nextCoord.lon - prevCoord.lon) * segmentFraction;
  const targetCoord = stopCoords.get(targetStop.stopId) ?? nextCoord;

  return {
    lat,
    lon,
    bearing: initialBearingDegrees(prevCoord.lat, prevCoord.lon, nextCoord.lat, nextCoord.lon),
    progress: segmentFraction,
    etaSeconds,
    distanceToTargetMeters: Math.round(
      haversineDistanceMeters(lat, lon, targetCoord.lat, targetCoord.lon)
    ),
    status: etaSeconds <= 60 ? 'arriving' : 'in_transit',
  };
}
