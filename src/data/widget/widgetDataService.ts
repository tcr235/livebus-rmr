import type { FavoritesRepository } from '@/data/db/favoritesRepository';
import type { TransitRepository } from '@/data/db/transitRepository';
import type { Route, Stop, StopCategory } from '@/domain/models/transit';
import {
  buildFavoritesWidgetPayload,
  normalizeWidgetConfig,
  type WidgetStopArrivalsInput,
} from '@/domain/widget/buildWidgetPayload';
import {
  WIDGET_DEFAULT_WINDOW_MINUTES,
  WIDGET_MAX_STOPS,
  type WidgetConfig,
  type WidgetPayload,
} from '@/domain/widget/types';

import { loadWidgetConfig } from './widgetConfigRepository';

interface RouteRow {
  route_id: string;
  route_short_name: string;
  route_long_name: string;
  route_type: number;
  route_color: string | null;
  route_text_color: string | null;
}

interface PrimaryStopRow {
  stop_id: string;
  stop_code: string | null;
  stop_name: string;
  stop_lat: number;
  stop_lon: number;
  location_type: number;
  parent_station: string | null;
  stop_category: StopCategory;
}

function placeholders(count: number): string {
  return Array.from({ length: count }, () => '?').join(', ');
}

export async function getFavoriteRoutesDetails(
  transitRepo: TransitRepository,
  routeIds: readonly string[]
): Promise<Route[]> {
  if (routeIds.length === 0) return [];
  const unique = Array.from(new Set(routeIds));
  const rows = await transitRepo.executor.getAllAsync<RouteRow>(
    `SELECT route_id, route_short_name, route_long_name, route_type, route_color, route_text_color
     FROM routes
     WHERE route_id IN (${placeholders(unique.length)})
     ORDER BY CAST(route_short_name AS INTEGER) ASC, route_short_name ASC`,
    unique
  );
  return rows.map((r) => ({
    routeId: r.route_id,
    routeShortName: r.route_short_name,
    routeLongName: r.route_long_name,
    routeType: r.route_type,
    routeColor: r.route_color,
    routeTextColor: r.route_text_color,
  }));
}

/**
 * Fallback usado quando o passageiro tem linhas favoritas, mas nenhuma parada favorita:
 * encontra até `limit` paradas principais (priorizando TI/BRT e início de viagem).
 */
export async function queryPrimaryStopsForRoutes(
  transitRepo: TransitRepository,
  routeIds: readonly string[],
  limit = WIDGET_MAX_STOPS
): Promise<Stop[]> {
  if (routeIds.length === 0 || limit <= 0) return [];
  const unique = Array.from(new Set(routeIds));
  const rows = await transitRepo.executor.getAllAsync<PrimaryStopRow>(
    `SELECT s.stop_id, s.stop_code, s.stop_name, s.stop_lat, s.stop_lon,
            s.location_type, s.parent_station, s.stop_category,
            MIN(CAST(st.stop_sequence AS INTEGER)) AS min_seq
     FROM trips t
     JOIN stop_times st ON st.trip_id = t.trip_id
     JOIN stops s ON s.stop_id = st.stop_id
     WHERE t.route_id IN (${placeholders(unique.length)})
     GROUP BY s.stop_id
     ORDER BY
       CASE s.stop_category WHEN 'ti' THEN 0 WHEN 'brt' THEN 1 ELSE 2 END,
       min_seq ASC,
       s.stop_name ASC
     LIMIT ?`,
    [...unique, limit]
  );
  return rows.map((row) => ({
    stopId: row.stop_id,
    stopCode: row.stop_code,
    stopName: row.stop_name,
    stopLat: row.stop_lat,
    stopLon: row.stop_lon,
    locationType: row.location_type,
    parentStation: row.parent_station,
    stopCategory: row.stop_category,
  }));
}

export interface LoadFavoritesWidgetParams {
  transitRepo: TransitRepository;
  favoritesRepo: FavoritesRepository;
  now?: Date;
  configOverride?: Partial<WidgetConfig> | null;
  windowMinutes?: number;
}

export interface LoadFavoritesWidgetResult {
  payload: WidgetPayload;
  config: WidgetConfig;
  favoriteStops: Stop[];
  favoriteRoutes: Route[];
}

export async function loadFavoritesWidgetPayload({
  transitRepo,
  favoritesRepo,
  now = new Date(),
  configOverride,
  windowMinutes = WIDGET_DEFAULT_WINDOW_MINUTES,
}: LoadFavoritesWidgetParams): Promise<LoadFavoritesWidgetResult> {
  const [favoriteStopIds, favoriteRouteIds, storedConfig] = await Promise.all([
    favoritesRepo.getFavoriteStopIds(),
    favoritesRepo.getFavoriteRouteIds(),
    configOverride ? Promise.resolve(null) : loadWidgetConfig(favoritesRepo),
  ]);

  const config = normalizeWidgetConfig(configOverride ?? storedConfig);
  const [favoriteStopsRaw, favoriteRoutes] = await Promise.all([
    transitRepo.getStopsByIds(favoriteStopIds),
    getFavoriteRoutesDetails(transitRepo, favoriteRouteIds),
  ]);

  // Preserva ordem de favoritos (mais recentes primeiro)
  const stopMap = new Map(favoriteStopsRaw.map((s) => [s.stopId, s]));
  const favoriteStops = favoriteStopIds
    .map((id) => stopMap.get(id))
    .filter((s): s is Stop => Boolean(s));

  const validSelectedStops = config.selectedStopIds
    .map((id) => stopMap.get(id))
    .filter((s): s is Stop => Boolean(s));

  let targetStops: Stop[];
  let fromRouteFallback = false;

  if (validSelectedStops.length > 0) {
    targetStops = validSelectedStops.slice(0, WIDGET_MAX_STOPS);
  } else if (favoriteStops.length > 0) {
    targetStops = favoriteStops.slice(0, WIDGET_MAX_STOPS);
  } else {
    const fallbackRouteIds =
      config.selectedRouteIds.length > 0 ? config.selectedRouteIds : favoriteRouteIds;
    targetStops = await queryPrimaryStopsForRoutes(transitRepo, fallbackRouteIds, WIDGET_MAX_STOPS);
    fromRouteFallback = targetStops.length > 0;
  }

  const filterRouteIds =
    config.selectedRouteIds.length > 0
      ? config.selectedRouteIds
      : (config.onlyFavoriteRoutes || fromRouteFallback) && favoriteRouteIds.length > 0
        ? favoriteRouteIds
        : undefined;

  const stopArrivals: WidgetStopArrivalsInput[] = await Promise.all(
    targetStops.map(async (stop) => {
      const arrivals = await transitRepo.getUpcomingArrivalsForStop(stop.stopId, now, {
        routeIds: filterRouteIds,
        windowMinutes,
        limit: 15,
      });
      return {
        stop,
        arrivals,
        fromRouteFallback,
      };
    })
  );

  const payload = buildFavoritesWidgetPayload({
    now,
    config,
    favoriteStopIds,
    favoriteRouteIds,
    stopArrivals,
  });

  return {
    payload,
    config,
    favoriteStops,
    favoriteRoutes,
  };
}
