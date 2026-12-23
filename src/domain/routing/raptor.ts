import { haversineDistanceMeters } from '@/domain/geo/haversine';
import { getRecifeServiceContexts, shiftYYYYMMDD } from '@/domain/gtfs/time';
import type { DayOfWeekKey } from '@/domain/models/transit';

import {
  DEPARTURE_LOOKAHEAD_SECONDS,
  NEXT_SHIFT_START_SECONDS,
  PROGRESSIVE_WALK_RADII_METERS,
} from './itineraryBuilder';
import { planWithLegacyRaptor } from './legacyRaptor';
import { type ActiveServiceContext, planWithPatternNetwork } from './patternPlanner';
import { rankAndDeduplicateItineraries } from './scoring';
import type { PlannedItinerary, RoutePlanRequest, RoutingDataSource } from './types';

export { DEPARTURE_LOOKAHEAD_SECONDS, PROGRESSIVE_WALK_RADII_METERS };

export const MIN_TRANSIT_TRIP_DISTANCE_METERS = 50;

const NEXT_DAY_MAP: Record<DayOfWeekKey, DayOfWeekKey> = {
  sunday: 'monday',
  monday: 'tuesday',
  tuesday: 'wednesday',
  wednesday: 'thursday',
  thursday: 'friday',
  friday: 'saturday',
  saturday: 'sunday',
};

export async function planTransitRoutes(
  request: RoutePlanRequest,
  dataSource: RoutingDataSource
): Promise<PlannedItinerary[]> {
  if (
    request.origin.stopId &&
    request.destination.stopId &&
    request.origin.stopId === request.destination.stopId
  ) {
    return [];
  }

  const directMeters = haversineDistanceMeters(
    request.origin.lat,
    request.origin.lon,
    request.destination.lat,
    request.destination.lon
  );
  if (!Number.isFinite(directMeters) || directMeters < MIN_TRANSIT_TRIP_DISTANCE_METERS) {
    return [];
  }

  const contexts = getRecifeServiceContexts(request.now);
  const primaryCtx = contexts[0]!;
  const serviceSets = await Promise.all(
    contexts.map(async (ctx) => ({
      ctx,
      serviceIds: await dataSource.getActiveServiceIdsForDate(ctx.dateStr, ctx.dayOfWeek),
    }))
  );

  const activeContexts: ActiveServiceContext[] = serviceSets
    .filter((s) => s.serviceIds.length > 0)
    .map((s) => ({
      serviceIds: s.serviceIds,
      effectiveSeconds: s.ctx.effectiveSeconds,
      isPostMidnightCarryover: s.ctx.isPostMidnightCarryover,
    }));

  if (activeContexts.length === 0) {
    return [];
  }

  const nextShiftDay =
    primaryCtx.effectiveSeconds < NEXT_SHIFT_START_SECONDS
      ? primaryCtx.dayOfWeek
      : NEXT_DAY_MAP[primaryCtx.dayOfWeek];
  const nextShiftDateStr =
    primaryCtx.effectiveSeconds < NEXT_SHIFT_START_SECONDS
      ? primaryCtx.dateStr
      : shiftYYYYMMDD(primaryCtx.dateStr, 1);

  const nextShiftServiceIds = await dataSource.getActiveServiceIdsForDate(
    nextShiftDateStr,
    nextShiftDay
  );

  if (
    dataSource.getRoutePatternNetwork &&
    dataSource.getNextDepartureForRouteStop &&
    dataSource.getTripStopTimesForPair
  ) {
    return planWithPatternNetwork(request, dataSource, activeContexts, nextShiftServiceIds);
  }

  if (activeContexts.length === 1) {
    const legacyNow = await planWithLegacyRaptor(
      request,
      dataSource,
      activeContexts[0]!.serviceIds,
      activeContexts[0]!.effectiveSeconds,
      false
    );
    if (legacyNow.length > 0 || nextShiftServiceIds.length === 0) {
      return legacyNow;
    }
  } else {
    const batches = await Promise.all(
      activeContexts.map(async (ctx) => {
        const items = await planWithLegacyRaptor(
          request,
          dataSource,
          ctx.serviceIds,
          ctx.effectiveSeconds,
          false
        );
        return items.map((it) => ({
          it,
          waitFromNow: Math.max(0, it.departureSeconds - ctx.effectiveSeconds),
        }));
      })
    );
    const merged = batches
      .flat()
      .sort((a, b) => a.waitFromNow - b.waitFromNow)
      .map((entry) => entry.it);

    if (merged.length > 0) {
      return rankAndDeduplicateItineraries(merged, {
        onlySingleFare: request.onlySingleFare,
        maxResults: request.maxResults,
      });
    }
    if (nextShiftServiceIds.length === 0) {
      return [];
    }
  }

  return planWithLegacyRaptor(
    request,
    dataSource,
    nextShiftServiceIds,
    NEXT_SHIFT_START_SECONDS,
    true
  );
}
