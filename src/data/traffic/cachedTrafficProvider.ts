import type { TrafficFactor, TrafficLevel } from '@/domain/models/transit';
import { RecifeTrafficHeuristicProvider } from '@/domain/tracking/trafficHeuristic';
import type { TrafficFactorProvider, TrafficQueryContext } from '@/domain/tracking/types';

interface CacheEntry {
  value: TrafficFactor;
  expiresAtMs: number;
}

export interface CachedTrafficProviderOptions {
  apiKey?: string;
  apiUrl?: string;
  ttlMs?: number;
  fetchFn?: typeof fetch;
  fallback?: TrafficFactorProvider;
  nowMs?: () => number;
}

const DEFAULT_TTL_MS = 2 * 60 * 1000;

function labelForLevel(level: TrafficLevel): string {
  if (level === 'intense') return 'Trânsito intenso';
  if (level === 'moderate') return 'Trânsito moderado';
  return 'Trânsito fluido';
}

function normalizeLevel(raw: unknown, delaySeconds: number): TrafficLevel {
  if (raw === 'fluid' || raw === 'moderate' || raw === 'intense') {
    return raw;
  }
  if (delaySeconds >= 240) return 'intense';
  if (delaySeconds > 0) return 'moderate';
  return 'fluid';
}

export class CachedTrafficProvider implements TrafficFactorProvider {
  private readonly apiKey: string;
  private readonly apiUrl: string;
  private readonly ttlMs: number;
  private readonly fetchFn: typeof fetch;
  private readonly fallback: TrafficFactorProvider;
  private readonly nowMs: () => number;
  private readonly cache = new Map<string, CacheEntry>();

  constructor(options: CachedTrafficProviderOptions = {}) {
    this.apiKey = (options.apiKey ?? process.env.EXPO_PUBLIC_TRAFFIC_API_KEY ?? '').trim();
    this.apiUrl = (options.apiUrl ?? process.env.EXPO_PUBLIC_TRAFFIC_API_URL ?? '').trim();
    this.ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
    this.fetchFn = options.fetchFn ?? fetch;
    this.fallback = options.fallback ?? new RecifeTrafficHeuristicProvider();
    this.nowMs = options.nowMs ?? (() => Date.now());
  }

  private cacheKey(context: TrafficQueryContext): string {
    const lat = context.lat !== undefined ? context.lat.toFixed(2) : 'rmr';
    const lon = context.lon !== undefined ? context.lon.toFixed(2) : 'rmr';
    return `${lat}:${lon}`;
  }

  async getTrafficFactor(context: TrafficQueryContext): Promise<TrafficFactor> {
    if (!this.apiKey || !this.apiUrl) {
      return this.fallback.getTrafficFactor(context);
    }

    const key = this.cacheKey(context);
    const currentMs = this.nowMs();
    const cached = this.cache.get(key);
    if (cached && cached.expiresAtMs > currentMs) {
      return cached.value;
    }

    try {
      const url = new URL(this.apiUrl);
      if (context.lat !== undefined) url.searchParams.set('lat', String(context.lat));
      if (context.lon !== undefined) url.searchParams.set('lon', String(context.lon));

      const response = await this.fetchFn(url.toString(), {
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'x-api-key': this.apiKey,
        },
      });

      if (!response.ok) {
        return this.fallback.getTrafficFactor(context);
      }

      const payload = (await response.json()) as {
        factor?: number;
        delaySeconds?: number;
        level?: unknown;
      };

      const delaySeconds =
        typeof payload.delaySeconds === 'number' && Number.isFinite(payload.delaySeconds)
          ? Math.max(0, Math.round(payload.delaySeconds))
          : 0;
      const factor =
        typeof payload.factor === 'number' && Number.isFinite(payload.factor)
          ? Math.max(1, payload.factor)
          : 1 + delaySeconds / 1000;
      const level = normalizeLevel(payload.level, delaySeconds);

      const result: TrafficFactor = {
        level,
        factor,
        delaySeconds,
        source: 'external_api',
        label: labelForLevel(level),
      };

      this.cache.set(key, {
        value: result,
        expiresAtMs: currentMs + this.ttlMs,
      });

      return result;
    } catch {
      return this.fallback.getTrafficFactor(context);
    }
  }
}
