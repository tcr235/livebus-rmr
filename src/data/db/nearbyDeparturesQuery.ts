import { haversineDistanceMeters } from '@/domain/geo/haversine';
import { resolveActiveServiceIds } from '@/domain/gtfs/calendar';
import { formatSecondsToHHMM, getRecifeServiceContexts } from '@/domain/gtfs/time';
import type {
  Arrival,
  CalendarDateEntry,
  CalendarEntry,
  Stop,
  StopCategory,
} from '@/domain/models/transit';
import {
  buildNearbyStopWithWalk,
  DEFAULT_NEARBY_RADIUS_METERS,
  DEFAULT_NEARBY_WINDOW_MINUTES,
  type NearbyStopWithWalk,
} from '@/domain/nearby/nearbyDepartures';
import { boundingBoxAroundPoint } from '@/domain/routing/walking';

import type { SqliteExecutor } from './sqliteExecutor';

interface StopRow {
  stop_id: string;
  stop_code: string | null;
  stop_name: string;
  stop_lat: number;
  stop_lon: number;
  location_type: number;
  parent_station: string | null;
  stop_category: StopCategory;
}

interface ArrivalRow {
  trip_id: string;
  route_id: string;
  route_short_name: string;
  route_long_name: string;
  trip_headsign: string;
  direction_id: number;
  shape_id: string | null;
  stop_id: string;
  stop_sequence: number;
  arrival_seconds: number;
  departure_seconds: number;
}

export interface NearbyDeparturesQueryResult {
  stops: NearbyStopWithWalk[];
  arrivals: Arrival[];
  stopIdAliasMap: Record<string, string>;
}

function placeholders(count: number): string {
  return Array.from({ length: count }, () => '?').join(', ');
}

function mapStopRow(row: StopRow): Stop {
  return {
    stopId: row.stop_id,
    stopCode: row.stop_code,
    stopName: row.stop_name,
    stopLat: row.stop_lat,
    stopLon: row.stop_lon,
    locationType: row.location_type,
    parentStation: row.parent_station,
    stopCategory: row.stop_category,
  };
}

export async function queryStopsWithinRadius(
  db: SqliteExecutor,
  lat: number,
  lon: number,
  radiusMeters: number = DEFAULT_NEARBY_RADIUS_METERS,
  options?: { limit?: number }
): Promise<NearbyStopWithWalk[]> {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(radiusMeters) || radiusMeters <= 0) {
    return [];
  }

  const bbox = boundingBoxAroundPoint(lat, lon, radiusMeters);
  const rows = await db.getAllAsync<StopRow>(
    `SELECT stop_id, stop_code, stop_name, stop_lat, stop_lon, location_type, parent_station, stop_category
     FROM stops
     WHERE stop_lat BETWEEN ? AND ?
       AND stop_lon BETWEEN ? AND ?`,
    [bbox.minLat, bbox.maxLat, bbox.minLon, bbox.maxLon]
  );

  const withinRadius: NearbyStopWithWalk[] = [];
  for (const row of rows) {
    const dist = haversineDistanceMeters(lat, lon, row.stop_lat, row.stop_lon);
    if (dist <= radiusMeters) {
      withinRadius.push(buildNearbyStopWithWalk(mapStopRow(row), lat, lon));
    }
  }

  withinRadius.sort((a, b) => a.straightDistanceMeters - b.straightDistanceMeters);
  return withinRadius.slice(0, options?.limit ?? 40);
}

export async function queryNearbyDepartures(params: {
  db: SqliteExecutor;
  calendars: CalendarEntry[];
  calendarDates: CalendarDateEntry[];
  lat: number;
  lon: number;
  now: Date;
  radiusMeters?: number;
  windowMinutes?: number;
  maxStops?: number;
  limit?: number;
}): Promise<NearbyDeparturesQueryResult> {
  const {
    db,
    calendars,
    calendarDates,
    lat,
    lon,
    now,
    radiusMeters = DEFAULT_NEARBY_RADIUS_METERS,
    windowMinutes = DEFAULT_NEARBY_WINDOW_MINUTES,
    maxStops = 40,
    limit = 350,
  } = params;

  const stops = await queryStopsWithinRadius(db, lat, lon, radiusMeters, { limit: maxStops });
  if (stops.length === 0) {
    return { stops: [], arrivals: [], stopIdAliasMap: {} };
  }

  const nearbyStopIds = stops.map((s) => s.stop.stopId);
  const nearbyStopIdSet = new Set(nearbyStopIds);
  const effectiveStopIdSet = new Set(nearbyStopIds);
  const stopIdAliasMap: Record<string, string> = {};

  const childRows = await db.getAllAsync<{ stop_id: string; parent_station: string | null }>(
    `SELECT stop_id, parent_station
     FROM stops
     WHERE parent_station IN (${placeholders(nearbyStopIds.length)})`,
    nearbyStopIds
  );
  for (const child of childRows) {
    effectiveStopIdSet.add(child.stop_id);
    if (child.parent_station && !nearbyStopIdSet.has(child.stop_id)) {
      stopIdAliasMap[child.stop_id] = child.parent_station;
    }
  }

  const effectiveStopIds = Array.from(effectiveStopIdSet);
  const windowSeconds = windowMinutes * 60;
  const contexts = getRecifeServiceContexts(now);

  const arrivals: Arrival[] = [];
  const seen = new Set<string>();

  for (const ctx of contexts) {
    const activeServices = Array.from(
      resolveActiveServiceIds(ctx.dateStr, ctx.dayOfWeek, calendars, calendarDates)
    );
    if (activeServices.length === 0) {
      continue;
    }

    const minSec = ctx.effectiveSeconds - 30;
    const maxSec = ctx.effectiveSeconds + windowSeconds;
    const rows = await db.getAllAsync<ArrivalRow>(
      `SELECT
         t.trip_id,
         r.route_id,
         r.route_short_name,
         r.route_long_name,
         t.trip_headsign,
         t.direction_id,
         t.shape_id,
         st.stop_id,
         st.stop_sequence,
         st.arrival_seconds,
         st.departure_seconds
       FROM stop_times st
       JOIN trips t ON t.trip_id = st.trip_id
       JOIN routes r ON r.route_id = t.route_id
       WHERE st.stop_id IN (${placeholders(effectiveStopIds.length)})
         AND st.arrival_seconds BETWEEN ? AND ?
         AND t.service_id IN (${placeholders(activeServices.length)})
       ORDER BY st.arrival_seconds ASC
       LIMIT ?`,
      [...effectiveStopIds, minSec, maxSec, ...activeServices, limit]
    );

    for (const row of rows) {
      const key = `${ctx.dateStr}:${row.trip_id}:${row.stop_id}:${row.stop_sequence}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);

      arrivals.push({
        tripId: row.trip_id,
        routeId: row.route_id,
        routeShortName: row.route_short_name,
        routeLongName: row.route_long_name,
        tripHeadsign: row.trip_headsign,
        directionId: row.direction_id,
        shapeId: row.shape_id,
        stopId: row.stop_id,
        stopSequence: row.stop_sequence,
        arrivalSeconds: row.arrival_seconds,
        departureSeconds: row.departure_seconds,
        scheduledTime: formatSecondsToHHMM(row.arrival_seconds),
        etaSeconds: Math.max(0, row.arrival_seconds - ctx.effectiveSeconds),
        serviceDateStr: ctx.dateStr,
        isPostMidnightService: ctx.isPostMidnightCarryover,
      });
    }
  }

  arrivals.sort((a, b) => a.etaSeconds - b.etaSeconds);
  return {
    stops,
    arrivals,
    stopIdAliasMap,
  };
}
