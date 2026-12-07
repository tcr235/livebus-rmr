import { haversineDistanceMeters } from '@/domain/geo/haversine';
import { formatSecondsToHHMM } from '@/domain/gtfs/time';
import type { ItineraryLeg, PlannedItinerary } from '@/domain/routing/types';
import { estimateWalkMetrics } from '@/domain/routing/walking';

export interface WalkingRouteResult {
  geometry: { lat: number; lon: number }[];
  distanceMeters: number;
  durationSeconds: number;
  isExactFootRoute: boolean;
}

export interface WalkingRouteProvider {
  getWalkingRoute(
    from: { lat: number; lon: number },
    to: { lat: number; lon: number },
    options?: { signal?: AbortSignal }
  ): Promise<WalkingRouteResult>;
}

export interface OsrmFootWalkingOptions {
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  ttlMs?: number;
  baseUrl?: string;
  nowFn?: () => number;
}

interface OsrmRouteResponse {
  code?: string;
  routes?: {
    distance?: number;
    duration?: number;
    geometry?: {
      type?: string;
      coordinates?: [number, number][];
    };
  }[];
}

interface CacheEntry {
  expiresAt: number;
  value: WalkingRouteResult;
}

const DEFAULT_FOOT_BASE_URL = 'https://routing.openstreetmap.de/routed-foot/route/v1/foot';
const DEFAULT_TIMEOUT_MS = 3500;
const DEFAULT_TTL_MS = 15 * 60 * 1000;

function makePairCacheKey(
  from: { lat: number; lon: number },
  to: { lat: number; lon: number }
): string {
  return `${from.lat.toFixed(5)},${from.lon.toFixed(5)}->${to.lat.toFixed(5)},${to.lon.toFixed(5)}`;
}

function buildStraightFallback(
  from: { lat: number; lon: number },
  to: { lat: number; lon: number }
): WalkingRouteResult {
  const metrics = estimateWalkMetrics(from.lat, from.lon, to.lat, to.lon);
  return {
    geometry: [
      { lat: from.lat, lon: from.lon },
      { lat: to.lat, lon: to.lon },
    ],
    distanceMeters: metrics.distanceMeters,
    durationSeconds: metrics.durationSeconds,
    isExactFootRoute: false,
  };
}

/**
 * Cliente OSRM pedestre oficial do OpenStreetMap (`routed-foot`) com cache TTL
 * e fallback seguro para linha reta em caso de falha ou modo offline.
 */
export class OsrmFootWalkingRouteProvider implements WalkingRouteProvider {
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;
  private readonly ttlMs: number;
  private readonly baseUrl: string;
  private readonly nowFn: () => number;
  private readonly cache = new Map<string, CacheEntry>();

  constructor(options: OsrmFootWalkingOptions = {}) {
    this.fetchFn = options.fetchFn ?? fetch;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
    this.baseUrl = (options.baseUrl ?? DEFAULT_FOOT_BASE_URL).replace(/\/+$/, '');
    this.nowFn = options.nowFn ?? Date.now;
  }

  async getWalkingRoute(
    from: { lat: number; lon: number },
    to: { lat: number; lon: number },
    options: { signal?: AbortSignal } = {}
  ): Promise<WalkingRouteResult> {
    if (options.signal?.aborted) {
      return buildStraightFallback(from, to);
    }

    const straightMeters = haversineDistanceMeters(from.lat, from.lon, to.lat, to.lon);
    if (straightMeters <= 15) {
      return buildStraightFallback(from, to);
    }

    const cacheKey = makePairCacheKey(from, to);
    const now = this.nowFn();
    const cached = this.cache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return cached.value;
    }

    const controller = new AbortController();
    const onExternalAbort = () => controller.abort();
    options.signal?.addEventListener('abort', onExternalAbort, { once: true });
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const url = `${this.baseUrl}/${from.lon},${from.lat};${to.lon},${to.lat}?overview=full&geometries=geojson`;
      const response = await this.fetchFn(url, { signal: controller.signal });
      if (!response.ok) {
        return buildStraightFallback(from, to);
      }
      const data = (await response.json()) as OsrmRouteResponse;
      const route = data.routes?.[0];
      const rawCoords = route?.geometry?.coordinates;
      if (!rawCoords || rawCoords.length < 2) {
        return buildStraightFallback(from, to);
      }

      const geometry = rawCoords
        .filter((pt) => Array.isArray(pt) && pt.length >= 2 && Number.isFinite(pt[0]) && Number.isFinite(pt[1]))
        .map(([lon, lat]) => ({ lat, lon }));

      if (geometry.length < 2) {
        return buildStraightFallback(from, to);
      }

      const fallbackMetrics = estimateWalkMetrics(from.lat, from.lon, to.lat, to.lon);
      const distanceMeters =
        typeof route?.distance === 'number' && Number.isFinite(route.distance)
          ? Math.max(0, Math.round(route.distance))
          : fallbackMetrics.distanceMeters;
      const durationSeconds =
        typeof route?.duration === 'number' && Number.isFinite(route.duration)
          ? Math.max(30, Math.round(route.duration))
          : fallbackMetrics.durationSeconds;

      const result: WalkingRouteResult = {
        geometry,
        distanceMeters,
        durationSeconds,
        isExactFootRoute: true,
      };
      this.cache.set(cacheKey, { expiresAt: this.nowFn() + this.ttlMs, value: result });
      return result;
    } catch {
      return buildStraightFallback(from, to);
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onExternalAbort);
    }
  }
}

export async function enrichItineraryWalkLegs(
  itinerary: PlannedItinerary,
  provider: WalkingRouteProvider,
  options: { signal?: AbortSignal } = {}
): Promise<PlannedItinerary> {
  const updatedLegs: ItineraryLeg[] = await Promise.all(
    itinerary.legs.map(async (leg) => {
      if (
        leg.kind !== 'walk' ||
        leg.isInsideTi ||
        (leg.fromLat === leg.toLat && leg.fromLon === leg.toLon)
      ) {
        return leg;
      }

      const footRoute = await provider.getWalkingRoute(
        { lat: leg.fromLat, lon: leg.fromLon },
        { lat: leg.toLat, lon: leg.toLon },
        options
      );

      return {
        ...leg,
        geometry: footRoute.geometry,
        distanceMeters: footRoute.isExactFootRoute ? footRoute.distanceMeters : leg.distanceMeters,
        durationSeconds: footRoute.isExactFootRoute ? footRoute.durationSeconds : leg.durationSeconds,
        isExactFootRoute: footRoute.isExactFootRoute,
      };
    })
  );

  let newWalkMeters = 0;
  let newWalkSeconds = 0;
  for (const leg of updatedLegs) {
    if (leg.kind === 'walk' && !leg.isInsideTi) {
      newWalkMeters += leg.distanceMeters;
      newWalkSeconds += leg.durationSeconds;
    }
  }

  const walkDelta = newWalkSeconds - itinerary.totalWalkSeconds;
  const totalDurationSeconds = Math.max(60, itinerary.totalDurationSeconds + walkDelta);
  const arrivalSeconds = itinerary.departureSeconds + totalDurationSeconds;

  return {
    ...itinerary,
    legs: updatedLegs,
    totalWalkMeters: newWalkMeters,
    totalWalkSeconds: newWalkSeconds,
    totalDurationSeconds,
    arrivalSeconds,
    arrivalTime: formatSecondsToHHMM(arrivalSeconds),
  };
}
