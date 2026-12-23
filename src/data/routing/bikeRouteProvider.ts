import {
  fetchJsonWithResilience,
  LruTtlCache,
  type ResilientRetryOptions,
} from '@/data/http';
import { haversineDistanceMeters } from '@/domain/geo/haversine';
import { formatSecondsToHHMM } from '@/domain/gtfs/time';
import type { ItineraryLeg, PlannedItinerary } from '@/domain/routing/types';

export const BIKE_SPEED_MPS = (13 * 1000) / 3600; // 13 km/h médio urbano
export const BIKE_OPERATIONAL_MARGIN_SECONDS = 120; // 2 min retirada + devolução

export interface BikeRouteResult {
  geometry: { lat: number; lon: number }[];
  distanceMeters: number;
  rideSeconds: number;
  isExactBikeRoute: boolean;
}

export interface BikeRouteProvider {
  getBikeRoute(
    from: { lat: number; lon: number },
    to: { lat: number; lon: number },
    options?: { signal?: AbortSignal }
  ): Promise<BikeRouteResult>;
}

export interface OsrmBikeRouteOptions {
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  ttlMs?: number;
  maxCacheEntries?: number;
  retryOptions?: ResilientRetryOptions;
  baseUrl?: string;
  nowFn?: () => number;
}

interface OsrmRouteResponse {
  routes?: {
    distance?: number;
    duration?: number;
    geometry?: {
      coordinates?: [number, number][];
    };
  }[];
}

const DEFAULT_BIKE_BASE_URL = 'https://routing.openstreetmap.de/routed-bike/route/v1/bike';
const DEFAULT_TIMEOUT_MS = 3500;
const DEFAULT_TTL_MS = 15 * 60 * 1000;
const DEFAULT_MAX_CACHE_ENTRIES = 128;

export function estimateBikeFallback(
  from: { lat: number; lon: number },
  to: { lat: number; lon: number }
): BikeRouteResult {
  const straightMeters = haversineDistanceMeters(from.lat, from.lon, to.lat, to.lon);
  const distanceMeters = Math.round(straightMeters * 1.2);
  const rideSeconds = Math.max(60, Math.round(distanceMeters / BIKE_SPEED_MPS));
  return {
    geometry: [
      { lat: from.lat, lon: from.lon },
      { lat: to.lat, lon: to.lon },
    ],
    distanceMeters,
    rideSeconds,
    isExactBikeRoute: false,
  };
}

/**
 * Cliente OSRM perfil bicicleta (`routed-bike`) com cache TTL 15 min e fallback offline.
 */
export class OsrmBikeRouteProvider implements BikeRouteProvider {
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;
  private readonly baseUrl: string;
  private readonly nowFn: () => number;
  private readonly retryOptions?: ResilientRetryOptions;
  private readonly cache: LruTtlCache<string, BikeRouteResult>;

  constructor(options: OsrmBikeRouteOptions = {}) {
    this.fetchFn = options.fetchFn ?? fetch;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.baseUrl = (options.baseUrl ?? DEFAULT_BIKE_BASE_URL).replace(/\/+$/, '');
    this.nowFn = options.nowFn ?? Date.now;
    this.retryOptions = options.retryOptions;
    this.cache = new LruTtlCache<string, BikeRouteResult>({
      maxEntries: options.maxCacheEntries ?? DEFAULT_MAX_CACHE_ENTRIES,
      ttlMs: options.ttlMs ?? DEFAULT_TTL_MS,
      nowFn: this.nowFn,
    });
  }

  async getBikeRoute(
    from: { lat: number; lon: number },
    to: { lat: number; lon: number },
    options: { signal?: AbortSignal } = {}
  ): Promise<BikeRouteResult> {
    if (options.signal?.aborted) {
      return estimateBikeFallback(from, to);
    }

    const key = `${from.lat.toFixed(5)},${from.lon.toFixed(5)}->${to.lat.toFixed(5)},${to.lon.toFixed(5)}`;
    const cached = this.cache.get(key);
    if (cached) {
      return cached;
    }

    try {
      const url = `${this.baseUrl}/${from.lon},${from.lat};${to.lon},${to.lat}?overview=full&geometries=geojson`;
      const data = await fetchJsonWithResilience<OsrmRouteResponse>(url, {
        fetchFn: this.fetchFn,
        timeoutMs: this.timeoutMs,
        signal: options.signal,
        nowFn: this.nowFn,
        ...this.retryOptions,
      });
      const route = data.routes?.[0];
      const coords = route?.geometry?.coordinates;
      if (!coords || coords.length < 2) {
        return estimateBikeFallback(from, to);
      }
      const geometry = coords
        .filter((c) => Array.isArray(c) && c.length >= 2 && Number.isFinite(c[0]) && Number.isFinite(c[1]))
        .map(([lon, lat]) => ({ lat, lon }));
      if (geometry.length < 2) {
        return estimateBikeFallback(from, to);
      }

      const fallback = estimateBikeFallback(from, to);
      const distanceMeters =
        typeof route?.distance === 'number' && Number.isFinite(route.distance)
          ? Math.max(50, Math.round(route.distance))
          : fallback.distanceMeters;
      const rideSeconds =
        typeof route?.duration === 'number' && Number.isFinite(route.duration)
          ? Math.max(60, Math.round(route.duration))
          : Math.max(60, Math.round(distanceMeters / BIKE_SPEED_MPS));

      const value: BikeRouteResult = {
        geometry,
        distanceMeters,
        rideSeconds,
        isExactBikeRoute: true,
      };
      this.cache.set(key, value);
      return value;
    } catch {
      return estimateBikeFallback(from, to);
    }
  }
}

export async function enrichItineraryBikeLegs(
  itinerary: PlannedItinerary,
  provider: BikeRouteProvider,
  options: { signal?: AbortSignal } = {}
): Promise<PlannedItinerary> {
  let durationDelta = 0;

  const updatedLegs: ItineraryLeg[] = await Promise.all(
    itinerary.legs.map(async (leg) => {
      if (leg.kind !== 'bike') {
        return leg;
      }

      const result = await provider.getBikeRoute(
        { lat: leg.fromStation.lat, lon: leg.fromStation.lon },
        { lat: leg.toStation.lat, lon: leg.toStation.lon },
        options
      );

      const newLegDuration = result.isExactBikeRoute
        ? result.rideSeconds + BIKE_OPERATIONAL_MARGIN_SECONDS
        : leg.durationSeconds;
      durationDelta += newLegDuration - leg.durationSeconds;

      return {
        ...leg,
        geometry: result.geometry,
        distanceMeters: result.isExactBikeRoute ? result.distanceMeters : leg.distanceMeters,
        durationSeconds: newLegDuration,
        isExactBikeRoute: result.isExactBikeRoute,
      };
    })
  );

  const totalDurationSeconds = Math.max(60, itinerary.totalDurationSeconds + durationDelta);
  const arrivalSeconds = itinerary.departureSeconds + totalDurationSeconds;

  return {
    ...itinerary,
    legs: updatedLegs,
    totalDurationSeconds,
    arrivalSeconds,
    arrivalTime: formatSecondsToHHMM(arrivalSeconds),
  };
}
