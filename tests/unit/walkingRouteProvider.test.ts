import {
  enrichItineraryWalkLegs,
  OsrmFootWalkingRouteProvider,
} from '@/data/routing/walkingRouteProvider';
import { buildItineraryWalkGeoJson } from '@/domain/geo/routeGeoJson';
import type { Stop } from '@/domain/models/transit';
import type { PlannedItinerary } from '@/domain/routing/types';

function makeStop(id: string, name: string, lat: number, lon: number): Stop {
  return {
    stopId: id,
    stopCode: id,
    stopName: name,
    stopLat: lat,
    stopLon: lon,
    locationType: 0,
    parentStation: null,
    stopCategory: 'stop',
  };
}

describe('OsrmFootWalkingRouteProvider e enrichItineraryWalkLegs', () => {
  it('faz parse da geometria GeoJSON do routed-foot, aplica cache TTL em memória e cai em fallback offline', async () => {
    let fakeNow = 1_000_000;
    const mockFetch = jest.fn(async (url: string) => {
      expect(url).toContain('https://routing.openstreetmap.de/routed-foot/route/v1/foot/');
      expect(url).toContain('overview=full&geometries=geojson');
      return {
        ok: true,
        json: async () => ({
          code: 'Ok',
          routes: [
            {
              distance: 418.7,
              duration: 312.2,
              geometry: {
                type: 'LineString',
                coordinates: [
                  [-34.899, -8.054],
                  [-34.8982, -8.0541],
                  [-34.8975, -8.0548],
                ],
              },
            },
          ],
        }),
      };
    }) as unknown as typeof fetch;

    const provider = new OsrmFootWalkingRouteProvider({
      fetchFn: mockFetch,
      nowFn: () => fakeNow,
      ttlMs: 15 * 60 * 1000,
    });

    const from = { lat: -8.054, lon: -34.899 };
    const to = { lat: -8.0548, lon: -34.8975 };

    const first = await provider.getWalkingRoute(from, to);
    expect(first.isExactFootRoute).toBe(true);
    expect(first.distanceMeters).toBe(419);
    expect(first.durationSeconds).toBe(312);
    expect(first.geometry).toEqual([
      { lat: -8.054, lon: -34.899 },
      { lat: -8.0541, lon: -34.8982 },
      { lat: -8.0548, lon: -34.8975 },
    ]);

    // Hit no cache dentro dos 15 min -> fetch NÃO é chamado novamente
    fakeNow += 5 * 60 * 1000;
    const cached = await provider.getWalkingRoute(from, to);
    expect(cached).toEqual(first);
    expect(mockFetch).toHaveBeenCalledTimes(1);

    // Offline / erro HTTP -> fallback para linha reta sem lançar exceção
    const offlineProvider = new OsrmFootWalkingRouteProvider({
      fetchFn: jest.fn(async () => {
        throw new Error('network error');
      }) as unknown as typeof fetch,
    });
    const offline = await offlineProvider.getWalkingRoute(from, to);
    expect(offline.isExactFootRoute).toBe(false);
    expect(offline.geometry).toEqual([from, to]);
    expect(offline.distanceMeters).toBeGreaterThan(100);
  });

  it('enriquece todos os trechos a pé externos (ignorando TI interno) e atualiza GeoJSON do mapa', async () => {
    const provider = new OsrmFootWalkingRouteProvider({
      fetchFn: jest.fn(async () => ({
        ok: true,
        json: async () => ({
          code: 'Ok',
          routes: [
            {
              distance: 500,
              duration: 360,
              geometry: {
                type: 'LineString',
                coordinates: [
                  [-34.85, -7.96],
                  [-34.851, -7.9605],
                  [-34.852, -7.961],
                ],
              },
            },
          ],
        }),
      })) as unknown as typeof fetch,
    });

    const stopA = makeStop('SA', 'Parada A', -7.961, -34.852);
    const stopB = makeStop('SB', 'TI Centro', -8.05, -34.88);

    const baseItinerary: PlannedItinerary = {
      id: 'it-walk-enrich',
      legs: [
        {
          kind: 'walk',
          fromLabel: 'Origem',
          toLabel: 'Parada A',
          fromLat: -7.96,
          fromLon: -34.85,
          toLat: -7.961,
          toLon: -34.852,
          distanceMeters: 280,
          durationSeconds: 224,
          isTransfer: false,
        },
        {
          kind: 'bus',
          routeId: 'R1',
          routeShortName: '101',
          routeLongName: 'Linha 101',
          tripId: 'T1',
          directionId: 0,
          directionTag: 'Ida',
          tripHeadsign: 'TI Centro',
          shapeId: null,
          boardStop: stopA,
          alightStop: stopB,
          boardSeconds: 36000,
          alightSeconds: 37200,
          boardTime: '10:00',
          alightTime: '10:20',
          durationSeconds: 1200,
          stopCount: 4,
          geometry: [],
        },
        {
          kind: 'walk',
          fromLabel: 'TI Centro',
          toLabel: 'TI Centro Plat B',
          fromLat: -8.05,
          fromLon: -34.88,
          toLat: -8.0501,
          toLon: -34.8801,
          distanceMeters: 0,
          durationSeconds: 120,
          isTransfer: true,
          isInsideTi: true,
        },
        {
          kind: 'walk',
          fromLabel: 'Parada Final',
          toLabel: 'Destino',
          fromLat: -8.06,
          fromLon: -34.89,
          toLat: -8.062,
          toLon: -34.892,
          distanceMeters: 300,
          durationSeconds: 240,
          isTransfer: false,
        },
      ],
      totalDurationSeconds: 1784,
      totalWalkMeters: 580,
      totalWalkSeconds: 464,
      busCount: 1,
      transfersCount: 1,
      departureSeconds: 35776,
      arrivalSeconds: 37560,
      departureTime: '09:56',
      arrivalTime: '10:26',
      fareInfo: {
        kind: 'physical_ti',
        fareCount: 1,
        isSingleFare: true,
        badgeLabel: '1 passagem · Integração TI',
        badgeTone: 'success',
        note: null,
      },
      scoreSeconds: 1900,
      highlights: [],
    };

    const enriched = await enrichItineraryWalkLegs(baseItinerary, provider);
    expect(enriched.totalWalkMeters).toBe(1000);
    expect(enriched.totalWalkSeconds).toBe(720);
    expect(enriched.totalDurationSeconds).toBe(2040);

    const geoJson = buildItineraryWalkGeoJson(enriched);
    expect(geoJson?.features).toHaveLength(3);
    expect(geoJson?.features[0]?.geometry.coordinates).toHaveLength(3);
  });
});
