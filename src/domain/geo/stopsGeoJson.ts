import type { Stop } from '@/domain/models/transit';

import { REGULAR_STOPS_MIN_ZOOM, TI_BRT_MIN_ZOOM } from './viewport';

export interface StopFeatureProperties {
  stopId: string;
  stopName: string;
  category: Stop['stopCategory'];
  priority: number;
}

export const EMPTY_STOP_COLLECTION: GeoJSON.FeatureCollection<GeoJSON.Point, StopFeatureProperties> = {
  type: 'FeatureCollection',
  features: [],
};

function toStopFeature(stop: Stop): GeoJSON.Feature<GeoJSON.Point, StopFeatureProperties> {
  return {
    type: 'Feature',
    id: stop.stopId,
    geometry: {
      type: 'Point',
      coordinates: [stop.stopLon, stop.stopLat],
    },
    properties: {
      stopId: stop.stopId,
      stopName: stop.stopName,
      category: stop.stopCategory,
      priority: stop.stopCategory === 'ti' ? 3 : stop.stopCategory === 'brt' ? 2 : 1,
    },
  };
}

export function buildRegularStopsGeoJson(
  stops: readonly Stop[],
  zoom?: number
): GeoJSON.FeatureCollection<GeoJSON.Point, StopFeatureProperties> {
  if (typeof zoom === 'number' && zoom < REGULAR_STOPS_MIN_ZOOM) {
    return EMPTY_STOP_COLLECTION;
  }
  return {
    type: 'FeatureCollection',
    features: stops.filter((s) => s.stopCategory === 'stop').map(toStopFeature),
  };
}

export function buildTiBrtGeoJson(
  stops: readonly Stop[],
  zoom?: number
): GeoJSON.FeatureCollection<GeoJSON.Point, StopFeatureProperties> {
  if (typeof zoom === 'number' && zoom < TI_BRT_MIN_ZOOM) {
    return EMPTY_STOP_COLLECTION;
  }
  return {
    type: 'FeatureCollection',
    features: stops
      .filter((s) => s.stopCategory === 'ti' || s.stopCategory === 'brt')
      .map(toStopFeature),
  };
}
