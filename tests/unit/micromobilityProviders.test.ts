import { CityBikesBikePeProvider, type PreferenceStore } from '@/data/micromobility/bikePeProvider';
import { GbfsScooterProvider } from '@/data/micromobility/scooterProvider';
import { OsrmBikeRouteProvider } from '@/data/routing/bikeRouteProvider';

function createMemoryPrefStore(): PreferenceStore {
  const map = new Map<string, string>();
  return {
    getPreference: async (k) => map.get(k) ?? null,
    setPreference: async (k, v) => {
      map.set(k, v);
    },
  };
}

describe('Providers de Micromobilidade (Bike PE, GBFS Scooters e OSRM Bike)', () => {
  it('CityBikesBikePeProvider faz parse de estações, usa cache TTL em memória e cai para cache persistido offline', async () => {
    let fakeNow = 5_000_000;
    const prefStore = createMemoryPrefStore();

    const fetchOnline = jest.fn(async (url: string) => {
      expect(url).toContain('api.citybikes.es/v2/networks/bike-pe');
      return {
        ok: true,
        json: async () => ({
          network: {
            stations: [
              {
                id: 'bk-1',
                name: 'Praça do Derby',
                latitude: -8.0546,
                longitude: -34.899,
                free_bikes: 7,
                empty_slots: 5,
                timestamp: '2026-12-06T12:00:00Z',
                extra: { address: 'Praça do Derby, s/n' },
              },
            ],
          },
        }),
      };
    }) as unknown as typeof fetch;

    const provider = new CityBikesBikePeProvider({
      preferenceStore: prefStore,
      fetchFn: fetchOnline,
      nowFn: () => fakeNow,
      ttlMs: 60_000,
    });

    const online = await provider.getStations();
    expect(online.isOfflineCache).toBe(false);
    expect(online.stations).toHaveLength(1);
    expect(online.stations[0]!.freeBikes).toBe(7);
    expect(online.stations[0]!.isRealtime).toBe(true);

    // Hit em memória antes de expirar 60s
    fakeNow += 30_000;
    const cached = await provider.getStations();
    expect(cached.stations).toHaveLength(1);
    expect(fetchOnline).toHaveBeenCalledTimes(1);

    // Offline após reinício (nova instância sem memória cache) lê o cache SQLite persistido
    const offlineProvider = new CityBikesBikePeProvider({
      preferenceStore: prefStore,
      fetchFn: jest.fn(async () => {
        throw new Error('offline');
      }) as unknown as typeof fetch,
      nowFn: () => fakeNow + 120_000,
    });
    const offline = await offlineProvider.getStations();
    expect(offline.isOfflineCache).toBe(true);
    expect(offline.stations).toHaveLength(1);
    expect(offline.stations[0]!.isRealtime).toBe(false);
    expect(offline.stations[0]!.name).toBe('Praça do Derby');
  });

  it('CityBikesBikePeProvider faz fallback para GBFS oficial quando CityBikes falha', async () => {
    const mockFetch = jest.fn(async (url: string) => {
      if (url.includes('citybikes.es')) {
        throw new Error('citybikes down');
      }
      if (url.includes('station_information')) {
        return {
          ok: true,
          json: async () => ({
            data: {
              stations: [
                { station_id: 'g1', name: 'Marco Zero', lat: -8.063, lon: -34.871, address: 'Av. Alfredo Lisboa' },
              ],
            },
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          data: {
            stations: [
              { station_id: 'g1', num_bikes_available: 4, num_docks_available: 8, last_reported: 1733500000 },
            ],
          },
        }),
      };
    }) as unknown as typeof fetch;

    const provider = new CityBikesBikePeProvider({ fetchFn: mockFetch });
    const res = await provider.getStations();
    expect(res.isOfflineCache).toBe(false);
    expect(res.stations[0]!.name).toBe('Marco Zero');
    expect(res.stations[0]!.freeBikes).toBe(4);
    expect(res.stations[0]!.emptySlots).toBe(8);
  });

  it('GbfsScooterProvider permanece desabilitado sem URL e faz parse honesto quando GBFS é configurado', async () => {
    const disabled = new GbfsScooterProvider({ gbfsUrl: '' });
    expect(disabled.isConfigured()).toBe(false);
    expect(await disabled.getScooters()).toEqual([]);

    const configured = new GbfsScooterProvider({
      gbfsUrl: 'https://gbfs.exemplo.pe/free_bike_status.json',
      providerName: 'Patinete RMR',
      fetchFn: jest.fn(async () => ({
        ok: true,
        json: async () => ({
          data: {
            bikes: [
              { bike_id: 'sc-ok', lat: -8.055, lon: -34.89, battery_percentage: 82, is_reserved: false, is_disabled: false },
              { bike_id: 'sc-res', lat: -8.056, lon: -34.891, is_reserved: true },
              { bike_id: 'sc-out', lat: -23.55, lon: -46.63 },
            ],
          },
        }),
      })) as unknown as typeof fetch,
    });
    expect(configured.isConfigured()).toBe(true);
    const vehicles = await configured.getScooters();
    expect(vehicles).toHaveLength(1);
    expect(vehicles[0]!.id).toBe('sc-ok');
    expect(vehicles[0]!.batteryPercent).toBe(82);
  });

  it('OsrmBikeRouteProvider parseia routed-bike GeoJSON, usa cache TTL e fallback offline', async () => {
    const fetchBike = jest.fn(async (url: string) => {
      expect(url).toContain('routing.openstreetmap.de/routed-bike/route/v1/bike/');
      return {
        ok: true,
        json: async () => ({
          routes: [
            {
              distance: 980,
              duration: 270,
              geometry: {
                coordinates: [
                  [-34.899, -8.054],
                  [-34.895, -8.052],
                  [-34.891, -8.05],
                ],
              },
            },
          ],
        }),
      };
    }) as unknown as typeof fetch;

    const provider = new OsrmBikeRouteProvider({ fetchFn: fetchBike });
    const from = { lat: -8.054, lon: -34.899 };
    const to = { lat: -8.05, lon: -34.891 };
    const res1 = await provider.getBikeRoute(from, to);
    expect(res1.isExactBikeRoute).toBe(true);
    expect(res1.distanceMeters).toBe(980);
    expect(res1.geometry).toHaveLength(3);

    const res2 = await provider.getBikeRoute(from, to);
    expect(res2).toEqual(res1);
    expect(fetchBike).toHaveBeenCalledTimes(1);

    const offline = new OsrmBikeRouteProvider({
      fetchFn: jest.fn(async () => {
        throw new Error('offline');
      }) as unknown as typeof fetch,
    });
    const fb = await offline.getBikeRoute(from, to);
    expect(fb.isExactBikeRoute).toBe(false);
    expect(fb.geometry).toEqual([from, to]);
  });
});
