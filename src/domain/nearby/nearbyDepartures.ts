import { haversineDistanceMeters } from '@/domain/geo/haversine';
import type { Arrival, Stop } from '@/domain/models/transit';
import { estimateWalkMetrics } from '@/domain/routing/walking';

export const DEFAULT_NEARBY_RADIUS_METERS = 400;
export const NEARBY_RADIUS_OPTIONS = [250, 400, 600, 800] as const;
export const DEFAULT_NEARBY_WINDOW_MINUTES = 90;

export type NearbyAnchorSource = 'gps' | 'map_center';

export interface NearbyAnchor {
  lat: number;
  lon: number;
  source: NearbyAnchorSource;
}

export interface NearbyStopWithWalk {
  stop: Stop;
  straightDistanceMeters: number;
  walkDistanceMeters: number;
  walkDurationSeconds: number;
}

export type LeaveUrgency = 'leave_in' | 'leave_now' | 'tight' | 'missed';

export interface WalkSlackInfo {
  etaSeconds: number;
  walkDurationSeconds: number;
  slackSeconds: number;
  leaveInMinutes: number;
  canCatch: boolean;
  urgency: LeaveUrgency;
  leaveLabel: string;
  statusLabel: string;
}

export interface NearbyDepartureItem {
  arrival: Arrival;
  stop: Stop;
  straightDistanceMeters: number;
  walkDistanceMeters: number;
  walkDurationSeconds: number;
  slack: WalkSlackInfo;
}

export interface NearbyDepartureGroup {
  groupKey: string;
  routeId: string;
  routeShortName: string;
  routeLongName: string;
  directionId: number;
  tripHeadsign: string;
  isFavoriteRoute: boolean;
  primary: NearbyDepartureItem;
  subsequentDepartures: NearbyDepartureItem[];
}

export interface GroupNearbyDeparturesInput {
  stops: readonly NearbyStopWithWalk[];
  arrivals: readonly Arrival[];
  favoriteRouteIds: readonly string[];
  stopIdAliasMap?: Readonly<Record<string, string>>;
  maxSubsequentPerGroup?: number;
}

export function buildNearbyStopWithWalk(
  stop: Stop,
  anchorLat: number,
  anchorLon: number
): NearbyStopWithWalk {
  const straightDistanceMeters = Math.round(
    haversineDistanceMeters(anchorLat, anchorLon, stop.stopLat, stop.stopLon)
  );
  const walk = estimateWalkMetrics(anchorLat, anchorLon, stop.stopLat, stop.stopLon);
  return {
    stop,
    straightDistanceMeters,
    walkDistanceMeters: walk.distanceMeters,
    walkDurationSeconds: walk.durationSeconds,
  };
}

export function computeWalkSlack(
  etaSeconds: number,
  walkDurationSeconds: number
): WalkSlackInfo {
  const safeEta = Math.max(0, Math.round(etaSeconds));
  const safeWalk = Math.max(0, Math.round(walkDurationSeconds));
  const slackSeconds = safeEta - safeWalk;

  if (slackSeconds >= 60) {
    const leaveInMinutes = Math.floor(slackSeconds / 60);
    return {
      etaSeconds: safeEta,
      walkDurationSeconds: safeWalk,
      slackSeconds,
      leaveInMinutes,
      canCatch: true,
      urgency: 'leave_in',
      leaveLabel: `Saia em ${leaveInMinutes} min`,
      statusLabel: 'Dá tempo',
    };
  }

  if (slackSeconds >= 0) {
    return {
      etaSeconds: safeEta,
      walkDurationSeconds: safeWalk,
      slackSeconds,
      leaveInMinutes: 0,
      canCatch: true,
      urgency: 'leave_now',
      leaveLabel: 'Saia agora',
      statusLabel: 'Dá tempo',
    };
  }

  if (slackSeconds >= -60) {
    return {
      etaSeconds: safeEta,
      walkDurationSeconds: safeWalk,
      slackSeconds,
      leaveInMinutes: 0,
      canCatch: false,
      urgency: 'tight',
      leaveLabel: 'Apertado',
      statusLabel: 'Apertado',
    };
  }

  return {
    etaSeconds: safeEta,
    walkDurationSeconds: safeWalk,
    slackSeconds,
    leaveInMinutes: 0,
    canCatch: false,
    urgency: 'missed',
    leaveLabel: 'Não dá tempo',
    statusLabel: 'Sem tempo',
  };
}

export function formatWalkDurationShort(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  if (safe === 0) {
    return 'na parada';
  }
  if (safe < 60) {
    return '< 1 min a pé';
  }
  return `${Math.round(safe / 60)} min a pé`;
}

export function formatEtaShort(etaSeconds: number): string {
  const safe = Math.max(0, Math.round(etaSeconds));
  if (safe < 60) {
    return 'agora';
  }
  return `${Math.round(safe / 60)} min`;
}

function isBetterStopForSameTrip(
  candidate: NearbyDepartureItem,
  current: NearbyDepartureItem
): boolean {
  if (candidate.slack.canCatch !== current.slack.canCatch) {
    return candidate.slack.canCatch;
  }
  if (candidate.walkDurationSeconds !== current.walkDurationSeconds) {
    return candidate.walkDurationSeconds < current.walkDurationSeconds;
  }
  if (candidate.slack.slackSeconds !== current.slack.slackSeconds) {
    return candidate.slack.slackSeconds > current.slack.slackSeconds;
  }
  return candidate.straightDistanceMeters < current.straightDistanceMeters;
}

export function groupNearbyDepartures(
  input: GroupNearbyDeparturesInput
): NearbyDepartureGroup[] {
  const {
    stops,
    arrivals,
    favoriteRouteIds,
    stopIdAliasMap,
    maxSubsequentPerGroup = 2,
  } = input;

  if (stops.length === 0 || arrivals.length === 0) {
    return [];
  }

  const stopsById = new Map<string, NearbyStopWithWalk>();
  for (const entry of stops) {
    stopsById.set(entry.stop.stopId, entry);
  }
  const favoriteSet = new Set(favoriteRouteIds);

  const groupedByTrip = new Map<
    string,
    {
      routeId: string;
      routeShortName: string;
      routeLongName: string;
      directionId: number;
      tripHeadsign: string;
      trips: Map<string, NearbyDepartureItem>;
    }
  >();

  for (const arrival of arrivals) {
    const directStop = stopsById.get(arrival.stopId);
    const aliasParentId = stopIdAliasMap?.[arrival.stopId];
    const stopEntry = directStop ?? (aliasParentId ? stopsById.get(aliasParentId) : undefined);
    if (!stopEntry) {
      continue;
    }

    const headsignDisplay = arrival.tripHeadsign.trim() || arrival.routeLongName;
    const groupKey = `${arrival.routeId}::${arrival.directionId}::${arrival.tripHeadsign.trim().toLowerCase()}`;
    const item: NearbyDepartureItem = {
      arrival,
      stop: stopEntry.stop,
      straightDistanceMeters: stopEntry.straightDistanceMeters,
      walkDistanceMeters: stopEntry.walkDistanceMeters,
      walkDurationSeconds: stopEntry.walkDurationSeconds,
      slack: computeWalkSlack(arrival.etaSeconds, stopEntry.walkDurationSeconds),
    };

    let bucket = groupedByTrip.get(groupKey);
    if (!bucket) {
      bucket = {
        routeId: arrival.routeId,
        routeShortName: arrival.routeShortName,
        routeLongName: arrival.routeLongName,
        directionId: arrival.directionId,
        tripHeadsign: headsignDisplay,
        trips: new Map(),
      };
      groupedByTrip.set(groupKey, bucket);
    }

    const existingTrip = bucket.trips.get(arrival.tripId);
    if (!existingTrip || isBetterStopForSameTrip(item, existingTrip)) {
      bucket.trips.set(arrival.tripId, item);
    }
  }

  const groups: NearbyDepartureGroup[] = [];

  for (const [groupKey, bucket] of groupedByTrip.entries()) {
    const uniqueItems = Array.from(bucket.trips.values()).sort((a, b) => {
      if (a.arrival.etaSeconds !== b.arrival.etaSeconds) {
        return a.arrival.etaSeconds - b.arrival.etaSeconds;
      }
      return a.walkDurationSeconds - b.walkDurationSeconds;
    });

    if (uniqueItems.length === 0) {
      continue;
    }

    const catchableIndex = uniqueItems.findIndex((item) => item.slack.canCatch);
    const primaryIndex = catchableIndex >= 0 ? catchableIndex : 0;
    const primary = uniqueItems[primaryIndex]!;
    const subsequentDepartures = uniqueItems
      .slice(primaryIndex + 1, primaryIndex + 1 + maxSubsequentPerGroup);

    groups.push({
      groupKey,
      routeId: bucket.routeId,
      routeShortName: bucket.routeShortName,
      routeLongName: bucket.routeLongName,
      directionId: bucket.directionId,
      tripHeadsign: bucket.tripHeadsign,
      isFavoriteRoute: favoriteSet.has(bucket.routeId),
      primary,
      subsequentDepartures,
    });
  }

  groups.sort((a, b) => {
    if (a.isFavoriteRoute !== b.isFavoriteRoute) {
      return a.isFavoriteRoute ? -1 : 1;
    }
    if (a.primary.slack.canCatch !== b.primary.slack.canCatch) {
      return a.primary.slack.canCatch ? -1 : 1;
    }
    if (a.primary.arrival.etaSeconds !== b.primary.arrival.etaSeconds) {
      return a.primary.arrival.etaSeconds - b.primary.arrival.etaSeconds;
    }
    if (a.primary.walkDurationSeconds !== b.primary.walkDurationSeconds) {
      return a.primary.walkDurationSeconds - b.primary.walkDurationSeconds;
    }
    return a.routeShortName.localeCompare(b.routeShortName, 'pt-BR', { numeric: true });
  });

  return groups;
}
