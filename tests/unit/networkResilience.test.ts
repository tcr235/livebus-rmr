import type { TransitRepository } from '@/data/db/transitRepository';
import { HybridGeocodingProvider } from '@/data/geocoding/hybridGeocodingProvider';
import {
  abortableSleep,
  computeBackoffDelayMs,
  createAbortError,
  fetchJsonWithResilience,
  HttpStatusError,
  HttpTimeoutError,
  LruTtlCache,
  parseRetryAfterMs,
} from '@/data/http';
import { CityBikesBikePeProvider, type PreferenceStore } from '@/data/micromobility/bikePeProvider';
import { GbfsScooterProvider } from '@/data/micromobility/scooterProvider';
import { OsrmBikeRouteProvider } from '@/data/routing/bikeRouteProvider';
import { OsrmFootWalkingRouteProvider } from '@/data/routing/walkingRouteProvider';
import { CachedTrafficProvider } from '@/data/traffic/cachedTrafficProvider';

function makeResponse(
  status: number,
  body: unknown,
  headers?: Record<string, string>
): Response {
  const normalized = new Map<string, string>();
  if (headers) {
    for (const [k, v] of Object.entries(headers)) {
      normalized.set(k.toLowerCase(), v);
    }
  }
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (name: string) => normalized.get(name.toLowerCase()) ?? null,
    },
    json: async () => body,
  } as unknown as Response;
}

function makeAbortAwareHangingFetch(seenSignals: AbortSignal[]): typeof fetch {
  return jest.fn((_url: string, init?: RequestInit) => {
    const signal = init?.signal;
    return new Promise<Response>((_resolve, reject) => {
      if (!signal) {
        return;
      }
      seenSignals.push(signal);
      if (signal.aborted) {
        reject(createAbortError());
        return;
      }
      signal.addEventListener('abort', () => reject(createAbortError()), { once: true });
    });
  }) as unknown as typeof fetch;
}

function createMemoryPrefStore(): PreferenceStore {
  const map = new Map<string, string>();
  return {
    getPreference: async (k) => map.get(k) ?? null,
    setPreference: async (k, v) => {
      map.set(k, v);
    },
  };
}

function createMinimalTransitRepoStub(): TransitRepository {
  return {
    searchStopsAndRoutes: async () => [],
    getStopsInBoundingBox: async () => [
      {
        stopId: 'stop-derby',
        stopCode: '1234',
        stopName: 'Praça do Derby',
        stopLat: -8.0546,
        stopLon: -34.899,
        locationType: 0,
        parentStation: null,
        stopCategory: 'stop',
      },
    ],
  } as unknown as TransitRepository;
}

describe('LruTtlCache', () => {
  it('respeita TTL, promove itens no get e evicta o menos recentemente usado', () => {
    let now = 1_000;
    const cache = new LruTtlCache<string, string>({
      maxEntries: 2,
      ttlMs: 100,
      nowFn: () => now,
    });

    cache.set('a', 'A');
    cache.set('b', 'B');
    expect(cache.size).toBe(2);

    // Acessa 'a' para torná-lo MRU; 'b' vira LRU
    expect(cache.get('a')).toBe('A');

    cache.set('c', 'C');
    expect(cache.size).toBe(2);
    expect(cache.has('b')).toBe(false);
    expect(cache.get('a')).toBe('A');
    expect(cache.get('c')).toBe('C');

    // Avança além do TTL -> ambos expiram
    now += 101;
    expect(cache.get('a')).toBeUndefined();
    expect(cache.has('c')).toBe(false);
    expect(cache.size).toBe(0);
  });

  it('atualiza chave existente sem exceder capacidade e poda expirados antes de evictar válidos', () => {
    let now = 10_000;
    const cache = new LruTtlCache<string, number>({
      maxEntries: 2,
      ttlMs: 500,
      nowFn: () => now,
    });

    cache.set('short', 1, 50);
    cache.set('long', 2, 500);
    // Atualiza valor da chave existente 'long'
    cache.set('long', 20, 500);
    expect(cache.size).toBe(2);
    expect(cache.get('long')).toBe(20);

    // 'short' expira; inserir 'fresh' deve podar 'short' e preservar 'long'
    now += 60;
    cache.set('fresh', 3, 500);
    expect(cache.size).toBe(2);
    expect(cache.has('short')).toBe(false);
    expect(cache.get('long')).toBe(20);
    expect(cache.get('fresh')).toBe(3);
  });
});

describe('fetchJsonWithResilience', () => {
  it('faz parse de Retry-After em segundos e data HTTP', () => {
    const now = Date.UTC(2026, 11, 23, 20, 0, 0);
    const secHeaders = { get: (name: string) => (name.toLowerCase() === 'retry-after' ? '3' : null) };
    expect(parseRetryAfterMs(secHeaders, now)).toBe(3000);

    const futureDate = new Date(now + 2000).toUTCString();
    const dateHeaders = {
      get: (name: string) => (name.toLowerCase() === 'retry-after' ? futureDate : null),
    };
    expect(parseRetryAfterMs(dateHeaders, now)).toBe(2000);

    expect(parseRetryAfterMs({ get: () => 'invalid' }, now)).toBeNull();
    expect(parseRetryAfterMs(undefined, now)).toBeNull();
  });

  it('calcula backoff exponencial com jitter limitado e prioriza Retry-After', () => {
    expect(
      computeBackoffDelayMs(0, {
        baseDelayMs: 200,
        maxDelayMs: 1500,
        jitterRatio: 0.2,
        randomFn: () => 0.5,
      })
    ).toBe(220);
    expect(
      computeBackoffDelayMs(1, {
        baseDelayMs: 200,
        maxDelayMs: 1500,
        jitterRatio: 0.2,
        randomFn: () => 0.5,
      })
    ).toBe(440);
    expect(
      computeBackoffDelayMs(0, {
        baseDelayMs: 200,
        maxDelayMs: 500,
        jitterRatio: 0.2,
        retryAfterMs: 3000,
      })
    ).toBe(500);
  });

  it('recupera de HTTP 429 com backoff exponencial crescente e respeita Retry-After', async () => {
    const delays: number[] = [];
    const fetch429 = jest
      .fn()
      .mockResolvedValueOnce(makeResponse(429, { error: 'rate limit' }))
      .mockResolvedValueOnce(makeResponse(429, { error: 'rate limit' }))
      .mockResolvedValueOnce(makeResponse(200, { ok: true }));

    const result = await fetchJsonWithResilience<{ ok: boolean }>('https://api.test/data', {
      fetchFn: fetch429 as unknown as typeof fetch,
      maxRetries: 2,
      baseDelayMs: 100,
      maxDelayMs: 1000,
      jitterRatio: 0.2,
      randomFn: () => 0,
      sleepFn: async (ms) => {
        delays.push(ms);
      },
    });

    expect(result).toEqual({ ok: true });
    expect(fetch429).toHaveBeenCalledTimes(3);
    expect(delays).toEqual([100, 200]);

    const retryAfterDelays: number[] = [];
    const fetchRetryAfter = jest
      .fn()
      .mockResolvedValueOnce(makeResponse(429, {}, { 'Retry-After': '1' }))
      .mockResolvedValueOnce(makeResponse(200, { value: 42 }));

    const res2 = await fetchJsonWithResilience<{ value: number }>('https://api.test/ra', {
      fetchFn: fetchRetryAfter as unknown as typeof fetch,
      maxRetries: 1,
      baseDelayMs: 100,
      maxDelayMs: 800,
      sleepFn: async (ms) => {
        retryAfterDelays.push(ms);
      },
    });

    expect(res2).toEqual({ value: 42 });
    expect(retryAfterDelays).toEqual([800]);
  });

  it('lança HttpStatusError após esgotar retries em 429, faz retry em 503 e falha rápido em 404', async () => {
    const always429 = jest.fn(async () => makeResponse(429, {}));
    await expect(
      fetchJsonWithResilience('https://api.test/429', {
        fetchFn: always429 as unknown as typeof fetch,
        maxRetries: 2,
        sleepFn: async () => undefined,
      })
    ).rejects.toMatchObject({ name: 'HttpStatusError', status: 429 });
    expect(always429).toHaveBeenCalledTimes(3);

    const flaky503 = jest
      .fn()
      .mockResolvedValueOnce(makeResponse(503, {}))
      .mockResolvedValueOnce(makeResponse(200, { recovered: true }));
    const res503 = await fetchJsonWithResilience<{ recovered: boolean }>('https://api.test/503', {
      fetchFn: flaky503 as unknown as typeof fetch,
      maxRetries: 1,
      sleepFn: async () => undefined,
    });
    expect(res503).toEqual({ recovered: true });
    expect(flaky503).toHaveBeenCalledTimes(2);

    const notFound404 = jest.fn(async () => makeResponse(404, {}));
    await expect(
      fetchJsonWithResilience('https://api.test/404', {
        fetchFn: notFound404 as unknown as typeof fetch,
        maxRetries: 2,
        sleepFn: async () => undefined,
      })
    ).rejects.toBeInstanceOf(HttpStatusError);
    expect(notFound404).toHaveBeenCalledTimes(1);
  });

  it('aborta via AbortController no timeout explícito e lança HttpTimeoutError', async () => {
    const seenSignals: AbortSignal[] = [];
    const hangingFetch = makeAbortAwareHangingFetch(seenSignals);

    await expect(
      fetchJsonWithResilience('https://api.test/slow', {
        fetchFn: hangingFetch,
        timeoutMs: 35,
        maxRetries: 1,
      })
    ).rejects.toBeInstanceOf(HttpTimeoutError);

    expect(seenSignals).toHaveLength(1);
    expect(seenSignals[0]?.aborted).toBe(true);
  });

  it('respeita AbortSignal externo antes da chamada, em voo e durante backoff de HTTP 429', async () => {
    // 1. Já abortado
    const preAborted = new AbortController();
    preAborted.abort();
    const fetchNever = jest.fn();
    await expect(
      fetchJsonWithResilience('https://api.test/pre', {
        fetchFn: fetchNever as unknown as typeof fetch,
        signal: preAborted.signal,
      })
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchNever).not.toHaveBeenCalled();

    // 2. Abortado em voo
    const inFlightController = new AbortController();
    const seenSignals: AbortSignal[] = [];
    const hangingFetch = makeAbortAwareHangingFetch(seenSignals);
    const inFlightPromise = fetchJsonWithResilience('https://api.test/inflight', {
      fetchFn: hangingFetch,
      timeoutMs: 5000,
      maxRetries: 2,
      signal: inFlightController.signal,
    });
    inFlightController.abort();
    await expect(inFlightPromise).rejects.toMatchObject({ name: 'AbortError' });
    expect(seenSignals[0]?.aborted).toBe(true);

    // 3. Abortado durante sono de backoff após 429
    const backoffController = new AbortController();
    const fetch429Once = jest.fn(async () => makeResponse(429, {}));
    const backoffPromise = fetchJsonWithResilience('https://api.test/backoff-abort', {
      fetchFn: fetch429Once as unknown as typeof fetch,
      maxRetries: 2,
      baseDelayMs: 5000,
      maxDelayMs: 5000,
      signal: backoffController.signal,
      sleepFn: async (ms, signal) => {
        setTimeout(() => backoffController.abort(), 15);
        await abortableSleep(ms, signal);
      },
    });
    await expect(backoffPromise).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetch429Once).toHaveBeenCalledTimes(1);
  });

  it('falha rápido quando offline (TypeError) sem tempestade de retries', async () => {
    const offlineFetch = jest.fn(async () => {
      throw new TypeError('Network request failed');
    });

    await expect(
      fetchJsonWithResilience('https://api.test/offline', {
        fetchFn: offlineFetch as unknown as typeof fetch,
        maxRetries: 2,
        sleepFn: async () => undefined,
      })
    ).rejects.toThrow('Network request failed');

    expect(offlineFetch).toHaveBeenCalledTimes(1);
  });
});

describe('Resiliência integrada nos provedores de src/data/', () => {
  const noSleep = { sleepFn: async () => undefined };

  it('CachedTrafficProvider: recupera de 429, cai em heurística no timeout/offline e aplica LRU', async () => {
    const now = new Date('2026-12-07T10:30:00.000Z');
    const fetch429ThenOk = jest
      .fn()
      .mockResolvedValueOnce(makeResponse(429, {}))
      .mockResolvedValueOnce(makeResponse(200, { level: 'moderate', factor: 1.2, delaySeconds: 120 }))
      .mockResolvedValueOnce(makeResponse(200, { level: 'fluid', factor: 1.0, delaySeconds: 0 }))
      .mockResolvedValueOnce(makeResponse(200, { level: 'intense', factor: 1.4, delaySeconds: 300 }))
      .mockResolvedValueOnce(makeResponse(200, { level: 'moderate', factor: 1.2, delaySeconds: 120 }));

    const traffic = new CachedTrafficProvider({
      apiKey: 'k',
      apiUrl: 'https://traffic.test/v1',
      maxCacheEntries: 2,
      ttlMs: 120_000,
      retryOptions: noSleep,
      fetchFn: fetch429ThenOk as unknown as typeof fetch,
    });

    const p1 = await traffic.getTrafficFactor({ lat: -8.01, lon: -34.81, now });
    expect(p1.source).toBe('external_api');
    expect(fetch429ThenOk).toHaveBeenCalledTimes(2);

    await traffic.getTrafficFactor({ lat: -8.05, lon: -34.85, now }); // p2
    await traffic.getTrafficFactor({ lat: -8.01, lon: -34.81, now }); // promove p1 (cache hit)
    await traffic.getTrafficFactor({ lat: -8.09, lon: -34.89, now }); // p3 evicta p2
    expect(fetch429ThenOk).toHaveBeenCalledTimes(4);

    // p1 ainda está em cache (sem fetch); p2 foi evictado (novo fetch)
    await traffic.getTrafficFactor({ lat: -8.01, lon: -34.81, now });
    expect(fetch429ThenOk).toHaveBeenCalledTimes(4);
    await traffic.getTrafficFactor({ lat: -8.05, lon: -34.85, now });
    expect(fetch429ThenOk).toHaveBeenCalledTimes(5);

    // Timeout -> heurística
    const seenSignals: AbortSignal[] = [];
    const timeoutTraffic = new CachedTrafficProvider({
      apiKey: 'k',
      apiUrl: 'https://traffic.test/v1',
      timeoutMs: 30,
      retryOptions: noSleep,
      fetchFn: makeAbortAwareHangingFetch(seenSignals),
    });
    const tRes = await timeoutTraffic.getTrafficFactor({ lat: -8.05, lon: -34.89, now });
    expect(tRes.source).toBe('heuristic');
    expect(seenSignals[0]?.aborted).toBe(true);

    // Offline -> heurística imediata (1 chamada)
    const offlineFetch = jest.fn(async () => {
      throw new TypeError('Network request failed');
    });
    const offlineTraffic = new CachedTrafficProvider({
      apiKey: 'k',
      apiUrl: 'https://traffic.test/v1',
      retryOptions: noSleep,
      fetchFn: offlineFetch as unknown as typeof fetch,
    });
    const oRes = await offlineTraffic.getTrafficFactor({ lat: -8.05, lon: -34.89, now });
    expect(oRes.source).toBe('heuristic');
    expect(offlineFetch).toHaveBeenCalledTimes(1);
  });

  it('OsrmFootWalkingRouteProvider e OsrmBikeRouteProvider: 429 retry, timeout/offline fallback e LRU', async () => {
    const okRoute = {
      routes: [
        {
          distance: 650,
          duration: 420,
          geometry: {
            coordinates: [
              [-34.899, -8.054],
              [-34.895, -8.051],
            ],
          },
        },
      ],
    };

    const a = { lat: -8.054, lon: -34.899 };
    const b = { lat: -8.051, lon: -34.895 };
    const c = { lat: -8.048, lon: -34.892 };
    const d = { lat: -8.045, lon: -34.889 };

    // Walk
    const walkFetch = jest
      .fn()
      .mockResolvedValueOnce(makeResponse(429, {}))
      .mockResolvedValueOnce(makeResponse(200, okRoute))
      .mockResolvedValueOnce(makeResponse(200, okRoute))
      .mockResolvedValueOnce(makeResponse(200, okRoute))
      .mockResolvedValueOnce(makeResponse(200, okRoute));
    const walkProvider = new OsrmFootWalkingRouteProvider({
      maxCacheEntries: 2,
      retryOptions: noSleep,
      fetchFn: walkFetch as unknown as typeof fetch,
    });

    expect((await walkProvider.getWalkingRoute(a, b)).isExactFootRoute).toBe(true);
    expect(walkFetch).toHaveBeenCalledTimes(2);
    await walkProvider.getWalkingRoute(a, c);
    await walkProvider.getWalkingRoute(a, b); // promove a->b
    await walkProvider.getWalkingRoute(a, d); // evicta a->c
    expect(walkFetch).toHaveBeenCalledTimes(4);
    await walkProvider.getWalkingRoute(a, b); // hit
    expect(walkFetch).toHaveBeenCalledTimes(4);
    await walkProvider.getWalkingRoute(a, c); // miss
    expect(walkFetch).toHaveBeenCalledTimes(5);

    const walkTimeoutSignals: AbortSignal[] = [];
    const walkTimeout = new OsrmFootWalkingRouteProvider({
      timeoutMs: 30,
      retryOptions: noSleep,
      fetchFn: makeAbortAwareHangingFetch(walkTimeoutSignals),
    });
    expect((await walkTimeout.getWalkingRoute(a, b)).isExactFootRoute).toBe(false);
    expect(walkTimeoutSignals[0]?.aborted).toBe(true);

    // Bike
    const bikeFetch = jest
      .fn()
      .mockResolvedValueOnce(makeResponse(429, {}))
      .mockResolvedValueOnce(makeResponse(200, okRoute))
      .mockResolvedValueOnce(makeResponse(200, okRoute))
      .mockResolvedValueOnce(makeResponse(200, okRoute))
      .mockResolvedValueOnce(makeResponse(200, okRoute));
    const bikeProvider = new OsrmBikeRouteProvider({
      maxCacheEntries: 2,
      retryOptions: noSleep,
      fetchFn: bikeFetch as unknown as typeof fetch,
    });

    expect((await bikeProvider.getBikeRoute(a, b)).isExactBikeRoute).toBe(true);
    expect(bikeFetch).toHaveBeenCalledTimes(2);
    await bikeProvider.getBikeRoute(a, c);
    await bikeProvider.getBikeRoute(a, b); // promove a->b
    await bikeProvider.getBikeRoute(a, d); // evicta a->c
    expect(bikeFetch).toHaveBeenCalledTimes(4);
    await bikeProvider.getBikeRoute(a, b); // hit
    expect(bikeFetch).toHaveBeenCalledTimes(4);
    await bikeProvider.getBikeRoute(a, c); // miss
    expect(bikeFetch).toHaveBeenCalledTimes(5);

    const bikeOfflineFetch = jest.fn(async () => {
      throw new TypeError('Network request failed');
    });
    const bikeOffline = new OsrmBikeRouteProvider({
      retryOptions: noSleep,
      fetchFn: bikeOfflineFetch as unknown as typeof fetch,
    });
    expect((await bikeOffline.getBikeRoute(a, b)).isExactBikeRoute).toBe(false);
    expect(bikeOfflineFetch).toHaveBeenCalledTimes(1);
  });

  it('HybridGeocodingProvider: recupera de 429, faz fallback offline/timeout e usa cache LRU', async () => {
    const repo = createMinimalTransitRepoStub();
    let photonSearchHits = 0;

    const mockFetch = jest.fn(async (url: string) => {
      if (url.includes('photon.komoot.io/api/')) {
        photonSearchHits += 1;
        if (photonSearchHits === 1) {
          return makeResponse(429, {});
        }
        return makeResponse(200, {
          features: [
            {
              geometry: { coordinates: [-34.899, -8.054] },
              properties: {
                osm_id: photonSearchHits,
                name: 'Shopping Derby',
                street: 'Praça do Derby',
                district: 'Derby',
                city: 'Recife',
              },
            },
          ],
        });
      }
      if (url.includes('nominatim.openstreetmap.org/search')) {
        return makeResponse(200, []);
      }
      if (url.includes('photon.komoot.io/reverse')) {
        return makeResponse(200, {
          features: [
            {
              properties: {
                street: 'Rua do Sol',
                housenumber: '100',
                district: 'Santo Antônio',
                city: 'Recife',
              },
            },
          ],
        });
      }
      return makeResponse(404, {});
    }) as unknown as typeof fetch;

    const geo = new HybridGeocodingProvider(repo, {
      fetchFn: mockFetch,
      maxCacheEntries: 2,
      cacheTtlMs: 60_000,
      retryOptions: noSleep,
    });

    const first = await geo.search('Shopping Derby', 5);
    expect(first[0]?.label).toBe('Shopping Derby');
    expect(photonSearchHits).toBe(2);

    // Segunda busca igual deve atingir cache LRU sem novas chamadas ao Photon
    const second = await geo.search('Shopping Derby', 5);
    expect(second[0]?.label).toBe('Shopping Derby');
    expect(photonSearchHits).toBe(2);

    // Reverse geocode também usa cache LRU
    const rev1 = await geo.reverseGeocode(-8.06, -34.88);
    const rev2 = await geo.reverseGeocode(-8.06, -34.88);
    expect(rev1.label).toBe('Rua do Sol, 100');
    expect(rev2).toEqual(rev1);
    const reverseCalls = (mockFetch as jest.Mock).mock.calls.filter(([u]) =>
      String(u).includes('/reverse')
    );
    expect(reverseCalls).toHaveLength(1);

    // Timeout no reverse -> fallback offline para parada próxima (sem cachear map_pin)
    const seenSignals: AbortSignal[] = [];
    const geoTimeout = new HybridGeocodingProvider(repo, {
      fetchFn: makeAbortAwareHangingFetch(seenSignals),
      timeoutMs: 30,
      retryOptions: noSleep,
    });
    const revOffline = await geoTimeout.reverseGeocode(-8.0546, -34.899);
    expect(revOffline.source).toBe('map_pin');
    expect(revOffline.label).toMatch(/Próximo a/i);
    expect(seenSignals.every((s) => s.aborted)).toBe(true);
  });

  it('CityBikesBikePeProvider e GbfsScooterProvider: 429 retry e fallback offline/timeout', async () => {
    const prefStore = createMemoryPrefStore();

    const bikeFetch = jest
      .fn()
      .mockResolvedValueOnce(makeResponse(429, {}))
      .mockResolvedValueOnce(
        makeResponse(200, {
          network: {
            stations: [
              {
                id: 'bk-429',
                name: 'Cais do Sertão',
                latitude: -8.06,
                longitude: -34.87,
                free_bikes: 5,
                empty_slots: 7,
              },
            ],
          },
        })
      );

    const bikeProvider = new CityBikesBikePeProvider({
      preferenceStore: prefStore,
      fetchFn: bikeFetch as unknown as typeof fetch,
      retryOptions: noSleep,
    });
    const online = await bikeProvider.getStations();
    expect(online.isOfflineCache).toBe(false);
    expect(online.stations[0]?.name).toBe('Cais do Sertão');
    expect(bikeFetch).toHaveBeenCalledTimes(2);

    // Timeout sem abort externo -> cai para cache persistido offline
    const seenSignals: AbortSignal[] = [];
    const timeoutBike = new CityBikesBikePeProvider({
      preferenceStore: prefStore,
      timeoutMs: 30,
      retryOptions: noSleep,
      fetchFn: makeAbortAwareHangingFetch(seenSignals),
    });
    const fallbackBike = await timeoutBike.getStations();
    expect(fallbackBike.isOfflineCache).toBe(true);
    expect(fallbackBike.stations[0]?.name).toBe('Cais do Sertão');
    expect(seenSignals.every((s) => s.aborted)).toBe(true);

    // Scooter recupera de HTTP 429 e mantém cache anterior quando offline
    const scooterFetch = jest
      .fn()
      .mockResolvedValueOnce(makeResponse(429, {}))
      .mockResolvedValueOnce(
        makeResponse(200, {
          data: {
            bikes: [{ bike_id: 'sc-429', lat: -8.055, lon: -34.89, battery_percentage: 90 }],
          },
        })
      )
      .mockRejectedValueOnce(new TypeError('Network request failed'));

    let fakeNow = 100_000;
    const scooterProvider = new GbfsScooterProvider({
      gbfsUrl: 'https://gbfs.test/free_bike_status.json',
      ttlMs: 10_000,
      nowFn: () => fakeNow,
      retryOptions: noSleep,
      fetchFn: scooterFetch as unknown as typeof fetch,
    });

    const scootersOnline = await scooterProvider.getScooters();
    expect(scootersOnline).toHaveLength(1);
    expect(scootersOnline[0]?.id).toBe('sc-429');
    expect(scooterFetch).toHaveBeenCalledTimes(2);

    fakeNow += 20_000;
    const scootersOfflineFallback = await scooterProvider.getScooters();
    expect(scootersOfflineFallback).toHaveLength(1);
    expect(scootersOfflineFallback[0]?.id).toBe('sc-429');
    expect(scooterFetch).toHaveBeenCalledTimes(3);
  });
});
