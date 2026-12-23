import { cleanStopNameForDirection } from '@/domain/gtfs/directionLabel';
import type { ShapePoint } from '@/domain/models/transit';

import {
  assemblePlannedItinerary,
  createBusLeg,
  createEndpointWalkLeg,
  createTransferWalkLeg,
  sliceShapeGeometry,
} from './itineraryBuilder';
import type { FallbackLabel } from './legacyRaptorTransfers';
import type { SpatialAccessStop } from './patternGraph';
import type {
  BusLeg,
  ItineraryLeg,
  PlannedItinerary,
  RoutePlanRequest,
  RoutingDataSource,
  RoutingTripDetails,
} from './types';

export async function materializeLegacyLeafs(params: {
  destinationLeafs: FallbackLabel[];
  destAccessMap: Map<string, SpatialAccessStop>;
  maxWalkMeters: number | null;
  startSeconds: number;
  request: RoutePlanRequest;
  isNextShiftFallback: boolean;
  dataSource: RoutingDataSource;
  tripDetailsCache: Map<string, RoutingTripDetails>;
  shapeCache: Map<string, ShapePoint[]>;
}): Promise<PlannedItinerary[]> {
  const {
    destinationLeafs,
    destAccessMap,
    maxWalkMeters,
    startSeconds,
    request,
    isNextShiftFallback,
    dataSource,
    tripDetailsCache,
    shapeCache,
  } = params;

  const candidates: PlannedItinerary[] = [];

  for (let idx = 0; idx < destinationLeafs.length; idx += 1) {
    const leaf = destinationLeafs[idx]!;
    const finalDest = destAccessMap.get(leaf.stop.stopId);
    if (!finalDest) continue;

    const totalWalkMeters = leaf.totalWalkMeters + finalDest.walkMeters;
    if (maxWalkMeters !== null && totalWalkMeters > maxWalkMeters) continue;

    const chain: FallbackLabel[] = [];
    let cur: FallbackLabel | null = leaf;
    while (cur) {
      chain.push(cur);
      cur = cur.prevLabel;
    }
    chain.reverse();

    const legs: ItineraryLeg[] = [];
    const busLegs: BusLeg[] = [];
    const transferWalkMeters: number[] = [];
    const firstNode = chain[0]!;
    const firstAcc = firstNode.initialAccess;
    const departureSeconds = Math.max(startSeconds, firstNode.boardSeconds - firstAcc.walkSeconds);

    if (firstAcc.walkMeters > 0) {
      legs.push(
        createEndpointWalkLeg({
          fromLabel: request.origin.label,
          toLabel: cleanStopNameForDirection(firstAcc.stop.stopName),
          fromLat: request.origin.lat,
          fromLon: request.origin.lon,
          toLat: firstAcc.stop.stopLat,
          toLon: firstAcc.stop.stopLon,
          distanceMeters: firstAcc.walkMeters,
          durationSeconds: firstAcc.walkSeconds,
        })
      );
    }

    for (let c = 0; c < chain.length; c += 1) {
      const step = chain[c]!;
      const dep = step.departureCandidate;
      if (!dep || !step.boardStop) continue;
      if (c > 0) {
        const prev = chain[c - 1]!;
        transferWalkMeters.push(step.transferWalkMeters);
        legs.push(
          createTransferWalkLeg({
            fromStop: prev.stop,
            toStop: step.boardStop,
            distanceMeters: step.transferWalkMeters,
            walkSeconds: step.transferWalkSeconds,
            isInsideTi: step.isTransferInsideTi,
          })
        );
      }

      const details = tripDetailsCache.get(dep.tripId);
      if (dep.shapeId && !shapeCache.has(dep.shapeId)) {
        shapeCache.set(dep.shapeId, await dataSource.getShapePoints(dep.shapeId));
      }
      const shapePts = dep.shapeId ? (shapeCache.get(dep.shapeId) ?? []) : [];
      const geometry = sliceShapeGeometry(
        shapePts,
        step.boardStop,
        step.stop,
        details?.stopTimes ?? [],
        details?.stopsById ?? new Map(),
        step.boardStopSequence,
        step.alightStopSequence
      );

      const busLeg = createBusLeg({
        dep,
        boardStop: step.boardStop,
        alightStop: step.stop,
        boardSeconds: step.boardSeconds,
        alightSeconds: step.arrivalSeconds,
        stopCount: Math.max(1, step.alightStopSequence - step.boardStopSequence),
        geometry,
      });
      legs.push(busLeg);
      busLegs.push(busLeg);
    }

    if (busLegs.length === 0) continue;

    if (finalDest.walkMeters > 0) {
      legs.push(
        createEndpointWalkLeg({
          fromLabel: cleanStopNameForDirection(leaf.stop.stopName),
          toLabel: request.destination.label,
          fromLat: leaf.stop.stopLat,
          fromLon: leaf.stop.stopLon,
          toLat: request.destination.lat,
          toLon: request.destination.lon,
          distanceMeters: finalDest.walkMeters,
          durationSeconds: finalDest.walkSeconds,
        })
      );
    }

    candidates.push(
      assemblePlannedItinerary({
        index: idx,
        legs,
        busLegs,
        transferWalkMeters,
        totalWalkMeters,
        totalWalkSeconds: leaf.totalWalkSeconds + finalDest.walkSeconds,
        departureSeconds,
        arrivalSeconds: leaf.arrivalSeconds + finalDest.walkSeconds,
        isNextShiftFallback,
      })
    );
  }

  return candidates;
}
