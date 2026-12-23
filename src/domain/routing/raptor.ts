import { getRecifeServiceContexts, shiftYYYYMMDD } from '@/domain/gtfs/time';
import type { DayOfWeekKey } from '@/domain/models/transit';

import {
  DEPARTURE_LOOKAHEAD_SECONDS,
  NEXT_SHIFT_START_SECONDS,
  PROGRESSIVE_WALK_RADII_METERS,
} from './itineraryBuilder';
import { planWithLegacyRaptor } from './legacyRaptor';
import { planWithPatternNetwork } from './patternPlanner';
import type { PlannedItinerary, RoutePlanRequest, RoutingDataSource } from './types';

export { DEPARTURE_LOOKAHEAD_SECONDS, PROGRESSIVE_WALK_RADII_METERS };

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
  const contexts = getRecifeServiceContexts(request.now);
  const primaryCtx = contexts[0]!;
  const serviceSets = await Promise.all(
    contexts.map(async (ctx) => ({
      ctx,
      serviceIds: await dataSource.getActiveServiceIdsForDate(ctx.dateStr, ctx.dayOfWeek),
    }))
  );

  const activeContext =
    serviceSets.find((s) => s.serviceIds.length > 0 && !s.ctx.isPostMidnightCarryover) ??
    serviceSets.find((s) => s.serviceIds.length > 0) ??
    { ctx: primaryCtx, serviceIds: [] as string[] };

  if (activeContext.serviceIds.length === 0) {
    return [];
  }

  const nextShiftDay =
    activeContext.ctx.effectiveSeconds < NEXT_SHIFT_START_SECONDS
      ? activeContext.ctx.dayOfWeek
      : NEXT_DAY_MAP[activeContext.ctx.dayOfWeek];
  const nextShiftDateStr =
    activeContext.ctx.effectiveSeconds < NEXT_SHIFT_START_SECONDS
      ? activeContext.ctx.dateStr
      : shiftYYYYMMDD(activeContext.ctx.dateStr, 1);

  const nextShiftServiceIds = await dataSource.getActiveServiceIdsForDate(
    nextShiftDateStr,
    nextShiftDay
  );

  if (
    dataSource.getRoutePatternNetwork &&
    dataSource.getNextDepartureForRouteStop &&
    dataSource.getTripStopTimesForPair
  ) {
    return planWithPatternNetwork(
      request,
      dataSource,
      activeContext.serviceIds,
      activeContext.ctx.effectiveSeconds,
      nextShiftServiceIds
    );
  }

  const legacyNow = await planWithLegacyRaptor(
    request,
    dataSource,
    activeContext.serviceIds,
    activeContext.ctx.effectiveSeconds,
    false
  );
  if (legacyNow.length > 0 || nextShiftServiceIds.length === 0) {
    return legacyNow;
  }

  return planWithLegacyRaptor(
    request,
    dataSource,
    nextShiftServiceIds,
    NEXT_SHIFT_START_SECONDS,
    true
  );
}
