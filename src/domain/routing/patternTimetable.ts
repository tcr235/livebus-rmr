import { cleanStopNameForDirection } from '@/domain/gtfs/directionLabel';
import type { ShapePoint, Stop, StopTime } from '@/domain/models/transit';

import {
  assemblePlannedItinerary,
  createBusLeg,
  createEndpointWalkLeg,
  createTransferWalkLeg,
  DEPARTURE_LOOKAHEAD_SECONDS,
  MIN_STREET_TRANSFER_WAIT_SECONDS,
  MIN_TI_TRANSFER_WAIT_SECONDS,
  sliceShapeGeometry,
} from './itineraryBuilder';
import type { TopologyCandidateChain } from './patternGraph';
import type {
  BusLeg,
  ItineraryLeg,
  PlannedItinerary,
  RoutePlanRequest,
  RoutingDataSource,
  RoutingDepartureCandidate,
} from './types';

export interface RawEvaluatedLeg {
  dep: RoutingDepartureCandidate;
  boardStop: Stop;
  alightStop: Stop;
  boardSeconds: number;
  alightSeconds: number;
  boardSeq: number;
  alightSeq: number;
  stopCount: number;
  stopTimes: StopTime[];
  stopsById: ReadonlyMap<string, Stop>;
}

export interface EvaluatedChainResult {
  chain: TopologyCandidateChain;
  evaluatedLegs: RawEvaluatedLeg[];
  departureSeconds: number;
  arrivalSeconds: number;
}

type TripPairResult = {
  alightSeconds: number;
  alightStopSequence: number;
  stopTimes: StopTime[];
  stopsById: Map<string, Stop>;
} | null;

export interface ChainEvalCaches {
  serviceKey: string;
  depCache: Map<string, Promise<RoutingDepartureCandidate | null>>;
  tripPairCache: Map<string, Promise<TripPairResult>>;
}

function memoizePromise<T>(cache: Map<string, Promise<T>> | undefined, key: string, load: () => Promise<T>): Promise<T> {
  if (!cache) return load();
  let pending = cache.get(key);
  if (!pending) {
    pending = load();
    cache.set(key, pending);
  }
  return pending;
}

function fetchDeparture(
  getNextDep: NonNullable<RoutingDataSource['getNextDepartureForRouteStop']>,
  routeId: string,
  directionId: number,
  stopId: string,
  serviceIds: readonly string[],
  cursorTime: number,
  caches?: ChainEvalCaches
): Promise<RoutingDepartureCandidate | null> {
  const key = `${routeId}|${directionId}|${stopId}|${Math.floor(cursorTime / 60)}|${caches?.serviceKey ?? ''}`;
  return memoizePromise(caches?.depCache, key, () =>
    getNextDep({
      routeId,
      directionId,
      stopId,
      serviceIds,
      minDepartureSeconds: cursorTime,
      maxDepartureSeconds: cursorTime + DEPARTURE_LOOKAHEAD_SECONDS,
    })
  );
}

function fetchTripPair(
  getTripPair: NonNullable<RoutingDataSource['getTripStopTimesForPair']>,
  tripId: string,
  boardStopSequence: number,
  alightStopId: string,
  caches?: ChainEvalCaches
): Promise<TripPairResult> {
  const key = `${tripId}|${boardStopSequence}|${alightStopId}`;
  return memoizePromise(caches?.tripPairCache, key, () =>
    getTripPair({ tripId, boardStopSequence, alightStopId })
  );
}

export async function evaluateChainTimetable(
  chain: TopologyCandidateChain,
  serviceIds: readonly string[],
  startTimeSeconds: number,
  dataSource: RoutingDataSource,
  caches?: ChainEvalCaches
): Promise<EvaluatedChainResult | null> {
  if (!dataSource.getNextDepartureForRouteStop || !dataSource.getTripStopTimesForPair) {
    return null;
  }

  const getNextDep = dataSource.getNextDepartureForRouteStop.bind(dataSource);
  const getTripPair = dataSource.getTripStopTimesForPair.bind(dataSource);
  const evaluatedLegs: RawEvaluatedLeg[] = [];
  let cursorTime = startTimeSeconds + chain.originAccess.walkSeconds;

  for (let i = 0; i < chain.legs.length; i += 1) {
    const tLeg = chain.legs[i]!;
    if (i > 0) {
      const xfer = chain.transfers[i - 1]!;
      cursorTime += xfer.isInsideTi
        ? MIN_TI_TRANSFER_WAIT_SECONDS
        : Math.max(MIN_STREET_TRANSFER_WAIT_SECONDS, xfer.walkSeconds + 60);
    }

    const dep = await fetchDeparture(getNextDep, tLeg.pattern.routeId, tLeg.pattern.directionId, tLeg.boardStop.stopId, serviceIds, cursorTime, caches);
    if (!dep) return null;

    const tripPair = await fetchTripPair(getTripPair, dep.tripId, dep.boardStopSequence, tLeg.alightStop.stopId, caches);
    if (!tripPair) return null;

    const stopCount = tripPair.stopTimes.filter(
      (st) => st.stopSequence > dep.boardStopSequence && st.stopSequence <= tripPair.alightStopSequence
    ).length;

    evaluatedLegs.push({
      dep,
      boardStop: tLeg.boardStop,
      alightStop: tLeg.alightStop,
      boardSeconds: dep.departureSeconds,
      alightSeconds: tripPair.alightSeconds,
      boardSeq: dep.boardStopSequence,
      alightSeq: tripPair.alightStopSequence,
      stopCount: Math.max(1, stopCount),
      stopTimes: tripPair.stopTimes,
      stopsById: tripPair.stopsById,
    });
    cursorTime = tripPair.alightSeconds;
  }

  if (evaluatedLegs.length === 0) return null;

  const firstLeg = evaluatedLegs[0]!;
  const lastLeg = evaluatedLegs[evaluatedLegs.length - 1]!;
  return {
    chain,
    evaluatedLegs,
    departureSeconds: Math.max(startTimeSeconds, firstLeg.boardSeconds - chain.originAccess.walkSeconds),
    arrivalSeconds: lastLeg.alightSeconds + chain.destAccess.walkSeconds,
  };
}

function buildAccessWalk(from: { label: string; lat: number; lon: number }, to: { label: string; lat: number; lon: number }, distanceMeters: number, durationSeconds: number) {
  return createEndpointWalkLeg({ fromLabel: from.label, toLabel: to.label, fromLat: from.lat, fromLon: from.lon, toLat: to.lat, toLon: to.lon, distanceMeters, durationSeconds });
}

export async function materializePatternItineraries(
  request: RoutePlanRequest,
  evaluated: EvaluatedChainResult[],
  options: { isNextShiftFallback: boolean }
): Promise<PlannedItinerary[]> {
  return evaluated.map((item, idx) => {
    const { chain, evaluatedLegs, departureSeconds, arrivalSeconds } = item;
    const { originAccess, destAccess } = chain;
    const legs: ItineraryLeg[] = [];
    const busLegs: BusLeg[] = [];
    const transferWalkMeters: number[] = [];
    let totalWalkSeconds = originAccess.walkSeconds + destAccess.walkSeconds;

    if (originAccess.walkMeters > 0) {
      const stop = originAccess.stop;
      legs.push(buildAccessWalk(request.origin, { label: cleanStopNameForDirection(stop.stopName), lat: stop.stopLat, lon: stop.stopLon }, originAccess.walkMeters, originAccess.walkSeconds));
    }

    evaluatedLegs.forEach((raw, i) => {
      if (i > 0) {
        const xfer = chain.transfers[i - 1]!;
        transferWalkMeters.push(xfer.walkMeters);
        totalWalkSeconds += xfer.walkSeconds;
        legs.push(createTransferWalkLeg({ fromStop: xfer.fromStop, toStop: xfer.toStop, distanceMeters: xfer.walkMeters, walkSeconds: xfer.walkSeconds, isInsideTi: xfer.isInsideTi }));
      }
      const busLeg = createBusLeg({ dep: raw.dep, boardStop: raw.boardStop, alightStop: raw.alightStop, boardSeconds: raw.boardSeconds, alightSeconds: raw.alightSeconds, stopCount: raw.stopCount, geometry: [] });
      legs.push(busLeg);
      busLegs.push(busLeg);
    });

    if (destAccess.walkMeters > 0) {
      const stop = destAccess.stop;
      legs.push(buildAccessWalk({ label: cleanStopNameForDirection(stop.stopName), lat: stop.stopLat, lon: stop.stopLon }, request.destination, destAccess.walkMeters, destAccess.walkSeconds));
    }

    return assemblePlannedItinerary({
      index: idx,
      legs,
      busLegs,
      transferWalkMeters,
      totalWalkMeters: chain.totalWalkMeters,
      totalWalkSeconds,
      departureSeconds,
      arrivalSeconds,
      isNextShiftFallback: options.isNextShiftFallback,
    });
  });
}

export async function populateWinningShapes(
  winners: readonly PlannedItinerary[],
  evaluated: EvaluatedChainResult[],
  dataSource: RoutingDataSource,
  shapeCache: Map<string, ShapePoint[]>
): Promise<PlannedItinerary[]> {
  const evalByIndex = new Map<number, RawEvaluatedLeg[]>();
  evaluated.forEach((ev, idx) => evalByIndex.set(idx, ev.evaluatedLegs));

  const neededShapes = new Set<string>();
  for (const w of winners) {
    for (const leg of w.legs) {
      if (leg.kind === 'bus' && leg.shapeId && !shapeCache.has(leg.shapeId)) neededShapes.add(leg.shapeId);
    }
  }
  await Promise.all(Array.from(neededShapes).map(async (id) => shapeCache.set(id, await dataSource.getShapePoints(id))));

  return winners.map((w) => {
    const rawLegs = evalByIndex.get(Number(w.id.split('_').pop() ?? '0')) ?? [];
    let busPos = 0;
    return {
      ...w,
      legs: w.legs.map((leg) => {
        if (leg.kind !== 'bus') return leg;
        const raw = rawLegs[busPos++];
        const shapePts = leg.shapeId ? (shapeCache.get(leg.shapeId) ?? []) : [];
        const geometry = sliceShapeGeometry(shapePts, leg.boardStop, leg.alightStop, raw?.stopTimes ?? [], raw?.stopsById ?? new Map(), raw?.boardSeq ?? 0, raw?.alightSeq ?? 0);
        return { ...leg, geometry };
      }),
    };
  });
}
