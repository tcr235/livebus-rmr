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
  private readonly ttlMs: number;
  private readonly baseUrl: string;
  private readonly nowFn: () => number;
  private readonly cache = new Map<string, { expiresAt: number; value: BikeRouteResult }>();

  constructor(options: OsrmBikeRouteOptions = {}) {
    this.fetchFn = options.fetchFn ?? fetch;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
    this.baseUrl = (options.baseUrl ?? DEFAULT_BIKE_BASE_URL).replace(/\/+$/, '');
    this.nowFn = options.nowFn ?? Date.now;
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
    const now = this.nowFn();
    const cached = this.cache.get(key);
    if (cached && cached.expiresAt > now) {
      return cached.value;
    }

    const controller = new AbortController();
    const onAbort = () => controller.abort();
    options.signal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const url = `${this.baseUrl}/${from.lon},${from.lat};${to.lon},${to.lat}?overview=full&geometries=geojson`;
      const response = await this.fetchFn(url, { signal: controller.signal });
      if (!response.ok) {
        return estimateBikeFallback(from, to);
      }
      const data = (await response.json()) as OsrmRouteResponse;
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
      this.cache.set(key, { expiresAt: this.nowFn() + this.ttlMs, value });
      return value;
    } catch {
      return estimateBikeFallback(from, to);
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onAbort);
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
