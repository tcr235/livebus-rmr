import { resolveActiveServiceIds } from '@/domain/gtfs/calendar';
import { type DayType, resolveDayTypeDate } from '@/domain/gtfs/dayType';
import { formatDirectionMetadata } from '@/domain/gtfs/directionLabel';
import { formatSecondsToHHMM, getRecifeServiceContexts } from '@/domain/gtfs/time';
import { rankPassThroughLines } from '@/domain/lineDetails/passThrough';
import {
  HEADWAY_DAY_TYPES,
  type HeadwayDayType,
  type LineDetailsData,
  type PassThroughDestination,
  type PassThroughLine,
} from '@/domain/lineDetails/types';
import type {
  Arrival,
  BoundingBox,
  CalendarDateEntry,
  CalendarEntry,
  Route,
  ScheduleEntry,
  SearchResult,
  ShapePoint,
  Stop,
  StopCategory,
  StopTime,
  Trip,
} from '@/domain/models/transit';

import type { AlightTripSequence } from '@/domain/alightAlert/types';
import type { NearbyStopWithWalk } from '@/domain/nearby/nearbyDepartures';
import { DEFAULT_NEARBY_RADIUS_METERS } from '@/domain/nearby/nearbyDepartures';

import {
  type NearbyDeparturesQueryResult,
  queryNearbyDepartures,
  queryStopsWithinRadius,
} from './nearbyDeparturesQuery';
import type { SqliteExecutor } from './sqliteExecutor';
import {
  queryLineDetails,
  queryPassThroughDestinations,
  queryPassThroughTrips,
} from './lineDetailsQuery';
import {
  queryTripStopSequence,
  type TripStopSequenceParams,
} from './tripStopSequenceQuery';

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

interface RouteRow {
  route_id: string;
  route_short_name: string;
  route_long_name: string;
  route_type: number;
  route_color: string | null;
  route_text_color: string | null;
}

interface CalendarRow {
  service_id: string;
  monday: number;
  tuesday: number;
  wednesday: number;
  thursday: number;
  friday: number;
  saturday: number;
  sunday: number;
  start_date: string;
  end_date: string;
}

interface CalendarDateRow {
  service_id: string;
  date: string;
  exception_type: number;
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

interface ShapeRow {
  shape_id: string;
  shape_pt_lat: number;
  shape_pt_lon: number;
  shape_pt_sequence: number;
  shape_dist_traveled: number | null;
}

interface StopTimeRow {
  trip_id: string;
  stop_id: string;
  arrival_seconds: number;
  departure_seconds: number;
  stop_sequence: number;
  shape_dist_traveled: number | null;
}

interface CandidateTripRow {
  trip_id: string;
  route_id: string;
  service_id: string;
  trip_headsign: string;
  direction_id: number;
  shape_id: string | null;
  target_arrival_seconds: number;
  target_stop_sequence: number;
}

export interface ActiveTripWithStops {
  trip: Trip;
  effectiveNowSeconds: number;
  targetStopTime: StopTime;
  stopTimes: StopTime[];
  stopCoords: Map<string, { lat: number; lon: number }>;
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

function mapRouteRow(row: RouteRow): Route {
  return {
    routeId: row.route_id,
    routeShortName: row.route_short_name,
    routeLongName: row.route_long_name,
    routeType: row.route_type,
    routeColor: row.route_color,
    routeTextColor: row.route_text_color,
  };
}

function placeholders(count: number): string {
  return Array.from({ length: count }, () => '?').join(', ');
}

export class TransitRepository {
  private calendarCache: {
    calendars: CalendarEntry[];
    calendarDates: CalendarDateEntry[];
  } | null = null;

  constructor(private readonly db: SqliteExecutor) {}

  get executor(): SqliteExecutor {
    return this.db;
  }

  async resolveEffectiveStopIds(stopId: string): Promise<string[]> {
    const children = await this.db.getAllAsync<{ stop_id: string }>(
      'SELECT stop_id FROM stops WHERE parent_station = ?',
      [stopId]
    );
    const ids = new Set<string>([stopId]);
    for (const c of children) {
      ids.add(c.stop_id);
    }
    return Array.from(ids);
  }

  async getAllStops(): Promise<Stop[]> {
    const rows = await this.db.getAllAsync<StopRow>(
      `SELECT stop_id, stop_code, stop_name, stop_lat, stop_lon, location_type, parent_station, stop_category
       FROM stops
       ORDER BY CASE stop_category WHEN 'ti' THEN 0 WHEN 'brt' THEN 1 ELSE 2 END, stop_name ASC`
    );
    return rows.map(mapStopRow);
  }

  async getStopsInBoundingBox(
    bbox: BoundingBox,
    options?: { categories?: readonly StopCategory[] }
  ): Promise<Stop[]> {
    const categories = options?.categories;
    if (categories && categories.length === 0) {
      return [];
    }

    const params: unknown[] = [bbox.minLat, bbox.maxLat, bbox.minLon, bbox.maxLon];
    let categoryClause = '';
    if (categories && categories.length > 0 && categories.length < 3) {
      categoryClause = `AND stop_category IN (${placeholders(categories.length)})`;
      params.push(...categories);
    }

    const rows = await this.db.getAllAsync<StopRow>(
      `SELECT stop_id, stop_code, stop_name, stop_lat, stop_lon, location_type, parent_station, stop_category
       FROM stops
       WHERE stop_lat BETWEEN ? AND ?
         AND stop_lon BETWEEN ? AND ?
         ${categoryClause}
       ORDER BY CASE stop_category WHEN 'ti' THEN 0 WHEN 'brt' THEN 1 ELSE 2 END, stop_name ASC`,
      params
    );
    return rows.map(mapStopRow);
  }

  async getStopsByIds(stopIds: readonly string[]): Promise<Stop[]> {
    if (stopIds.length === 0) {
      return [];
    }
    const unique = Array.from(new Set(stopIds));
    const rows = await this.db.getAllAsync<StopRow>(
      `SELECT stop_id, stop_code, stop_name, stop_lat, stop_lon, location_type, parent_station, stop_category
       FROM stops
       WHERE stop_id IN (${placeholders(unique.length)})
       ORDER BY CASE stop_category WHEN 'ti' THEN 0 WHEN 'brt' THEN 1 ELSE 2 END, stop_name ASC`,
      unique
    );
    return rows.map(mapStopRow);
  }

  async getStopById(stopId: string): Promise<Stop | null> {
    const row = await this.db.getFirstAsync<StopRow>(
      `SELECT stop_id, stop_code, stop_name, stop_lat, stop_lon, location_type, parent_station, stop_category
       FROM stops
       WHERE stop_id = ?`,
      [stopId]
    );
    return row ? mapStopRow(row) : null;
  }

  async getStopsWithinRadius(
    lat: number,
    lon: number,
    radiusMeters: number = DEFAULT_NEARBY_RADIUS_METERS,
    options?: { limit?: number }
  ): Promise<NearbyStopWithWalk[]> {
    return queryStopsWithinRadius(this.db, lat, lon, radiusMeters, options);
  }

  async getNearbyDepartures(
    lat: number,
    lon: number,
    now: Date,
    options?: {
      radiusMeters?: number;
      windowMinutes?: number;
      maxStops?: number;
      limit?: number;
    }
  ): Promise<NearbyDeparturesQueryResult> {
    const { calendars, calendarDates } = await this.loadCalendarData();
    return queryNearbyDepartures({
      db: this.db,
      calendars,
      calendarDates,
      lat,
      lon,
      now,
      radiusMeters: options?.radiusMeters,
      windowMinutes: options?.windowMinutes,
      maxStops: options?.maxStops,
      limit: options?.limit,
    });
  }

  async searchStopsAndRoutes(query: string, limit = 16): Promise<SearchResult[]> {
    const trimmed = query.trim();
    if (!trimmed) {
      const topStops = await this.db.getAllAsync<StopRow>(
        `SELECT stop_id, stop_code, stop_name, stop_lat, stop_lon, location_type, parent_station, stop_category
         FROM stops
         WHERE stop_category IN ('ti', 'brt')
         ORDER BY CASE stop_category WHEN 'ti' THEN 0 ELSE 1 END, stop_name ASC
         LIMIT ?`,
        [limit]
      );
      return topStops.map((row) => ({ kind: 'stop', stop: mapStopRow(row) }));
    }

    const pattern = `%${trimmed}%`;
    const exactUpper = trimmed.toUpperCase();

    const [stopRows, routeRows] = await Promise.all([
      this.db.getAllAsync<StopRow>(
        `SELECT stop_id, stop_code, stop_name, stop_lat, stop_lon, location_type, parent_station, stop_category
         FROM stops
         WHERE stop_name LIKE ? OR COALESCE(stop_code, '') LIKE ?
         ORDER BY
           CASE WHEN UPPER(stop_name) LIKE ? THEN 0 ELSE 1 END,
           CASE stop_category WHEN 'ti' THEN 0 WHEN 'brt' THEN 1 ELSE 2 END,
           stop_name ASC
         LIMIT ?`,
        [pattern, pattern, `${exactUpper}%`, limit]
      ),
      this.db.getAllAsync<RouteRow>(
        `SELECT route_id, route_short_name, route_long_name, route_type, route_color, route_text_color
         FROM routes
         WHERE route_short_name LIKE ? OR route_long_name LIKE ?
         ORDER BY
           CASE WHEN UPPER(route_short_name) = ? THEN 0 ELSE 1 END,
           route_short_name ASC
         LIMIT ?`,
        [pattern, pattern, exactUpper, Math.ceil(limit / 2)]
      ),
    ]);

    const routeResults: SearchResult[] = [];
    for (const r of routeRows) {
      const dirGroups = await this.db.getAllAsync<{
        direction_id: number;
        trip_headsign: string;
        shape_id: string | null;
        sample_trip_id: string;
        cnt: number;
      }>(
        `SELECT direction_id, trip_headsign, shape_id, MIN(trip_id) AS sample_trip_id, COUNT(*) AS cnt
         FROM trips
         WHERE route_id = ?
         GROUP BY direction_id, shape_id, trip_headsign
         ORDER BY direction_id ASC, cnt DESC`,
        [r.route_id]
      );

      // Mantém 1 variante principal por direction_id (0 = Ida, 1 = Volta)
      const byDirection = new Map<
        number,
        {
          directionId: number;
          tripHeadsign: string;
          shapeId: string | null;
          sampleTripId: string;
        }
      >();
      for (const g of dirGroups) {
        if (!byDirection.has(g.direction_id)) {
          byDirection.set(g.direction_id, {
            directionId: g.direction_id,
            tripHeadsign: g.trip_headsign,
            shapeId: g.shape_id,
            sampleTripId: g.sample_trip_id,
          });
        }
      }

      const directions = Array.from(byDirection.values()).sort(
        (a, b) => a.directionId - b.directionId
      );

      for (const dir of directions) {
        const [firstStop, lastStop] = await Promise.all([
          this.db.getFirstAsync<StopRow>(
            `SELECT s.stop_id, s.stop_code, s.stop_name, s.stop_lat, s.stop_lon, s.location_type, s.parent_station, s.stop_category
             FROM stop_times st
             JOIN stops s ON s.stop_id = st.stop_id
             WHERE st.trip_id = ?
             ORDER BY st.stop_sequence ASC
             LIMIT 1`,
            [dir.sampleTripId]
          ),
          this.db.getFirstAsync<StopRow>(
            `SELECT s.stop_id, s.stop_code, s.stop_name, s.stop_lat, s.stop_lon, s.location_type, s.parent_station, s.stop_category
             FROM stop_times st
             JOIN stops s ON s.stop_id = st.stop_id
             WHERE st.trip_id = ?
             ORDER BY st.stop_sequence DESC
             LIMIT 1`,
            [dir.sampleTripId]
          ),
        ]);

        if (!firstStop) continue;
        const otherDir = directions.find((d) => d.directionId !== dir.directionId);
        const meta = formatDirectionMetadata({
          directionId: dir.directionId,
          tripHeadsign: dir.tripHeadsign,
          originStopName: firstStop.stop_name,
          destinationStopName: lastStop?.stop_name ?? firstStop.stop_name,
          otherDirectionHeadsign: otherDir?.tripHeadsign ?? null,
        });

        routeResults.push({
          kind: 'route',
          route: mapRouteRow(r),
          directionId: dir.directionId,
          directionTag: meta.directionTag,
          tripHeadsign: meta.effectiveHeadsign,
          originStopName: meta.originName,
          destinationStopName: meta.destinationName,
          directionLabel: meta.directionLabel,
          shapeId: dir.shapeId,
          primaryStop: mapStopRow(firstStop),
        });
      }
    }

    const exactRouteMatches = routeResults.filter(
      (res) => res.kind === 'route' && res.route.routeShortName.toUpperCase() === exactUpper
    );
    const otherRouteMatches = routeResults.filter(
      (res) => res.kind === 'route' && res.route.routeShortName.toUpperCase() !== exactUpper
    );
    const stopResults: SearchResult[] = stopRows.map((row) => ({
      kind: 'stop',
      stop: mapStopRow(row),
    }));

    return [...exactRouteMatches, ...stopResults, ...otherRouteMatches].slice(0, limit);
  }

  async getRouteDirectionGeometry(
    routeId: string,
    directionId: number,
    preferredShapeId?: string | null
  ): Promise<{ shapeId: string | null; shape: ShapePoint[]; stops: Stop[] }> {
    const tripRow = await this.db.getFirstAsync<{
      trip_id: string;
      shape_id: string | null;
    }>(
      `SELECT trip_id, shape_id
       FROM trips
       WHERE route_id = ?
         AND direction_id = ?
         ${preferredShapeId ? 'AND shape_id = ?' : ''}
       LIMIT 1`,
      preferredShapeId ? [routeId, directionId, preferredShapeId] : [routeId, directionId]
    );

    const fallbackTrip =
      tripRow ??
      (await this.db.getFirstAsync<{ trip_id: string; shape_id: string | null }>(
        'SELECT trip_id, shape_id FROM trips WHERE route_id = ? AND direction_id = ? LIMIT 1',
        [routeId, directionId]
      ));

    if (!fallbackTrip) {
      return { shapeId: null, shape: [], stops: [] };
    }

    const [shape, stopRows] = await Promise.all([
      fallbackTrip.shape_id ? this.getShapePoints(fallbackTrip.shape_id) : Promise.resolve([]),
      this.db.getAllAsync<StopRow>(
        `SELECT s.stop_id, s.stop_code, s.stop_name, s.stop_lat, s.stop_lon, s.location_type, s.parent_station, s.stop_category
         FROM stop_times st
         JOIN stops s ON s.stop_id = st.stop_id
         WHERE st.trip_id = ?
         ORDER BY st.stop_sequence ASC`,
        [fallbackTrip.trip_id]
      ),
    ]);

    return {
      shapeId: fallbackTrip.shape_id,
      shape,
      stops: stopRows.map(mapStopRow),
    };
  }

  async getRoutesForStop(stopId: string): Promise<Route[]> {
    const effectiveStopIds = await this.resolveEffectiveStopIds(stopId);
    const rows = await this.db.getAllAsync<RouteRow>(
      `SELECT DISTINCT r.route_id, r.route_short_name, r.route_long_name, r.route_type, r.route_color, r.route_text_color
       FROM stop_times st
       JOIN trips t ON t.trip_id = st.trip_id
       JOIN routes r ON r.route_id = t.route_id
       WHERE st.stop_id IN (${placeholders(effectiveStopIds.length)})
       ORDER BY CAST(r.route_short_name AS INTEGER) ASC, r.route_short_name ASC`,
      effectiveStopIds
    );
    return rows.map(mapRouteRow);
  }

  private async loadCalendarData(): Promise<{
    calendars: CalendarEntry[];
    calendarDates: CalendarDateEntry[];
  }> {
    if (this.calendarCache) {
      return this.calendarCache;
    }

    const [calRows, calDateRows] = await Promise.all([
      this.db.getAllAsync<CalendarRow>(
        'SELECT service_id, monday, tuesday, wednesday, thursday, friday, saturday, sunday, start_date, end_date FROM calendar'
      ),
      this.db.getAllAsync<CalendarDateRow>(
        'SELECT service_id, date, exception_type FROM calendar_dates'
      ),
    ]);

    this.calendarCache = {
      calendars: calRows.map((c) => ({
        serviceId: c.service_id,
        monday: c.monday,
        tuesday: c.tuesday,
        wednesday: c.wednesday,
        thursday: c.thursday,
        friday: c.friday,
        saturday: c.saturday,
        sunday: c.sunday,
        startDate: c.start_date,
        endDate: c.end_date,
      })),
      calendarDates: calDateRows.map((cd) => ({
        serviceId: cd.service_id,
        date: cd.date,
        exceptionType: cd.exception_type,
      })),
    };
    return this.calendarCache;
  }

  async getUpcomingArrivalsForStop(
    stopId: string,
    now: Date,
    options?: {
      routeIds?: readonly string[];
      directionId?: number;
      windowMinutes?: number;
      limit?: number;
    }
  ): Promise<Arrival[]> {
    const windowSeconds = (options?.windowMinutes ?? 90) * 60;
    const limit = options?.limit ?? 30;
    const routeIds = options?.routeIds?.filter(Boolean) ?? [];
    const directionId = options?.directionId;

    const effectiveStopIds = await this.resolveEffectiveStopIds(stopId);
    const contexts = getRecifeServiceContexts(now);
    const { calendars, calendarDates } = await this.loadCalendarData();

    const results: Arrival[] = [];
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
      const params: unknown[] = [...effectiveStopIds, minSec, maxSec, ...activeServices];

      let routeClause = '';
      if (routeIds.length > 0) {
        routeClause = `AND r.route_id IN (${placeholders(routeIds.length)})`;
        params.push(...routeIds);
      }

      let dirClause = '';
      if (typeof directionId === 'number') {
        dirClause = 'AND t.direction_id = ?';
        params.push(directionId);
      }

      const sql = `
        SELECT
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
          ${routeClause}
          ${dirClause}
        ORDER BY st.arrival_seconds ASC
        LIMIT ?
      `;
      params.push(limit);

      const rows = await this.db.getAllAsync<ArrivalRow>(sql, params);
      for (const row of rows) {
        const key = `${ctx.dateStr}:${row.trip_id}:${row.stop_sequence}`;
        if (seen.has(key)) continue;
        seen.add(key);

        results.push({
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

    results.sort((a, b) => a.etaSeconds - b.etaSeconds);
    return results.slice(0, limit);
  }

  async getFullDayScheduleForStopLine(
    stopId: string,
    routeId: string,
    now: Date,
    directionId?: number,
    dayType: DayType = 'today'
  ): Promise<ScheduleEntry[]> {
    const effectiveStopIds = await this.resolveEffectiveStopIds(stopId);
    const primaryCtx = getRecifeServiceContexts(now)[0]!;
    const serviceDate = resolveDayTypeDate(dayType, now);
    const { calendars, calendarDates } = await this.loadCalendarData();
    const activeServices = Array.from(
      resolveActiveServiceIds(serviceDate.dateStr, serviceDate.dayOfWeek, calendars, calendarDates)
    );

    if (activeServices.length === 0) {
      return [];
    }

    const params: unknown[] = [...effectiveStopIds, routeId, ...activeServices];
    let dirClause = '';
    if (typeof directionId === 'number') {
      dirClause = 'AND t.direction_id = ?';
      params.push(directionId);
    }

    const rows = await this.db.getAllAsync<ArrivalRow>(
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
         AND r.route_id = ?
         AND t.service_id IN (${placeholders(activeServices.length)})
         ${dirClause}
       ORDER BY st.arrival_seconds ASC`,
      params
    );

    return rows.map((row) => ({
      tripId: row.trip_id,
      routeId: row.route_id,
      routeShortName: row.route_short_name,
      tripHeadsign: row.trip_headsign,
      shapeId: row.shape_id,
      directionId: row.direction_id,
      arrivalSeconds: row.arrival_seconds,
      scheduledTime: formatSecondsToHHMM(row.arrival_seconds),
      isPast: dayType === 'today' && row.arrival_seconds < primaryCtx.effectiveSeconds,
    }));
  }

  async getLineDetails(
    routeId: string,
    now: Date,
    directionId?: number
  ): Promise<LineDetailsData | null> {
    const { calendars, calendarDates } = await this.loadCalendarData();
    const activeServicesByDayType = {} as Record<HeadwayDayType, string[]>;
    for (const dayType of HEADWAY_DAY_TYPES) {
      const date = resolveDayTypeDate(dayType, now);
      activeServicesByDayType[dayType] = Array.from(
        resolveActiveServiceIds(date.dateStr, date.dayOfWeek, calendars, calendarDates)
      );
    }
    return queryLineDetails(this.db, { routeId, directionId, activeServicesByDayType });
  }

  /** Linhas que, saindo de `originStopId`, passam depois por `destinationStopId`. */
  async getLinesPassingThrough(
    originStopId: string,
    destinationStopId: string,
    now: Date
  ): Promise<PassThroughLine[]> {
    const [originIds, destinationIds, { calendars, calendarDates }] = await Promise.all([
      this.resolveEffectiveStopIds(originStopId),
      this.resolveEffectiveStopIds(destinationStopId),
      this.loadCalendarData(),
    ]);
    const rows = [];
    for (const ctx of getRecifeServiceContexts(now)) {
      const activeServices = Array.from(
        resolveActiveServiceIds(ctx.dateStr, ctx.dayOfWeek, calendars, calendarDates)
      );
      rows.push(
        ...(await queryPassThroughTrips(this.db, {
          originStopIds: originIds,
          destinationStopIds: destinationIds,
          activeServices,
          nowSeconds: ctx.effectiveSeconds,
        }))
      );
    }
    return rankPassThroughLines(rows);
  }

  async getPassThroughDestinations(originStopId: string): Promise<PassThroughDestination[]> {
    return queryPassThroughDestinations(this.db, await this.resolveEffectiveStopIds(originStopId));
  }

  async getShapePoints(shapeId: string): Promise<ShapePoint[]> {
    const rows = await this.db.getAllAsync<ShapeRow>(
      `SELECT shape_id, shape_pt_lat, shape_pt_lon, shape_pt_sequence, shape_dist_traveled
       FROM shapes
       WHERE shape_id = ?
       ORDER BY shape_pt_sequence ASC`,
      [shapeId]
    );
    return rows.map((r) => ({
      shapeId: r.shape_id,
      lat: r.shape_pt_lat,
      lon: r.shape_pt_lon,
      sequence: Number(r.shape_pt_sequence),
      distTraveled: r.shape_dist_traveled,
    }));
  }

  async getTripStopSequence(
    params: TripStopSequenceParams
  ): Promise<AlightTripSequence | null> {
    return queryTripStopSequence(
      this.db,
      (stopId) => this.resolveEffectiveStopIds(stopId),
      (shapeId) => this.getShapePoints(shapeId),
      params
    );
  }

  async getActiveTripsForRouteAndStop(
    routeId: string,
    stopId: string,
    now: Date,
    maxDelaySeconds: number,
    directionId?: number
  ): Promise<ActiveTripWithStops[]> {
    const effectiveStopIds = await this.resolveEffectiveStopIds(stopId);
    const effectiveStopIdSet = new Set(effectiveStopIds);
    const contexts = getRecifeServiceContexts(now);
    const { calendars, calendarDates } = await this.loadCalendarData();
    const collected: ActiveTripWithStops[] = [];

    for (const ctx of contexts) {
      const activeServices = Array.from(
        resolveActiveServiceIds(ctx.dateStr, ctx.dayOfWeek, calendars, calendarDates)
      );
      if (activeServices.length === 0) {
        continue;
      }

      const minArrival = ctx.effectiveSeconds - maxDelaySeconds - 60;
      const maxArrival = ctx.effectiveSeconds + 5400;
      const params: unknown[] = [
        routeId,
        ...effectiveStopIds,
        minArrival,
        maxArrival,
        ...activeServices,
      ];
      let dirClause = '';
      if (typeof directionId === 'number') {
        dirClause = 'AND t.direction_id = ?';
        params.push(directionId);
      }

      const candidates = await this.db.getAllAsync<CandidateTripRow>(
        `SELECT
           t.trip_id,
           t.route_id,
           t.service_id,
           t.trip_headsign,
           t.direction_id,
           t.shape_id,
           st.arrival_seconds AS target_arrival_seconds,
           st.stop_sequence AS target_stop_sequence
         FROM trips t
         JOIN stop_times st ON st.trip_id = t.trip_id
         WHERE t.route_id = ?
           AND st.stop_id IN (${placeholders(effectiveStopIds.length)})
           AND st.arrival_seconds BETWEEN ? AND ?
           AND t.service_id IN (${placeholders(activeServices.length)})
           ${dirClause}
         ORDER BY st.arrival_seconds ASC
         LIMIT 6`,
        params
      );

      if (candidates.length === 0) {
        continue;
      }

      const tripIds = candidates.map((c) => c.trip_id);
      const stopTimeRows = await this.db.getAllAsync<StopTimeRow>(
        `SELECT trip_id, stop_id, arrival_seconds, departure_seconds, stop_sequence, shape_dist_traveled
         FROM stop_times
         WHERE trip_id IN (${placeholders(tripIds.length)})
         ORDER BY trip_id ASC, stop_sequence ASC`,
        tripIds
      );

      const stopIds = Array.from(new Set(stopTimeRows.map((r) => r.stop_id)));
      const stopCoordRows = await this.db.getAllAsync<{
        stop_id: string;
        stop_lat: number;
        stop_lon: number;
      }>(
        `SELECT stop_id, stop_lat, stop_lon FROM stops WHERE stop_id IN (${placeholders(stopIds.length)})`,
        stopIds
      );
      const stopCoords = new Map<string, { lat: number; lon: number }>();
      for (const sc of stopCoordRows) {
        stopCoords.set(sc.stop_id, { lat: sc.stop_lat, lon: sc.stop_lon });
      }

      const groupedStopTimes = new Map<string, StopTime[]>();
      for (const row of stopTimeRows) {
        const list = groupedStopTimes.get(row.trip_id) ?? [];
        list.push({
          tripId: row.trip_id,
          stopId: row.stop_id,
          arrivalSeconds: row.arrival_seconds,
          departureSeconds: row.departure_seconds,
          stopSequence: row.stop_sequence,
          shapeDistTraveled: row.shape_dist_traveled,
        });
        groupedStopTimes.set(row.trip_id, list);
      }

      for (const c of candidates) {
        const stList = groupedStopTimes.get(c.trip_id) ?? [];
        if (stList.length === 0) continue;
        const firstDep = stList[0]!.departureSeconds;
        const tEff = ctx.effectiveSeconds - maxDelaySeconds;
        // Só inclui viagens já em curso ou prestes a sair do terminal (até 25 min antes da partida)
        if (firstDep > tEff + 1500) {
          continue;
        }
        const targetStopTime = stList.find(
          (s) => effectiveStopIdSet.has(s.stopId) && s.stopSequence === c.target_stop_sequence
        );
        if (!targetStopTime) continue;

        collected.push({
          trip: {
            tripId: c.trip_id,
            routeId: c.route_id,
            serviceId: c.service_id,
            tripHeadsign: c.trip_headsign,
            directionId: c.direction_id,
            shapeId: c.shape_id,
          },
          effectiveNowSeconds: ctx.effectiveSeconds,
          targetStopTime,
          stopTimes: stList,
          stopCoords,
        });
      }
    }

    return collected;
  }
}
