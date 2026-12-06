import { buildRegularStopsGeoJson, buildTiBrtGeoJson } from '@/domain/geo/stopsGeoJson';
import {
  boundsTupleToBoundingBox,
  expandBoundingBox,
  isBoundingBoxContained,
  REGULAR_STOPS_MIN_ZOOM,
  resolveViewportStopCategories,
  shouldReloadViewport,
  STOPS_MIN_ZOOM,
  TI_BRT_MIN_ZOOM,
} from '@/domain/geo/viewport';
import type { Stop } from '@/domain/models/transit';

const SAMPLE_STOPS: Stop[] = [
  {
    stopId: 'TI_1',
    stopCode: null,
    stopName: 'TI Rio Doce',
    stopLat: -7.9619,
    stopLon: -34.8414,
    locationType: 1,
    parentStation: null,
    stopCategory: 'ti',
  },
  {
    stopId: 'BRT_1',
    stopCode: 'B1',
    stopName: 'Estação BRT Derby',
    stopLat: -8.0535,
    stopLon: -34.8976,
    locationType: 0,
    parentStation: null,
    stopCategory: 'brt',
  },
  {
    stopId: 'STOP_1',
    stopCode: 'S1',
    stopName: 'Praça do Derby',
    stopLat: -8.0545,
    stopLon: -34.8989,
    locationType: 0,
    parentStation: null,
    stopCategory: 'stop',
  },
];

describe('Viewport & Controle de Zoom de Paradas', () => {
  it('converte tuple bounds [W, S, E, N] e expande margem de 15%', () => {
    const bbox = boundsTupleToBoundingBox([-34.9, -8.06, -34.88, -8.04]);
    expect(bbox).toEqual({
      minLat: -8.06,
      maxLat: -8.04,
      minLon: -34.9,
      maxLon: -34.88,
    });

    const expanded = expandBoundingBox(bbox, 0.15);
    expect(expanded.minLat).toBeCloseTo(-8.063, 5);
    expect(expanded.maxLat).toBeCloseTo(-8.037, 5);
    expect(expanded.minLon).toBeCloseTo(-34.903, 5);
    expect(expanded.maxLon).toBeCloseTo(-34.877, 5);
    expect(isBoundingBoxContained(bbox, expanded)).toBe(true);
  });

  it('aplica threshold unificado de zoom >= 13.5 para paradas comuns, TIs e estações BRT', () => {
    expect(STOPS_MIN_ZOOM).toBe(13.5);
    expect(TI_BRT_MIN_ZOOM).toBe(13.5);
    expect(REGULAR_STOPS_MIN_ZOOM).toBe(13.5);

    expect(resolveViewportStopCategories(9.5)).toEqual([]);
    expect(resolveViewportStopCategories(12.0)).toEqual([]);
    expect(resolveViewportStopCategories(13.49)).toEqual([]);
    expect(resolveViewportStopCategories(13.5)).toEqual(['ti', 'brt', 'stop']);
  });

  it('evita recarga redundante dentro da margem e recarrega ao cruzar zoom 13.5 ou sair do buffer', () => {
    const initial = { minLat: -8.06, maxLat: -8.04, minLon: -34.9, maxLon: -34.88 };
    const loaded = {
      loadedBbox: expandBoundingBox(initial, 0.15),
      zoom: 12,
      categories: resolveViewportStopCategories(12),
    };

    const slightPan = { minLat: -8.059, maxLat: -8.039, minLon: -34.899, maxLon: -34.879 };
    expect(shouldReloadViewport(loaded, slightPan, 12.4)).toBe(false);
    expect(shouldReloadViewport(loaded, slightPan, 13.5)).toBe(true);

    const loadedZoomed = {
      loadedBbox: expandBoundingBox(initial, 0.15),
      zoom: 13.8,
      categories: resolveViewportStopCategories(13.8),
    };
    const farPan = { minLat: -8.08, maxLat: -8.06, minLon: -34.92, maxLon: -34.9 };
    expect(shouldReloadViewport(loadedZoomed, farPan, 13.8)).toBe(true);
  });

  it('retorna FeatureCollection vazio abaixo de zoom 13.5 para todas as categorias', () => {
    expect(buildTiBrtGeoJson(SAMPLE_STOPS, 13.4).features).toHaveLength(0);
    expect(buildRegularStopsGeoJson(SAMPLE_STOPS, 13.4).features).toHaveLength(0);

    const tiBrtAt135 = buildTiBrtGeoJson(SAMPLE_STOPS, 13.5);
    expect(tiBrtAt135.features).toHaveLength(2);
    expect(tiBrtAt135.features.map((f) => f.properties.stopId)).toEqual(['TI_1', 'BRT_1']);

    const regularAt135 = buildRegularStopsGeoJson(SAMPLE_STOPS, 13.5);
    expect(regularAt135.features).toHaveLength(1);
    expect(regularAt135.features[0]?.properties.stopId).toBe('STOP_1');
  });
});
