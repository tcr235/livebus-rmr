import { RMR_BBOX } from '@/data/db/schema';
import type { BoundingBox } from '@/domain/models/transit';
import type { ScooterVehicle } from '@/domain/models/micromobility';

export interface ScooterProvider {
  isConfigured(): boolean;
  getScooters(options?: { signal?: AbortSignal }): Promise<ScooterVehicle[]>;
}

export interface GbfsScooterProviderOptions {
  gbfsUrl?: string;
  providerName?: string;
  bbox?: BoundingBox;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  ttlMs?: number;
  nowFn?: () => number;
}

interface GbfsFreeBikeRaw {
  bike_id?: string;
  lat?: number;
  lon?: number;
  is_reserved?: boolean | number;
  is_disabled?: boolean | number;
  current_fuel_percent?: number;
  battery_percentage?: number;
}

interface GbfsDiscoveryResponse {
  data?: Record<string, { feeds?: { name?: string; url?: string }[] }>;
}

const DEFAULT_TIMEOUT_MS = 3500;
const DEFAULT_TTL_MS = 60_000;

function isInsideBbox(lat: number, lon: number, bbox: BoundingBox): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= bbox.minLat &&
    lat <= bbox.maxLat &&
    lon >= bbox.minLon &&
    lon <= bbox.maxLon
  );
}

async function fetchJsonWithAbort(
  url: string,
  fetchFn: typeof fetch,
  timeoutMs: number,
  externalSignal?: AbortSignal
): Promise<unknown> {
  if (externalSignal?.aborted) {
    const err = new Error('Aborted');
    err.name = 'AbortError';
    throw err;
  }
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  externalSignal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchFn(url, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onAbort);
  }
}

/**
 * Provider plugável compatível com padrão GBFS (`free_bike_status.json` / `gbfs.json`).
 * Sem URL pública configurada, permanece desabilitado sem inventar patinetes fictícios.
 */
export class GbfsScooterProvider implements ScooterProvider {
  private readonly gbfsUrl: string;
  private readonly providerName: string;
  private readonly bbox: BoundingBox;
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;
  private readonly ttlMs: number;
  private readonly nowFn: () => number;

  private memoryCache: { expiresAt: number; vehicles: ScooterVehicle[] } | null = null;

  constructor(options: GbfsScooterProviderOptions = {}) {
    this.gbfsUrl = (
      options.gbfsUrl ??
      process.env.EXPO_PUBLIC_SCOOTER_GBFS_URL ??
      ''
    ).trim();
    this.providerName = options.providerName ?? 'GBFS RMR';
    this.bbox = options.bbox ?? RMR_BBOX;
    this.fetchFn = options.fetchFn ?? fetch;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
    this.nowFn = options.nowFn ?? Date.now;
  }

  isConfigured(): boolean {
    return this.gbfsUrl.length > 0;
  }

  async getScooters(options: { signal?: AbortSignal } = {}): Promise<ScooterVehicle[]> {
    if (!this.isConfigured()) {
      return [];
    }

    const now = this.nowFn();
    if (this.memoryCache && this.memoryCache.expiresAt > now) {
      return this.memoryCache.vehicles;
    }

    try {
      const payload = (await fetchJsonWithAbort(
        this.gbfsUrl,
        this.fetchFn,
        this.timeoutMs,
        options.signal
      )) as GbfsDiscoveryResponse & { data?: { bikes?: GbfsFreeBikeRaw[] } };

      let bikes = payload?.data?.bikes;
      if (!Array.isArray(bikes)) {
        const discoveryUrl = this.extractFreeBikeFeedUrl(payload);
        if (discoveryUrl) {
          const feedJson = (await fetchJsonWithAbort(
            discoveryUrl,
            this.fetchFn,
            this.timeoutMs,
            options.signal
          )) as { data?: { bikes?: GbfsFreeBikeRaw[] } };
          bikes = feedJson?.data?.bikes;
        }
      }

      const parsed: ScooterVehicle[] = (bikes ?? [])
        .filter((b) => {
          if (typeof b.lat !== 'number' || typeof b.lon !== 'number') return false;
          if (!isInsideBbox(b.lat, b.lon, this.bbox)) return false;
          if (b.is_reserved === true || b.is_reserved === 1) return false;
          if (b.is_disabled === true || b.is_disabled === 1) return false;
          return true;
        })
        .map((b, idx) => {
          const fuel =
            typeof b.battery_percentage === 'number'
              ? Math.round(b.battery_percentage)
              : typeof b.current_fuel_percent === 'number'
                ? Math.round(b.current_fuel_percent * 100)
                : null;
          return {
            id: String(b.bike_id ?? `scooter-${idx}`),
            lat: b.lat!,
            lon: b.lon!,
            batteryPercent: fuel,
            providerName: this.providerName,
            isReserved: false,
            isDisabled: false,
          };
        });

      this.memoryCache = { expiresAt: now + this.ttlMs, vehicles: parsed };
      return parsed;
    } catch {
      return this.memoryCache?.vehicles ?? [];
    }
  }

  private extractFreeBikeFeedUrl(discovery: GbfsDiscoveryResponse): string | null {
    const data = discovery?.data;
    if (!data || typeof data !== 'object') return null;
    for (const langKey of Object.keys(data)) {
      const feeds = data[langKey]?.feeds;
      if (!Array.isArray(feeds)) continue;
      const freeFeed = feeds.find((f) => f.name === 'free_bike_status' && typeof f.url === 'string');
      if (freeFeed?.url) {
        return freeFeed.url;
      }
    }
    return null;
  }
}
