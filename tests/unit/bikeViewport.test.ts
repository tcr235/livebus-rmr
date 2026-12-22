import {
  buildBikeStationsGeoJson,
  extractItineraryBikeStationIds,
} from '@/domain/geo/micromobilityGeoJson';
import {
  BIKE_STATIONS_MIN_ZOOM,
  shouldReloadViewport,
} from '@/domain/geo/viewport';
import type { BikeStation } from '@/domain/models/micromobility';
import type { PlannedItinerary } from '@/domain/routing/types';

const STATIONS: BikeStation[] = [
  {
    id: 'BK_DERBY',
    name: 'Praça do Derby',
    lat: -8.0545,
    lon: -34.8989,
    freeBikes: 6,
    emptySlots: 4,
    address: 'Derby',
    lastUpdated: 1,
    isRealtime: true,
  },
  {
    id: 'BK_OLINDA',
    name: 'Bairro Novo',
    lat: -7.9942,
    lon: -34.8415,
    freeBikes: 2,
    emptySlots: 8,
    address: 'Olinda',
    lastUpdated: 1,
    isRealtime: true,
  },
];

const DERBY_BBOX = {
  minLat: -8.065,
  maxLat: -8.045,
  minLon: -34.91,
  maxLon: -34.888,
};

describe('Zoom mínimo, viewport e exceção multimodal das estações Bike PE', () => {
  it('retorna FeatureCollection vazio abaixo de zoom 13.0 sem rota multimodal ativa', () => {
    expect(BIKE_STATIONS_MIN_ZOOM).toBe(13.0);
    const geo = buildBikeStationsGeoJson(STATIONS, true, {
      zoom: 12.9,
      viewportBbox: DERBY_BBOX,
    });
    expect(geo.features).toHaveLength(0);
  });

  it('filtra apenas estações dentro do viewport quando zoom >= 13.0', () => {
    const geo = buildBikeStationsGeoJson(STATIONS, true, {
      zoom: 13.2,
      viewportBbox: DERBY_BBOX,
    });
    expect(geo.features.map((f) => f.properties?.stationId)).toEqual(['BK_DERBY']);
  });

  it('mantém sempre visíveis as 2 estações da rota Ônibus + Bike ativa independentemente do zoom ou camada', () => {
    const itinerary = {
      id: 'mm-1',
      legs: [
        {
          kind: 'bike',
          fromStation: STATIONS[0]!,
          toStation: STATIONS[1]!,
          distanceMeters: 4200,
          durationSeconds: 1200,
        },
      ],
    } as unknown as PlannedItinerary;

    const pinnedIds = extractItineraryBikeStationIds(itinerary);
    expect(pinnedIds).toEqual(['BK_DERBY', 'BK_OLINDA']);

    const geo = buildBikeStationsGeoJson(STATIONS, false, {
      zoom: 10.5,
      viewportBbox: DERBY_BBOX,
      pinnedStationIds: pinnedIds,
    });
    expect(geo.features.map((f) => f.properties?.stationId)).toEqual(['BK_DERBY', 'BK_OLINDA']);
  });

  it('shouldReloadViewport dispara recarga ao cruzar o limiar 13.0', () => {
    const prev = {
      loadedBbox: { minLat: -8.2, maxLat: -7.9, minLon: -35.1, maxLon: -34.7 },
      zoom: 12.2,
      categories: [],
    };
    expect(shouldReloadViewport(prev, DERBY_BBOX, 12.8)).toBe(false);
    expect(shouldReloadViewport(prev, DERBY_BBOX, 13.1)).toBe(true);
  });
});
