import type { Stop } from '@/domain/models/transit';

export interface StopFeatureProperties {
  stopId: string;
  stopName: string;
  category: Stop['stopCategory'];
  priority: number;
}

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
  stops: readonly Stop[]
): GeoJSON.FeatureCollection<GeoJSON.Point, StopFeatureProperties> {
  return {
    type: 'FeatureCollection',
    features: stops.filter((s) => s.stopCategory === 'stop').map(toStopFeature),
  };
}

export function buildTiBrtGeoJson(
  stops: readonly Stop[]
): GeoJSON.FeatureCollection<GeoJSON.Point, StopFeatureProperties> {
  return {
    type: 'FeatureCollection',
    features: stops
      .filter((s) => s.stopCategory === 'ti' || s.stopCategory === 'brt')
      .map(toStopFeature),
  };
}
