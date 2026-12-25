import type { DirectionTag } from '@/domain/gtfs/directionLabel';
import {
  HEADWAY_DAY_TYPES,
  type HeadwayDayType,
  type LineDetailsData,
  type LineDirectionOption,
  type LineStopEntry,
  type PassThroughDestination,
  type PassThroughTripRow,
} from '@/domain/lineDetails/types';
import type { StopCategory } from '@/domain/models/transit';

import type { SqliteExecutor } from './sqliteExecutor';

function placeholders(count: number): string {
  return Array.from({ length: count }, () => '?').join(', ');
}

export interface LineDetailsQueryParams {
  routeId: string;
  directionId?: number;
  activeServicesByDayType: Record<HeadwayDayType, string[]>;
}

export async function queryLineDetails(
  db: SqliteExecutor,
  params: LineDetailsQueryParams
): Promise<LineDetailsData | null> {
  const { routeId, activeServicesByDayType } = params;

  const directionRows = await db.getAllAsync<{
    direction_id: number;
    trip_headsign: string;
    trip_count: number;
  }>(
    `SELECT direction_id, trip_headsign, COUNT(*) AS trip_count
     FROM trips WHERE route_id = ?
     GROUP BY direction_id, trip_headsign
     ORDER BY direction_id ASC, trip_count DESC`,
    [routeId]
  );
  if (directionRows.length === 0) {
    return null;
  }

  const directions: LineDirectionOption[] = [];
  for (const row of directionRows) {
    if (directions.some((d) => d.directionId === row.direction_id)) continue;
    const directionTag: DirectionTag = row.direction_id === 1 ? 'Volta' : 'Ida';
    directions.push({
      directionId: row.direction_id,
      directionTag,
      headsign: row.trip_headsign,
    });
  }

  const directionId =
    params.directionId !== undefined &&
    directions.some((d) => d.directionId === params.directionId)
      ? params.directionId
      : directions[0]!.directionId;

  // Viagem representativa: preferir serviços de dia útil; senão qualquer viagem do sentido.
  const weekdayServices = activeServicesByDayType.weekday;
  let representative: { trip_id: string } | null = null;
  if (weekdayServices.length > 0) {
    representative = await db.getFirstAsync<{ trip_id: string }>(
      `SELECT t.trip_id
       FROM trips t JOIN stop_times st ON st.trip_id = t.trip_id
       WHERE t.route_id = ? AND t.direction_id = ?
         AND t.service_id IN (${placeholders(weekdayServices.length)})
       GROUP BY t.trip_id
       ORDER BY COUNT(*) DESC, MIN(st.departure_seconds) ASC
       LIMIT 1`,
      [routeId, directionId, ...weekdayServices]
    );
  }
  representative ??= await db.getFirstAsync<{ trip_id: string }>(
    `SELECT t.trip_id
     FROM trips t JOIN stop_times st ON st.trip_id = t.trip_id
     WHERE t.route_id = ? AND t.direction_id = ?
     GROUP BY t.trip_id
     ORDER BY COUNT(*) DESC, MIN(st.departure_seconds) ASC
     LIMIT 1`,
    [routeId, directionId]
  );

  let stops: LineStopEntry[] = [];
  if (representative) {
    const stopRows = await db.getAllAsync<{
      stop_id: string;
      stop_name: string;
      stop_category: StopCategory;
      stop_sequence: number;
      arrival_seconds: number;
    }>(
      `SELECT s.stop_id, s.stop_name, s.stop_category,
              CAST(st.stop_sequence AS INTEGER) AS stop_sequence, st.arrival_seconds
       FROM stop_times st JOIN stops s ON s.stop_id = st.stop_id
       WHERE st.trip_id = ?
       ORDER BY CAST(st.stop_sequence AS INTEGER) ASC`,
      [representative.trip_id]
    );
    stops = stopRows.map((r) => ({
      stopId: r.stop_id,
      stopName: r.stop_name,
      stopCategory: r.stop_category,
      stopSequence: Number(r.stop_sequence),
      arrivalSeconds: r.arrival_seconds,
    }));
  }

  const departuresByDayType = { weekday: [], saturday: [], sunday: [] } as Record<
    HeadwayDayType,
    number[]
  >;
  for (const dayType of HEADWAY_DAY_TYPES) {
    const services = activeServicesByDayType[dayType];
    if (services.length === 0) continue;
    const rows = await db.getAllAsync<{ first_departure: number }>(
      `SELECT MIN(st.departure_seconds) AS first_departure
       FROM trips t JOIN stop_times st ON st.trip_id = t.trip_id
       WHERE t.route_id = ? AND t.direction_id = ?
         AND t.service_id IN (${placeholders(services.length)})
       GROUP BY t.trip_id
       ORDER BY first_departure ASC`,
      [routeId, directionId, ...services]
    );
    departuresByDayType[dayType] = rows.map((r) => r.first_departure);
  }

  return { routeId, directionId, directions, stops, departuresByDayType };
}

export interface PassThroughQueryParams {
  originStopIds: readonly string[];
  destinationStopIds: readonly string[];
  activeServices: readonly string[];
  /** Segundos atuais no dia de serviço consultado (podem ser >= 86400 no carryover). */
  nowSeconds: number;
}

/** Viagens ativas que passam pela origem e, depois, pelo destino. */
export async function queryPassThroughTrips(
  db: SqliteExecutor,
  params: PassThroughQueryParams
): Promise<PassThroughTripRow[]> {
  const { originStopIds, destinationStopIds, activeServices, nowSeconds } = params;
  if (originStopIds.length === 0 || destinationStopIds.length === 0 || activeServices.length === 0) {
    return [];
  }

  const rows = await db.getAllAsync<{
    trip_id: string;
    route_id: string;
    route_short_name: string;
    route_long_name: string;
    direction_id: number;
    trip_headsign: string;
    departure_seconds: number;
    arrival_seconds: number;
  }>(
    `SELECT t.trip_id, r.route_id, r.route_short_name, r.route_long_name,
            t.direction_id, t.trip_headsign,
            so.departure_seconds AS departure_seconds,
            sd.arrival_seconds AS arrival_seconds
     FROM stop_times so
     JOIN stop_times sd ON sd.trip_id = so.trip_id AND sd.stop_sequence > so.stop_sequence
     JOIN trips t ON t.trip_id = so.trip_id
     JOIN routes r ON r.route_id = t.route_id
     WHERE so.stop_id IN (${placeholders(originStopIds.length)})
       AND sd.stop_id IN (${placeholders(destinationStopIds.length)})
       AND t.service_id IN (${placeholders(activeServices.length)})
     ORDER BY so.departure_seconds ASC`,
    [...originStopIds, ...destinationStopIds, ...activeServices]
  );

  return rows.map((row) => ({
    tripId: row.trip_id,
    routeId: row.route_id,
    routeShortName: row.route_short_name,
    routeLongName: row.route_long_name,
    directionId: row.direction_id,
    tripHeadsign: row.trip_headsign,
    departureSeconds: row.departure_seconds,
    waitSeconds: row.departure_seconds - nowSeconds,
    travelSeconds: Math.max(0, row.arrival_seconds - row.departure_seconds),
  }));
}

/** Paradas alcançáveis a partir da origem (TIs e BRTs primeiro, depois por nome). */
export async function queryPassThroughDestinations(
  db: SqliteExecutor,
  originStopIds: readonly string[],
  limit = 400
): Promise<PassThroughDestination[]> {
  if (originStopIds.length === 0) return [];
  const rows = await db.getAllAsync<{
    stop_id: string;
    stop_name: string;
    stop_category: StopCategory;
    route_count: number;
  }>(
    `SELECT s.stop_id, s.stop_name, s.stop_category, COUNT(DISTINCT t.route_id) AS route_count
     FROM stop_times so
     JOIN stop_times sd ON sd.trip_id = so.trip_id AND sd.stop_sequence > so.stop_sequence
     JOIN trips t ON t.trip_id = so.trip_id
     JOIN stops s ON s.stop_id = sd.stop_id
     WHERE so.stop_id IN (${placeholders(originStopIds.length)})
       AND sd.stop_id NOT IN (${placeholders(originStopIds.length)})
     GROUP BY s.stop_id, s.stop_name, s.stop_category
     ORDER BY CASE s.stop_category WHEN 'ti' THEN 0 WHEN 'brt' THEN 1 ELSE 2 END ASC,
              s.stop_name ASC
     LIMIT ?`,
    [...originStopIds, ...originStopIds, limit]
  );
  return rows.map((r) => ({
    stopId: r.stop_id,
    stopName: r.stop_name,
    stopCategory: r.stop_category,
    routeCount: Number(r.route_count),
  }));
}
