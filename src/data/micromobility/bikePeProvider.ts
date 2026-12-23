import { fetchJsonWithResilience, type ResilientRetryOptions } from '@/data/http';
import type { BikeStation, BikeStationsResult } from '@/domain/models/micromobility';

export interface PreferenceStore {
  getPreference(key: string): Promise<string | null>;
  setPreference(key: string, value: string): Promise<void>;
}

export interface BikePeProvider {
  getStations(options?: {
    forceRefresh?: boolean;
    signal?: AbortSignal;
  }): Promise<BikeStationsResult>;
}

export interface CityBikesBikePeOptions {
  preferenceStore?: PreferenceStore;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  ttlMs?: number;
  retryOptions?: ResilientRetryOptions;
  nowFn?: () => number;
  cityBikesUrl?: string;
  gbfsStationInfoUrl?: string;
  gbfsStationStatusUrl?: string;
}

interface CityBikesStationRaw {
  id?: string;
  name?: string;
  latitude?: number;
  longitude?: number;
  free_bikes?: number;
  empty_slots?: number;
  timestamp?: string;
  extra?: {
    address?: string;
  };
}

interface CityBikesNetworkResponse {
  network?: {
    stations?: CityBikesStationRaw[];
  };
}

interface GbfsStationInfoRaw {
  station_id?: string | number;
  name?: string;
  lat?: number;
  lon?: number;
  address?: string;
}

interface GbfsStationStatusRaw {
  station_id?: string | number;
  num_bikes_available?: number;
  num_docks_available?: number;
  last_reported?: number;
  is_renting?: boolean | number;
  is_returning?: boolean | number;
}

const CITYBIKES_BIKE_PE_URL = 'https://api.citybikes.es/v2/networks/bike-pe';
const GBFS_INFO_URL =
  'https://recife.publicbikesystem.net/customer/gbfs/v2/en/station_information.json';
const GBFS_STATUS_URL =
  'https://recife.publicbikesystem.net/customer/gbfs/v2/en/station_status.json';
const PREF_CACHE_KEY = 'bike_pe_stations_cache_v1';
const DEFAULT_TIMEOUT_MS = 3500;
const DEFAULT_TTL_MS = 60_000;

export function parseCityBikesStations(
  raw: CityBikesNetworkResponse,
  nowMs: number
): BikeStation[] {
  const list = raw?.network?.stations ?? [];
  const stations: BikeStation[] = [];
  for (const item of list) {
    if (
      typeof item.latitude !== 'number' ||
      typeof item.longitude !== 'number' ||
      !Number.isFinite(item.latitude) ||
      !Number.isFinite(item.longitude)
    ) {
      continue;
    }
    const parsedTs = item.timestamp ? Date.parse(item.timestamp) : NaN;
    stations.push({
      id: String(item.id ?? `${item.latitude.toFixed(5)},${item.longitude.toFixed(5)}`),
      name: item.name?.trim() || 'Estação Bike PE',
      lat: item.latitude,
      lon: item.longitude,
      freeBikes: Math.max(0, Math.round(item.free_bikes ?? 0)),
      emptySlots: Math.max(0, Math.round(item.empty_slots ?? 0)),
      address: item.extra?.address?.trim() || item.name?.trim() || 'Recife / Olinda',
      lastUpdated: Number.isFinite(parsedTs) ? parsedTs : nowMs,
      isRealtime: true,
    });
  }
  return stations;
}

export function parseGbfsStations(
  infoJson: { data?: { stations?: GbfsStationInfoRaw[] } },
  statusJson: { data?: { stations?: GbfsStationStatusRaw[] } },
  nowMs: number
): BikeStation[] {
  const statusMap = new Map<string, GbfsStationStatusRaw>();
  for (const st of statusJson?.data?.stations ?? []) {
    if (st.station_id !== undefined) {
      statusMap.set(String(st.station_id), st);
    }
  }

  const stations: BikeStation[] = [];
  for (const info of infoJson?.data?.stations ?? []) {
    if (
      info.station_id === undefined ||
      typeof info.lat !== 'number' ||
      typeof info.lon !== 'number' ||
      !Number.isFinite(info.lat) ||
      !Number.isFinite(info.lon)
    ) {
      continue;
    }
    const status = statusMap.get(String(info.station_id));
    const reportedMs =
      typeof status?.last_reported === 'number' && status.last_reported > 0
        ? status.last_reported * 1000
        : nowMs;

    stations.push({
      id: String(info.station_id),
      name: info.name?.trim() || 'Estação Bike PE',
      lat: info.lat,
      lon: info.lon,
      freeBikes: Math.max(0, Math.round(status?.num_bikes_available ?? 0)),
      emptySlots: Math.max(0, Math.round(status?.num_docks_available ?? 0)),
      address: info.address?.trim() || info.name?.trim() || 'Recife / Olinda',
      lastUpdated: reportedMs,
      isRealtime: true,
    });
  }
  return stations;
}

/**
 * Provider gratuito do Bike PE via CityBikes v2 com fallback oficial GBFS e cache offline em SQLite.
 */
export class CityBikesBikePeProvider implements BikePeProvider {
  private readonly preferenceStore?: PreferenceStore;
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;
  private readonly ttlMs: number;
  private readonly retryOptions?: ResilientRetryOptions;
  private readonly nowFn: () => number;
  private readonly cityBikesUrl: string;
  private readonly gbfsStationInfoUrl: string;
  private readonly gbfsStationStatusUrl: string;

  private memoryCache: { expiresAt: number; result: BikeStationsResult } | null = null;

  constructor(options: CityBikesBikePeOptions = {}) {
    this.preferenceStore = options.preferenceStore;
    this.fetchFn = options.fetchFn ?? fetch;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
    this.retryOptions = options.retryOptions;
    this.nowFn = options.nowFn ?? Date.now;
    this.cityBikesUrl = options.cityBikesUrl ?? CITYBIKES_BIKE_PE_URL;
    this.gbfsStationInfoUrl = options.gbfsStationInfoUrl ?? GBFS_INFO_URL;
    this.gbfsStationStatusUrl = options.gbfsStationStatusUrl ?? GBFS_STATUS_URL;
  }

  async getStations(
    options: { forceRefresh?: boolean; signal?: AbortSignal } = {}
  ): Promise<BikeStationsResult> {
    const now = this.nowFn();
    if (!options.forceRefresh && this.memoryCache && this.memoryCache.expiresAt > now) {
      return this.memoryCache.result;
    }

    // 1. Primário: CityBikes v2 (sem API key)
    try {
      const data = await fetchJsonWithResilience<CityBikesNetworkResponse>(this.cityBikesUrl, {
        fetchFn: this.fetchFn,
        timeoutMs: this.timeoutMs,
        signal: options.signal,
        nowFn: this.nowFn,
        ...this.retryOptions,
      });
      const stations = parseCityBikesStations(data, now);
      if (stations.length > 0) {
        return this.commitOnlineResult(stations, now);
      }
    } catch {
      // Tenta fallback GBFS público se não houve cancelamento explícito
    }

    if (options.signal?.aborted) {
      return this.readPersistedFallback();
    }

    // 2. Fallback: feed GBFS oficial do Bike PE
    const gbfsController = new AbortController();
    const onExternalAbort = () => gbfsController.abort();
    options.signal?.addEventListener('abort', onExternalAbort, { once: true });
    try {
      const [infoJson, statusJson] = await Promise.all([
        fetchJsonWithResilience<{ data?: { stations?: GbfsStationInfoRaw[] } }>(
          this.gbfsStationInfoUrl,
          {
            fetchFn: this.fetchFn,
            timeoutMs: this.timeoutMs,
            signal: gbfsController.signal,
            nowFn: this.nowFn,
            ...this.retryOptions,
          }
        ),
        fetchJsonWithResilience<{ data?: { stations?: GbfsStationStatusRaw[] } }>(
          this.gbfsStationStatusUrl,
          {
            fetchFn: this.fetchFn,
            timeoutMs: this.timeoutMs,
            signal: gbfsController.signal,
            nowFn: this.nowFn,
            ...this.retryOptions,
          }
        ),
      ]);
      const stations = parseGbfsStations(infoJson, statusJson, now);
      if (stations.length > 0) {
        return this.commitOnlineResult(stations, now);
      }
    } catch {
      gbfsController.abort();
      // Cai para cache persistido local
    } finally {
      options.signal?.removeEventListener('abort', onExternalAbort);
    }

    // 3. Fallback offline persistido em `rmr-user.db`
    return this.readPersistedFallback();
  }

  private async commitOnlineResult(
    stations: BikeStation[],
    now: number
  ): Promise<BikeStationsResult> {
    const result: BikeStationsResult = {
      stations,
      isOfflineCache: false,
      lastUpdated: now,
    };
    this.memoryCache = { expiresAt: now + this.ttlMs, result };
    if (this.preferenceStore) {
      await this.preferenceStore
        .setPreference(PREF_CACHE_KEY, JSON.stringify({ lastUpdated: now, stations }))
        .catch(() => undefined);
    }
    return result;
  }

  private async readPersistedFallback(): Promise<BikeStationsResult> {
    if (this.preferenceStore) {
      try {
        const raw = await this.preferenceStore.getPreference(PREF_CACHE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as {
            lastUpdated?: number;
            stations?: BikeStation[];
          };
          const offlineStations = (parsed.stations ?? []).map((st) => ({
            ...st,
            isRealtime: false,
          }));
          if (offlineStations.length > 0) {
            return {
              stations: offlineStations,
              isOfflineCache: true,
              lastUpdated: parsed.lastUpdated ?? null,
            };
          }
        }
      } catch {
        // Ignora cache corrompido
      }
    }

    if (this.memoryCache) {
      return {
        stations: this.memoryCache.result.stations.map((st) => ({ ...st, isRealtime: false })),
        isOfflineCache: true,
        lastUpdated: this.memoryCache.result.lastUpdated,
      };
    }

    return {
      stations: [],
      isOfflineCache: true,
      lastUpdated: null,
    };
  }
}
