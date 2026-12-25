import type { SqliteExecutor } from '@/data/db/sqliteExecutor';
import type { TransitRepository } from '@/data/db/transitRepository';
import { resolveActiveServiceIds } from '@/domain/gtfs/calendar';
import type {
  BoundingBox,
  CalendarDateEntry,
  CalendarEntry,
  DayOfWeekKey,
  ShapePoint,
  Stop,
  StopCategory,
  StopTime,
} from '@/domain/models/transit';
import type {
  RoutePattern,
  RoutingDataSource,
  RoutingDepartureCandidate,
  RoutingPatternNetwork,
  RoutingTripDetails,
} from '@/domain/routing/types';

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

function placeholders(count: number): string {
  return Array.from({ length: count }, () => '?').join(', ');
}

export class SqliteRoutingDataSource implements RoutingDataSource {
  private calendarCache: {
    calendars: CalendarEntry[];
    calendarDates: CalendarDateEntry[];
  } | null = null;
  private patternNetworkCache: RoutingPatternNetwork | null = null;
  private childrenByParentCache: Map<string, string[]> | null = null;
  private shapePointsCache = new Map<string, ShapePoint[]>();
  private routeServiceIdsPromise: Promise<Map<string, string[]>> | null = null;
  private serviceIdSetCache = new WeakMap<readonly string[], Set<string>>();

  constructor(
    private readonly db: SqliteExecutor,
    private readonly repo: TransitRepository
  ) {}

  private async resolveEffectiveStopIdsFast(stopId: string): Promise<string[]> {
    if (this.childrenByParentCache) {
      const children = this.childrenByParentCache.get(stopId);
      return children && children.length > 0 ? [stopId, ...children] : [stopId];
    }
    return this.repo.resolveEffectiveStopIds(stopId);
  }

  private getRouteServiceIds(): Promise<Map<string, string[]>> {
    if (!this.routeServiceIdsPromise) {
      this.routeServiceIdsPromise = (async () => {
        const rows = await this.db.getAllAsync<{ route_id: string; service_id: string }>(
          'SELECT DISTINCT route_id, service_id FROM trips'
        );
        const byRoute = new Map<string, string[]>();
        for (const row of rows) {
          const list = byRoute.get(row.route_id);
          if (list) {
            list.push(row.service_id);
          } else {
            byRoute.set(row.route_id, [row.service_id]);
          }
        }
        return byRoute;
      })();
    }
    return this.routeServiceIdsPromise;
  }

  async getStopsInBoundingBox(bbox: BoundingBox): Promise<Stop[]> {
    return this.repo.getStopsInBoundingBox(bbox);
  }

  async getSiblingStationStops(stopIds: readonly string[]): Promise<Stop[]> {
    if (stopIds.length === 0) return [];
    const unique = Array.from(new Set(stopIds));
    const currentStops = await this.repo.getStopsByIds(unique);

    const parentKeys = new Set<string>();
    for (const s of currentStops) {
      if (s.parentStation) parentKeys.add(s.parentStation);
      if (s.locationType === 1 || s.stopCategory === 'ti' || s.stopCategory === 'brt') {
        parentKeys.add(s.stopId);
      }
    }

    if (parentKeys.size === 0) return [];
    const keys = Array.from(parentKeys);
    const rows = await this.db.getAllAsync<StopRow>(
      `SELECT stop_id, stop_code, stop_name, stop_lat, stop_lon, location_type, parent_station, stop_category
       FROM stops
       WHERE parent_station IN (${placeholders(keys.length)})
          OR stop_id IN (${placeholders(keys.length)})`,
      [...keys, ...keys]
    );
    return rows.map(mapStopRow);
  }

  async getActiveServiceIdsForDate(
    dateStr: string,
    dayOfWeek: DayOfWeekKey
  ): Promise<string[]> {
    if (!this.calendarCache) {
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
    }

    return Array.from(
      resolveActiveServiceIds(
        dateStr,
        dayOfWeek,
        this.calendarCache.calendars,
        this.calendarCache.calendarDates
      )
    );
  }

  async getRoutePatternNetwork(): Promise<RoutingPatternNetwork> {
    if (this.patternNetworkCache) {
      return this.patternNetworkCache;
    }

    const [allStops, repTrips] = await Promise.all([
      this.repo.getAllStops(),
      this.db.getAllAsync<{
        route_id: string;
        route_short_name: string;
        route_long_name: string;
        direction_id: number;
        trip_id: string;
        shape_id: string | null;
        trip_headsign: string;
      }>(
        `SELECT g.route_id, r.route_short_name, r.route_long_name, g.direction_id, g.trip_id, g.shape_id, g.trip_headsign
         FROM (
           SELECT route_id, direction_id, MIN(trip_id) AS trip_id, shape_id, trip_headsign,
                  ROW_NUMBER() OVER (PARTITION BY route_id, direction_id ORDER BY COUNT(*) DESC) AS rn
           FROM trips
           GROUP BY route_id, direction_id, shape_id
         ) g
         JOIN routes r ON r.route_id = g.route_id
         WHERE g.rn = 1`
      ),
      this.getRouteServiceIds(),
    ]);

    const stopsById = new Map<string, Stop>();
    const childrenByParent = new Map<string, string[]>();
    for (const s of allStops) {
      stopsById.set(s.stopId, s);
      if (s.parentStation && s.parentStation !== s.stopId) {
        const list = childrenByParent.get(s.parentStation) ?? [];
        list.push(s.stopId);
        childrenByParent.set(s.parentStation, list);
      }
    }
    this.childrenByParentCache = childrenByParent;

    const repByTrip = new Map<string, (typeof repTrips)[number]>();
    for (const row of repTrips) {
      repByTrip.set(row.trip_id, row);
    }

    const stopIdsByTrip = new Map<
      string,
      { stopId: string; seq: number; arr: number }[]
    >();

    // SQLite tem limite de ~999 parâmetros em alguns ambientes; fazemos chunks de 400 trip_ids
    const repTripIds = repTrips.map((r) => r.trip_id);
    for (let i = 0; i < repTripIds.length; i += 400) {
      const chunk = repTripIds.slice(i, i + 400);
      const stRows = await this.db.getAllAsync<{
        trip_id: string;
        stop_id: string;
        stop_sequence: number;
        arrival_seconds: number;
      }>(
        `SELECT trip_id, stop_id, stop_sequence, arrival_seconds
         FROM stop_times
         WHERE trip_id IN (${placeholders(chunk.length)})
         ORDER BY trip_id ASC, stop_sequence ASC`,
        chunk
      );

      for (const st of stRows) {
        const list = stopIdsByTrip.get(st.trip_id) ?? [];
        list.push({ stopId: st.stop_id, seq: Number(st.stop_sequence), arr: st.arrival_seconds });
        stopIdsByTrip.set(st.trip_id, list);
      }
    }

    const patterns: RoutePattern[] = [];
    for (const [tripId, items] of stopIdsByTrip.entries()) {
      const meta = repByTrip.get(tripId);
      if (!meta || items.length < 2) continue;
      items.sort((a, b) => a.seq - b.seq);
      const baseArr = items[0]!.arr;

      patterns.push({
        routeId: meta.route_id,
        routeShortName: meta.route_short_name,
        routeLongName: meta.route_long_name,
        directionId: meta.direction_id,
        tripHeadsign: meta.trip_headsign,
        shapeId: meta.shape_id,
        stopIds: items.map((x) => x.stopId),
        stopSeqs: items.map((x) => x.seq),
        avgOffsetSeconds: items.map((x) => Math.max(0, x.arr - baseArr)),
      });
    }

    this.patternNetworkCache = { stopsById, patterns };
    return this.patternNetworkCache;
  }

  async getNextDepartureForRouteStop(params: {
    routeId: string;
    directionId: number;
    stopId: string;
    serviceIds: readonly string[];
    minDepartureSeconds: number;
    maxDepartureSeconds: number;
  }): Promise<RoutingDepartureCandidate | null> {
    if (params.serviceIds.length === 0) return null;

    const routeServices = (await this.getRouteServiceIds()).get(params.routeId);
    if (!routeServices || routeServices.length === 0) {
      return null;
    }
    let activeSet = this.serviceIdSetCache.get(params.serviceIds);
    if (!activeSet) {
      activeSet = new Set(params.serviceIds);
      this.serviceIdSetCache.set(params.serviceIds, activeSet);
    }
    const matchingServiceIds = routeServices.filter((sid) => activeSet.has(sid));
    if (matchingServiceIds.length === 0) {
      return null;
    }

    const effectiveStopIds = await this.resolveEffectiveStopIdsFast(params.stopId);
    const row = await this.db.getFirstAsync<{
      trip_id: string;
      route_id: string;
      route_short_name: string;
      route_long_name: string;
      direction_id: number;
      trip_headsign: string;
      shape_id: string | null;
      board_stop_id: string;
      board_stop_sequence: number;
      arrival_seconds: number;
      departure_seconds: number;
    }>(
      `SELECT
         t.trip_id,
         r.route_id,
         r.route_short_name,
         r.route_long_name,
         t.direction_id,
         t.trip_headsign,
         t.shape_id,
         st.stop_id AS board_stop_id,
         st.stop_sequence AS board_stop_sequence,
         st.arrival_seconds,
         st.departure_seconds
       FROM stop_times st
       JOIN trips t ON t.trip_id = st.trip_id
       JOIN routes r ON r.route_id = t.route_id
       WHERE st.stop_id IN (${placeholders(effectiveStopIds.length)})
         AND st.arrival_seconds BETWEEN ? AND ?
         AND t.route_id = ?
         AND t.direction_id = ?
         AND t.service_id IN (${placeholders(matchingServiceIds.length)})
       ORDER BY st.arrival_seconds ASC
       LIMIT 1`,
      [
        ...effectiveStopIds,
        params.minDepartureSeconds,
        params.maxDepartureSeconds,
        params.routeId,
        params.directionId,
        ...matchingServiceIds,
      ]
    );

    if (!row) return null;
    return {
      tripId: row.trip_id,
      routeId: row.route_id,
      routeShortName: row.route_short_name,
      routeLongName: row.route_long_name,
      directionId: row.direction_id,
      tripHeadsign: row.trip_headsign,
      shapeId: row.shape_id,
      boardStopId: row.board_stop_id,
      boardStopSequence: Number(row.board_stop_sequence),
      arrivalSeconds: row.arrival_seconds,
      departureSeconds: row.departure_seconds,
    };
  }

  async getTripStopTimesForPair(params: {
    tripId: string;
    boardStopSequence: number;
    alightStopId: string;
  }): Promise<{
    alightSeconds: number;
    alightStopSequence: number;
    stopTimes: StopTime[];
    stopsById: Map<string, Stop>;
  } | null> {
    const stRows = await this.db.getAllAsync<{
      trip_id: string;
      stop_id: string;
      arrival_seconds: number;
      departure_seconds: number;
      stop_sequence: number;
      shape_dist_traveled: number | null;
    }>(
      `SELECT trip_id, stop_id, arrival_seconds, departure_seconds, stop_sequence, shape_dist_traveled
       FROM stop_times
       WHERE trip_id = ?
         AND stop_sequence >= ?
       ORDER BY stop_sequence ASC`,
      [params.tripId, params.boardStopSequence]
    );

    if (stRows.length < 2) return null;

    const effectiveAlightIds = new Set(
      await this.resolveEffectiveStopIdsFast(params.alightStopId)
    );
    const cachedStops = this.patternNetworkCache?.stopsById;
    const alightStopObj =
      cachedStops?.get(params.alightStopId) ?? (await this.repo.getStopById(params.alightStopId));
    if (alightStopObj?.parentStation) {
      const parentSiblings = await this.resolveEffectiveStopIdsFast(alightStopObj.parentStation);
      parentSiblings.forEach((id) => effectiveAlightIds.add(id));
    }

    const match = stRows.find(
      (r) => Number(r.stop_sequence) > params.boardStopSequence && effectiveAlightIds.has(r.stop_id)
    );
    if (!match) return null;

    const relevantStopIds = Array.from(
      new Set(
        stRows
          .filter((r) => Number(r.stop_sequence) <= Number(match.stop_sequence))
          .map((r) => r.stop_id)
      )
    );
    const stopsById = new Map<string, Stop>();
    const missingIds: string[] = [];
    for (const id of relevantStopIds) {
      const cached = cachedStops?.get(id);
      if (cached) {
        stopsById.set(id, cached);
      } else {
        missingIds.push(id);
      }
    }
    if (missingIds.length > 0) {
      const fetched = await this.repo.getStopsByIds(missingIds);
      for (const s of fetched) stopsById.set(s.stopId, s);
    }

    return {
      alightSeconds: match.arrival_seconds,
      alightStopSequence: Number(match.stop_sequence),
      stopTimes: stRows.map((r) => ({
        tripId: r.trip_id,
        stopId: r.stop_id,
        arrivalSeconds: r.arrival_seconds,
        departureSeconds: r.departure_seconds,
        stopSequence: Number(r.stop_sequence),
        shapeDistTraveled: r.shape_dist_traveled,
      })),
      stopsById,
    };
  }

  async getUpcomingDeparturesFromStops(params: {
    stopIds: readonly string[];
    serviceIds: readonly string[];
    minDepartureSeconds: number;
    maxDepartureSeconds: number;
  }): Promise<RoutingDepartureCandidate[]> {
    if (params.stopIds.length === 0 || params.serviceIds.length === 0) {
      return [];
    }

    const rows = await this.db.getAllAsync<{
      trip_id: string;
      route_id: string;
      route_short_name: string;
      route_long_name: string;
      direction_id: number;
      trip_headsign: string;
      shape_id: string | null;
      board_stop_id: string;
      board_stop_sequence: number;
      arrival_seconds: number;
      departure_seconds: number;
    }>(
      `SELECT
         t.trip_id,
         r.route_id,
         r.route_short_name,
         r.route_long_name,
         t.direction_id,
         t.trip_headsign,
         t.shape_id,
         st.stop_id AS board_stop_id,
         CAST(st.stop_sequence AS INTEGER) AS board_stop_sequence,
         st.arrival_seconds,
         st.departure_seconds
       FROM stop_times st
       JOIN trips t ON t.trip_id = st.trip_id
       JOIN routes r ON r.route_id = t.route_id
       WHERE st.stop_id IN (${placeholders(params.stopIds.length)})
         AND st.arrival_seconds BETWEEN ? AND ?
         AND t.service_id IN (${placeholders(params.serviceIds.length)})
       ORDER BY st.departure_seconds ASC
       LIMIT 2500`,
      [
        ...params.stopIds,
        params.minDepartureSeconds,
        params.maxDepartureSeconds,
        ...params.serviceIds,
      ]
    );

    return rows.map((row) => ({
      tripId: row.trip_id,
      routeId: row.route_id,
      routeShortName: row.route_short_name,
      routeLongName: row.route_long_name,
      directionId: row.direction_id,
      tripHeadsign: row.trip_headsign,
      shapeId: row.shape_id,
      boardStopId: row.board_stop_id,
      boardStopSequence: Number(row.board_stop_sequence),
      arrivalSeconds: row.arrival_seconds,
      departureSeconds: row.departure_seconds,
    }));
  }

  async getTripStopTimesWithStops(
    tripIds: readonly string[]
  ): Promise<Map<string, RoutingTripDetails>> {
    const result = new Map<string, RoutingTripDetails>();
    if (tripIds.length === 0) {
      return result;
    }

    const stRows = await this.db.getAllAsync<{
      trip_id: string;
      stop_id: string;
      arrival_seconds: number;
      departure_seconds: number;
      stop_sequence: number;
      shape_dist_traveled: number | null;
    }>(
      `SELECT trip_id, stop_id, arrival_seconds, departure_seconds, CAST(stop_sequence AS INTEGER) AS stop_sequence, shape_dist_traveled
       FROM stop_times
       WHERE trip_id IN (${placeholders(tripIds.length)})
       ORDER BY trip_id ASC, CAST(stop_sequence AS INTEGER) ASC`,
      tripIds
    );

    const uniqueStopIds = Array.from(new Set(stRows.map((r) => r.stop_id)));
    const stops = await this.repo.getStopsByIds(uniqueStopIds);
    const globalStopMap = new Map<string, Stop>();
    for (const s of stops) {
      globalStopMap.set(s.stopId, s);
    }

    const grouped = new Map<string, StopTime[]>();
    for (const row of stRows) {
      const list = grouped.get(row.trip_id) ?? [];
      list.push({
        tripId: row.trip_id,
        stopId: row.stop_id,
        arrivalSeconds: row.arrival_seconds,
        departureSeconds: row.departure_seconds,
        stopSequence: Number(row.stop_sequence),
        shapeDistTraveled: row.shape_dist_traveled,
      });
      grouped.set(row.trip_id, list);
    }

    for (const [tripId, stopTimes] of grouped.entries()) {
      const stopsById = new Map<string, Stop>();
      for (const st of stopTimes) {
        const s = globalStopMap.get(st.stopId);
        if (s) {
          stopsById.set(st.stopId, s);
        }
      }
      result.set(tripId, {
        tripId,
        stopTimes,
        stopsById,
      });
    }

    return result;
  }

  async getShapePoints(shapeId: string): Promise<ShapePoint[]> {
    const cached = this.shapePointsCache.get(shapeId);
    if (cached) return cached;
    const points = await this.repo.getShapePoints(shapeId);
    this.shapePointsCache.set(shapeId, points);
    return points;
  }
}
