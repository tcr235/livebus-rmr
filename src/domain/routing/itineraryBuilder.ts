import {
  buildShapeCumulativeDistances,
  projectStopOntoShape,
} from '@/domain/geo/shapeInterpolation';
import { cleanStopNameForDirection } from '@/domain/gtfs/directionLabel';
import { formatSecondsToHHMM } from '@/domain/gtfs/time';
import type { ShapePoint, Stop, StopTime } from '@/domain/models/transit';

import { classifyFareIntegration } from './fareIntegration';
import { computeItineraryScore } from './scoring';
import type {
  BusLeg,
  ItineraryLeg,
  PlannedItinerary,
  RoutingDepartureCandidate,
  WalkLeg,
} from './types';

export const DEPARTURE_LOOKAHEAD_SECONDS = 3 * 3600; // 3 horas
export const PROGRESSIVE_WALK_RADII_METERS = [1500, 3000, 5000] as const;

export const MAX_FALLBACK_ACCESS_STOPS = 32;
export const MAX_TRANSFER_WALK_METERS = 450;
export const MIN_TI_TRANSFER_WAIT_SECONDS = 120;
export const MIN_STREET_TRANSFER_WAIT_SECONDS = 150;
export const NEXT_SHIFT_START_SECONDS = 4 * 3600 + 30 * 60; // 04:30 AM
export const NEXT_SHIFT_NOTICE =
  'Sem ônibus neste horário · Próximas partidas no próximo turno (a partir de 04:30)';

export function sliceShapeGeometry(
  shape: readonly ShapePoint[],
  boardStop: Stop,
  alightStop: Stop,
  stopTimes: readonly StopTime[],
  stopsById: ReadonlyMap<string, Stop>,
  boardSeq: number,
  alightSeq: number
): { lat: number; lon: number }[] {
  if (shape.length >= 2) {
    const cumDist = buildShapeCumulativeDistances(shape);
    const boardProj = projectStopOntoShape(
      { lat: boardStop.stopLat, lon: boardStop.stopLon },
      shape,
      cumDist,
      0
    );
    const alightProj = projectStopOntoShape(
      { lat: alightStop.stopLat, lon: alightStop.stopLon },
      shape,
      cumDist,
      boardProj.index
    );

    if (alightProj.index > boardProj.index) {
      return shape
        .slice(boardProj.index, alightProj.index + 1)
        .map((pt) => ({ lat: pt.lat, lon: pt.lon }));
    }
  }

  const fallbackCoords: { lat: number; lon: number }[] = [];
  for (const st of stopTimes) {
    if (st.stopSequence >= boardSeq && st.stopSequence <= alightSeq) {
      const s = stopsById.get(st.stopId);
      if (s) {
        fallbackCoords.push({ lat: s.stopLat, lon: s.stopLon });
      }
    }
  }

  if (fallbackCoords.length >= 2) {
    return fallbackCoords;
  }

  return [
    { lat: boardStop.stopLat, lon: boardStop.stopLon },
    { lat: alightStop.stopLat, lon: alightStop.stopLon },
  ];
}

export function createEndpointWalkLeg(params: {
  fromLabel: string;
  toLabel: string;
  fromLat: number;
  fromLon: number;
  toLat: number;
  toLon: number;
  distanceMeters: number;
  durationSeconds: number;
}): WalkLeg {
  return {
    kind: 'walk',
    fromLabel: params.fromLabel,
    toLabel: params.toLabel,
    fromLat: params.fromLat,
    fromLon: params.fromLon,
    toLat: params.toLat,
    toLon: params.toLon,
    distanceMeters: params.distanceMeters,
    durationSeconds: params.durationSeconds,
    isTransfer: false,
  };
}

export function createTransferWalkLeg(params: {
  fromStop: Stop;
  toStop: Stop;
  distanceMeters: number;
  walkSeconds: number;
  isInsideTi: boolean;
}): WalkLeg {
  return {
    kind: 'walk',
    fromLabel: cleanStopNameForDirection(params.fromStop.stopName),
    toLabel: cleanStopNameForDirection(params.toStop.stopName),
    fromLat: params.fromStop.stopLat,
    fromLon: params.fromStop.stopLon,
    toLat: params.toStop.stopLat,
    toLon: params.toStop.stopLon,
    distanceMeters: params.distanceMeters,
    durationSeconds: params.isInsideTi ? MIN_TI_TRANSFER_WAIT_SECONDS : params.walkSeconds,
    isTransfer: true,
    isInsideTi: params.isInsideTi,
  };
}

export function createBusLeg(params: {
  dep: RoutingDepartureCandidate;
  boardStop: Stop;
  alightStop: Stop;
  boardSeconds: number;
  alightSeconds: number;
  stopCount: number;
  geometry: { lat: number; lon: number }[];
}): BusLeg {
  const { dep, boardStop, alightStop, boardSeconds, alightSeconds } = params;
  return {
    kind: 'bus',
    routeId: dep.routeId,
    routeShortName: dep.routeShortName,
    routeLongName: dep.routeLongName,
    tripId: dep.tripId,
    directionId: dep.directionId,
    directionTag: dep.directionId === 1 ? 'Volta' : 'Ida',
    tripHeadsign: dep.tripHeadsign || cleanStopNameForDirection(alightStop.stopName),
    shapeId: dep.shapeId,
    boardStop,
    alightStop,
    boardSeconds,
    alightSeconds,
    boardTime: formatSecondsToHHMM(boardSeconds),
    alightTime: formatSecondsToHHMM(alightSeconds),
    durationSeconds: Math.max(60, alightSeconds - boardSeconds),
    stopCount: params.stopCount,
    geometry: params.geometry,
  };
}

export function assemblePlannedItinerary(params: {
  index: number;
  legs: ItineraryLeg[];
  busLegs: BusLeg[];
  transferWalkMeters: number[];
  totalWalkMeters: number;
  totalWalkSeconds: number;
  departureSeconds: number;
  arrivalSeconds: number;
  isNextShiftFallback: boolean;
}): PlannedItinerary {
  const {
    index,
    legs,
    busLegs,
    transferWalkMeters,
    totalWalkMeters,
    totalWalkSeconds,
    departureSeconds,
    arrivalSeconds,
    isNextShiftFallback,
  } = params;

  const totalDurationSeconds = Math.max(60, arrivalSeconds - departureSeconds);
  const transfersCount = Math.max(0, busLegs.length - 1);
  const fareInfo = classifyFareIntegration(busLegs, transferWalkMeters);

  return {
    id: `${busLegs.map((b) => `${b.routeShortName}-${b.directionId}`).join('_')}_${index}`,
    legs,
    totalDurationSeconds,
    totalWalkMeters,
    totalWalkSeconds,
    busCount: busLegs.length,
    transfersCount,
    departureSeconds,
    arrivalSeconds,
    departureTime: formatSecondsToHHMM(departureSeconds),
    arrivalTime: formatSecondsToHHMM(arrivalSeconds),
    fareInfo,
    scoreSeconds: computeItineraryScore({
      totalDurationSeconds,
      totalWalkSeconds,
      transfersCount,
      fareInfo,
    }),
    highlights: [],
    isNextShiftFallback,
    scheduleNotice: isNextShiftFallback ? NEXT_SHIFT_NOTICE : null,
  };
}
