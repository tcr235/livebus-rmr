import type { AlightStopOption, AlightTripSequence } from '@/domain/alightAlert/types';
import { formatSecondsToHHMM } from '@/domain/gtfs/time';
import type { ShapePoint, StopCategory } from '@/domain/models/transit';

import type { SqliteExecutor } from './sqliteExecutor';

export interface TripStopSequenceParams {
  routeId: string;
  directionId?: number;
  tripId?: string | null;
  shapeId?: string | null;
  boardStopId: string;
}

interface TripRow {
  trip_id: string;
  route_id: string;
  route_short_name: string;
  trip_headsign: string;
  direction_id: number;
  shape_id: string | null;
}

interface StopTimeJoinedRow {
  stop_id: string;
  stop_name: string;
  stop_lat: number;
  stop_lon: number;
  stop_category: StopCategory;
  parent_station: string | null;
  stop_sequence: number;
  arrival_seconds: number;
  shape_dist_traveled: number | null;
}

function placeholders(count: number): string {
  return Array.from({ length: count }, () => '?').join(', ');
}

export async function queryTripStopSequence(
  db: SqliteExecutor,
  resolveEffectiveStopIds: (stopId: string) => Promise<string[]>,
  getShapePoints: (shapeId: string) => Promise<ShapePoint[]>,
  params: TripStopSequenceParams
): Promise<AlightTripSequence | null> {
  const { routeId, directionId, tripId, shapeId, boardStopId } = params;
  const effectiveBoardStopIds = await resolveEffectiveStopIds(boardStopId);
  const effectiveSet = new Set(effectiveBoardStopIds);

  let selectedTrip: TripRow | null = null;

  if (tripId) {
    selectedTrip = await db.getFirstAsync<TripRow>(
      `SELECT t.trip_id, t.route_id, r.route_short_name, t.trip_headsign, t.direction_id, t.shape_id
       FROM trips t
       JOIN routes r ON r.route_id = t.route_id
       WHERE t.trip_id = ?
       LIMIT 1`,
      [tripId]
    );
  }

  if (!selectedTrip) {
    const queryParams: unknown[] = [...effectiveBoardStopIds, routeId];
    let dirClause = '';
    if (typeof directionId === 'number') {
      dirClause = 'AND t.direction_id = ?';
      queryParams.push(directionId);
    }
    let shapeClause = '';
    if (shapeId) {
      shapeClause = 'AND t.shape_id = ?';
      queryParams.push(shapeId);
    }

    selectedTrip = await db.getFirstAsync<TripRow>(
      `SELECT t.trip_id, t.route_id, r.route_short_name, t.trip_headsign, t.direction_id, t.shape_id
       FROM trips t
       JOIN routes r ON r.route_id = t.route_id
       JOIN stop_times st ON st.trip_id = t.trip_id
       WHERE st.stop_id IN (${placeholders(effectiveBoardStopIds.length)})
         AND t.route_id = ?
         ${dirClause}
         ${shapeClause}
       LIMIT 1`,
      queryParams
    );
  }

  if (!selectedTrip && shapeId) {
    const fallbackParams: unknown[] = [...effectiveBoardStopIds, routeId];
    let dirClause = '';
    if (typeof directionId === 'number') {
      dirClause = 'AND t.direction_id = ?';
      fallbackParams.push(directionId);
    }

    selectedTrip = await db.getFirstAsync<TripRow>(
      `SELECT t.trip_id, t.route_id, r.route_short_name, t.trip_headsign, t.direction_id, t.shape_id
       FROM trips t
       JOIN routes r ON r.route_id = t.route_id
       JOIN stop_times st ON st.trip_id = t.trip_id
       WHERE st.stop_id IN (${placeholders(effectiveBoardStopIds.length)})
         AND t.route_id = ?
         ${dirClause}
       LIMIT 1`,
      fallbackParams
    );
  }

  if (!selectedTrip) {
    const lastResortParams: unknown[] = [routeId];
    let dirClause = '';
    if (typeof directionId === 'number') {
      dirClause = 'AND t.direction_id = ?';
      lastResortParams.push(directionId);
    }

    selectedTrip = await db.getFirstAsync<TripRow>(
      `SELECT t.trip_id, t.route_id, r.route_short_name, t.trip_headsign, t.direction_id, t.shape_id
       FROM trips t
       JOIN routes r ON r.route_id = t.route_id
       WHERE t.route_id = ?
         ${dirClause}
       LIMIT 1`,
      lastResortParams
    );
  }

  if (!selectedTrip) {
    return null;
  }

  const [rows, shape] = await Promise.all([
    db.getAllAsync<StopTimeJoinedRow>(
      `SELECT
         s.stop_id,
         s.stop_name,
         s.stop_lat,
         s.stop_lon,
         s.stop_category,
         s.parent_station,
         CAST(st.stop_sequence AS INTEGER) AS stop_sequence,
         st.arrival_seconds,
         st.shape_dist_traveled
       FROM stop_times st
       JOIN stops s ON s.stop_id = st.stop_id
       WHERE st.trip_id = ?
       ORDER BY CAST(st.stop_sequence AS INTEGER) ASC`,
      [selectedTrip.trip_id]
    ),
    selectedTrip.shape_id ? getShapePoints(selectedTrip.shape_id) : Promise.resolve([]),
  ]);

  if (rows.length === 0) {
    return null;
  }

  const allTripStops: AlightStopOption[] = rows.map((row) => ({
    stopId: row.stop_id,
    stopName: row.stop_name,
    stopLat: row.stop_lat,
    stopLon: row.stop_lon,
    stopCategory: row.stop_category,
    stopSequence: Number(row.stop_sequence),
    arrivalSeconds: row.arrival_seconds,
    scheduledTime: formatSecondsToHHMM(row.arrival_seconds),
    shapeDistTraveled: row.shape_dist_traveled,
  }));

  const boardIdx = rows.findIndex(
    (row) =>
      row.stop_id === boardStopId ||
      effectiveSet.has(row.stop_id) ||
      (row.parent_station !== null && effectiveSet.has(row.parent_station))
  );

  const boardRow = boardIdx >= 0 ? allTripStops[boardIdx]! : allTripStops[0]!;
  const boardStopSequence = boardRow.stopSequence;
  const stops = allTripStops.filter((s) => s.stopSequence > boardStopSequence);

  return {
    tripId: selectedTrip.trip_id,
    routeId: selectedTrip.route_id,
    routeShortName: selectedTrip.route_short_name,
    tripHeadsign: selectedTrip.trip_headsign,
    shapeId: selectedTrip.shape_id,
    boardStopId: boardRow.stopId,
    boardStopSequence,
    stops,
    allTripStops,
    shape,
  };
}
