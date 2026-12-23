import type { ShapePoint } from '@/domain/models/transit';

import { DEPARTURE_LOOKAHEAD_SECONDS } from './itineraryBuilder';
import { materializeLegacyLeafs } from './legacyRaptorMaterialize';
import {
  attachSiblingPlatforms,
  buildNextTransferFrontier,
  type FallbackFrontierEntry,
  type FallbackLabel,
  pickFallbackAccessStops,
} from './legacyRaptorTransfers';
import type { SpatialAccessStop } from './patternGraph';
import { rankAndDeduplicateItineraries } from './scoring';
import type {
  PlannedItinerary,
  RoutePlanRequest,
  RoutingDataSource,
  RoutingDepartureCandidate,
  RoutingTripDetails,
} from './types';
import { boundingBoxAroundPoint } from './walking';

async function runRaptorRoundsForRadius(params: {
  originAccessMap: Map<string, SpatialAccessStop>;
  destAccessMap: Map<string, SpatialAccessStop>;
  dataSource: RoutingDataSource;
  serviceIds: readonly string[];
  startSeconds: number;
  maxRounds: number;
  maxWalkMeters: number | null;
  tripDetailsCache: Map<string, RoutingTripDetails>;
}): Promise<FallbackLabel[]> {
  const {
    originAccessMap,
    destAccessMap,
    dataSource,
    serviceIds,
    startSeconds,
    maxRounds,
    maxWalkMeters,
    tripDetailsCache,
  } = params;

  let frontierEntries = new Map<string, FallbackFrontierEntry>();
  for (const acc of originAccessMap.values()) {
    frontierEntries.set(acc.stop.stopId, {
      stop: acc.stop,
      earliestTimeSeconds: startSeconds + acc.walkSeconds,
      walkMeters: acc.walkMeters,
      walkSeconds: acc.walkSeconds,
      prevLabel: null,
      transferWalkMeters: 0,
      transferWalkSeconds: 0,
      isTransferInsideTi: false,
      initialAccess: acc,
    });
  }

  const destinationLeafs: FallbackLabel[] = [];
  const bestArrivalAtStop = new Map<string, number>();

  for (let round = 1; round <= maxRounds; round += 1) {
    if (frontierEntries.size === 0) break;

    const minDep = Math.min(
      ...Array.from(frontierEntries.values()).map((f) => f.earliestTimeSeconds)
    );
    const departures = await dataSource.getUpcomingDeparturesFromStops({
      stopIds: Array.from(frontierEntries.keys()),
      serviceIds,
      minDepartureSeconds: minDep,
      maxDepartureSeconds: minDep + DEPARTURE_LOOKAHEAD_SECONDS,
    });
    if (departures.length === 0) break;

    const bestTripPerRouteDir = new Map<
      string,
      { dep: RoutingDepartureCandidate; frontier: FallbackFrontierEntry }
    >();

    for (const dep of departures) {
      const f = frontierEntries.get(dep.boardStopId);
      if (!f || dep.departureSeconds < f.earliestTimeSeconds) continue;
      if (f.prevLabel?.departureCandidate?.routeId === dep.routeId) continue;
      const key = `${dep.routeId}:${dep.directionId}`;
      const existing = bestTripPerRouteDir.get(key);
      if (!existing || dep.departureSeconds < existing.dep.departureSeconds) {
        bestTripPerRouteDir.set(key, { dep, frontier: f });
      }
    }
    if (bestTripPerRouteDir.size === 0) break;

    const missingTripIds = Array.from(bestTripPerRouteDir.values())
      .map((x) => x.dep.tripId)
      .filter((id) => !tripDetailsCache.has(id));
    if (missingTripIds.length > 0) {
      const loaded = await dataSource.getTripStopTimesWithStops(missingTripIds);
      for (const [k, v] of loaded.entries()) tripDetailsCache.set(k, v);
    }

    const reachedInRound = new Map<string, FallbackLabel>();
    for (const { dep, frontier } of bestTripPerRouteDir.values()) {
      const details = tripDetailsCache.get(dep.tripId);
      if (!details) continue;
      for (const st of details.stopTimes) {
        if (st.stopSequence <= dep.boardStopSequence || st.arrivalSeconds < dep.departureSeconds) {
          continue;
        }
        const alightStop = details.stopsById.get(st.stopId);
        if (!alightStop) continue;

        const label: FallbackLabel = {
          round,
          stop: alightStop,
          arrivalSeconds: st.arrivalSeconds,
          totalWalkMeters: frontier.walkMeters,
          totalWalkSeconds: frontier.walkSeconds,
          prevLabel: frontier.prevLabel,
          boardStop: frontier.stop,
          boardSeconds: dep.departureSeconds,
          departureCandidate: dep,
          boardStopSequence: dep.boardStopSequence,
          alightStopSequence: st.stopSequence,
          transferWalkMeters: frontier.transferWalkMeters,
          transferWalkSeconds: frontier.transferWalkSeconds,
          isTransferInsideTi: frontier.isTransferInsideTi,
          initialAccess: frontier.initialAccess,
        };

        const destAcc = destAccessMap.get(alightStop.stopId);
        if (
          destAcc &&
          (maxWalkMeters === null || label.totalWalkMeters + destAcc.walkMeters <= maxWalkMeters)
        ) {
          destinationLeafs.push(label);
        }

        const prevBest = bestArrivalAtStop.get(alightStop.stopId);
        const curRound = reachedInRound.get(alightStop.stopId);
        if (
          (prevBest === undefined || st.arrivalSeconds < prevBest) &&
          (!curRound || st.arrivalSeconds < curRound.arrivalSeconds)
        ) {
          reachedInRound.set(alightStop.stopId, label);
          bestArrivalAtStop.set(alightStop.stopId, st.arrivalSeconds);
        }
      }
    }

    if (round >= maxRounds || reachedInRound.size === 0) break;
    frontierEntries = await buildNextTransferFrontier(reachedInRound, dataSource, maxWalkMeters);
  }

  return destinationLeafs;
}

export async function planWithLegacyRaptor(
  request: RoutePlanRequest,
  dataSource: RoutingDataSource,
  serviceIds: readonly string[],
  startSeconds: number,
  isNextShiftFallback: boolean
): Promise<PlannedItinerary[]> {
  const maxWalkMeters =
    request.maxWalkKm !== null ? Math.max(100, Math.round(request.maxWalkKm * 1000)) : null;
  const maxRounds = Math.max(1, Math.min(3, (request.maxTransfers ?? 2) + 1));
  const maxResults = request.maxResults ?? 10;

  const radiiToTry = maxWalkMeters !== null ? [maxWalkMeters] : [1000, 3500, 5000];
  const allUnboundedCandidates: PlannedItinerary[] = [];

  for (const radius of radiiToTry) {
    if (maxWalkMeters === null && radius > 3500 && allUnboundedCandidates.length > 0) break;

    const originBox = boundingBoxAroundPoint(request.origin.lat, request.origin.lon, radius);
    const destBox = boundingBoxAroundPoint(request.destination.lat, request.destination.lon, radius);
    const [rawOriginStops, rawDestStops] = await Promise.all([
      dataSource.getStopsInBoundingBox(originBox),
      dataSource.getStopsInBoundingBox(destBox),
    ]);
    const originAccessMap = pickFallbackAccessStops(
      request.origin.lat,
      request.origin.lon,
      rawOriginStops,
      radius
    );
    const destAccessMap = pickFallbackAccessStops(
      request.destination.lat,
      request.destination.lon,
      rawDestStops,
      radius
    );
    if (originAccessMap.size === 0 || destAccessMap.size === 0) continue;

    const [originSiblings, destSiblings] = await Promise.all([
      dataSource.getSiblingStationStops(Array.from(originAccessMap.keys())),
      dataSource.getSiblingStationStops(Array.from(destAccessMap.keys())),
    ]);
    attachSiblingPlatforms(originAccessMap, originSiblings);
    attachSiblingPlatforms(destAccessMap, destSiblings);

    const tripDetailsCache = new Map<string, RoutingTripDetails>();
    const shapeCache = new Map<string, ShapePoint[]>();
    const destinationLeafs = await runRaptorRoundsForRadius({
      originAccessMap,
      destAccessMap,
      dataSource,
      serviceIds,
      startSeconds,
      maxRounds,
      maxWalkMeters,
      tripDetailsCache,
    });
    if (destinationLeafs.length === 0) continue;

    const candidates = await materializeLegacyLeafs({
      destinationLeafs,
      destAccessMap,
      maxWalkMeters,
      startSeconds,
      request,
      isNextShiftFallback,
      dataSource,
      tripDetailsCache,
      shapeCache,
    });

    if (maxWalkMeters === null) {
      allUnboundedCandidates.push(...candidates);
      continue;
    }

    const ranked = rankAndDeduplicateItineraries(candidates, {
      onlySingleFare: request.onlySingleFare,
      maxResults,
    });
    if (ranked.length > 0) return ranked;
  }

  if (maxWalkMeters === null && allUnboundedCandidates.length > 0) {
    return rankAndDeduplicateItineraries(allUnboundedCandidates, {
      onlySingleFare: request.onlySingleFare,
      maxResults,
    });
  }

  return [];
}
