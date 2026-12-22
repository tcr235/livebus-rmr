import { BIKE_STATIONS_MIN_ZOOM, isPointInBoundingBox } from '@/domain/geo/viewport';
import type { BikeStation, ScooterVehicle } from '@/domain/models/micromobility';
import type { BoundingBox } from '@/domain/models/transit';
import type { BikeLeg, PlannedItinerary } from '@/domain/routing/types';

export interface BikeStationsViewportOptions {
  zoom: number;
  viewportBbox: BoundingBox | null;
  pinnedStationIds?: readonly string[];
}

export function extractItineraryBikeStationIds(itinerary: PlannedItinerary | null): string[] {
  if (!itinerary) {
    return [];
  }
  const ids = new Set<string>();
  for (const leg of itinerary.legs) {
    if (leg.kind === 'bike') {
      const bikeLeg: BikeLeg = leg;
      ids.add(bikeLeg.fromStation.id);
      ids.add(bikeLeg.toStation.id);
    }
  }
  return Array.from(ids);
}

export function filterBikeStationsForViewport(
  stations: readonly BikeStation[],
  options: {
    visible: boolean;
    zoom: number;
    viewportBbox: BoundingBox | null;
    pinnedStationIds?: readonly string[];
  }
): BikeStation[] {
  if (stations.length === 0) {
    return [];
  }
  const pinnedSet = new Set(options.pinnedStationIds ?? []);
  const allowRegular = options.visible && options.zoom >= BIKE_STATIONS_MIN_ZOOM;

  if (!allowRegular && pinnedSet.size === 0) {
    return [];
  }

  return stations.filter((station) => {
    if (pinnedSet.has(station.id)) {
      return true;
    }
    if (!allowRegular) {
      return false;
    }
    if (!options.viewportBbox) {
      return true;
    }
    return isPointInBoundingBox(station.lat, station.lon, options.viewportBbox);
  });
}

export function buildBikeStationsGeoJson(
  stations: readonly BikeStation[],
  visible: boolean,
  options?: BikeStationsViewportOptions
): GeoJSON.FeatureCollection<GeoJSON.Point> {
  const pinnedSet = new Set(options?.pinnedStationIds ?? []);
  const filtered = filterBikeStationsForViewport(stations, {
    visible,
    zoom: options?.zoom ?? BIKE_STATIONS_MIN_ZOOM,
    viewportBbox: options?.viewportBbox ?? null,
    pinnedStationIds: options?.pinnedStationIds,
  });

  if (filtered.length === 0) {
    return { type: 'FeatureCollection', features: [] };
  }

  return {
    type: 'FeatureCollection',
    features: filtered.map((station) => ({
      type: 'Feature',
      id: station.id,
      geometry: {
        type: 'Point',
        coordinates: [station.lon, station.lat],
      },
      properties: {
        stationId: station.id,
        name: station.name,
        freeBikes: station.freeBikes,
        freeBikesLabel: String(station.freeBikes),
        hasBikes: station.freeBikes > 0,
        isPinnedRouteStation: pinnedSet.has(station.id),
      },
    })),
  };
}

export function buildScootersGeoJson(
  scooters: readonly ScooterVehicle[],
  visible: boolean
): GeoJSON.FeatureCollection<GeoJSON.Point> {
  if (!visible || scooters.length === 0) {
    return { type: 'FeatureCollection', features: [] };
  }

  return {
    type: 'FeatureCollection',
    features: scooters.map((scooter) => ({
      type: 'Feature',
      id: scooter.id,
      geometry: {
        type: 'Point',
        coordinates: [scooter.lon, scooter.lat],
      },
      properties: {
        scooterId: scooter.id,
        batteryPercent: scooter.batteryPercent ?? -1,
        providerName: scooter.providerName,
      },
    })),
  };
}
