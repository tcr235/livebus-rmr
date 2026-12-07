import type { RoutePreviewState, ShapePoint, Stop } from '@/domain/models/transit';
import type { BusLeg, PlannedItinerary, WalkLeg } from '@/domain/routing/types';

export function computeBoundsFromPoints(
  points: readonly { lat: number; lon: number }[]
): [number, number, number, number] | null {
  if (points.length === 0) {
    return null;
  }
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;

  for (const pt of points) {
    if (pt.lat < minLat) minLat = pt.lat;
    if (pt.lat > maxLat) maxLat = pt.lat;
    if (pt.lon < minLon) minLon = pt.lon;
    if (pt.lon > maxLon) maxLon = pt.lon;
  }

  const latPad = Math.max(0.002, (maxLat - minLat) * 0.08);
  const lonPad = Math.max(0.002, (maxLon - minLon) * 0.08);
  return [minLon - lonPad, minLat - latPad, maxLon + lonPad, maxLat + latPad];
}

export function buildRoutePreviewLineGeoJson(
  preview: RoutePreviewState | null
): GeoJSON.FeatureCollection<GeoJSON.LineString> | null {
  if (!preview) {
    return null;
  }
  const coords: [number, number][] =
    preview.shape.length >= 2
      ? preview.shape.map((pt: ShapePoint) => [pt.lon, pt.lat])
      : preview.stops.map((s) => [s.stopLon, s.stopLat]);

  if (coords.length < 2) {
    return null;
  }

  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        id: preview.direction.shapeId ?? `${preview.direction.route.routeId}-${preview.direction.directionId}`,
        geometry: {
          type: 'LineString',
          coordinates: coords,
        },
        properties: {
          routeShortName: preview.direction.route.routeShortName,
          directionId: preview.direction.directionId,
        },
      },
    ],
  };
}

export function buildRoutePreviewStopsGeoJson(
  preview: RoutePreviewState | null
): GeoJSON.FeatureCollection<GeoJSON.Point> | null {
  if (!preview || preview.stops.length === 0) {
    return null;
  }
  return {
    type: 'FeatureCollection',
    features: preview.stops.map((s: Stop, idx: number) => ({
      type: 'Feature',
      id: s.stopId,
      geometry: {
        type: 'Point',
        coordinates: [s.stopLon, s.stopLat],
      },
      properties: {
        stopId: s.stopId,
        stopName: s.stopName,
        category: s.stopCategory,
        isEndpoint: idx === 0 || idx === preview.stops.length - 1,
      },
    })),
  };
}

export function buildItineraryWalkGeoJson(
  itinerary: PlannedItinerary | null
): GeoJSON.FeatureCollection<GeoJSON.LineString> | null {
  if (!itinerary) return null;
  const walkLegs = itinerary.legs.filter(
    (leg): leg is WalkLeg =>
      leg.kind === 'walk' &&
      (leg.fromLat !== leg.toLat || leg.fromLon !== leg.toLon)
  );
  if (walkLegs.length === 0) return null;

  return {
    type: 'FeatureCollection',
    features: walkLegs.map((leg, idx) => ({
      type: 'Feature',
      id: `walk-${idx}`,
      geometry: {
        type: 'LineString',
        coordinates:
          leg.geometry && leg.geometry.length >= 2
            ? leg.geometry.map((pt) => [pt.lon, pt.lat])
            : [
                [leg.fromLon, leg.fromLat],
                [leg.toLon, leg.toLat],
              ],
      },
      properties: {
        isTransfer: leg.isTransfer,
      },
    })),
  };
}

export function buildItineraryBusGeoJson(
  itinerary: PlannedItinerary | null,
  legColors: readonly [string, string, string]
): GeoJSON.FeatureCollection<GeoJSON.LineString> | null {
  if (!itinerary) return null;
  const busLegs = itinerary.legs.filter(
    (leg): leg is BusLeg => leg.kind === 'bus' && leg.geometry.length >= 2
  );
  if (busLegs.length === 0) return null;

  return {
    type: 'FeatureCollection',
    features: busLegs.map((leg, idx) => ({
      type: 'Feature',
      id: `bus-${idx}-${leg.routeShortName}`,
      geometry: {
        type: 'LineString',
        coordinates: leg.geometry.map((pt) => [pt.lon, pt.lat]),
      },
      properties: {
        legIndex: idx,
        routeShortName: leg.routeShortName,
        color: legColors[idx % legColors.length] ?? legColors[0],
      },
    })),
  };
}

export function buildItineraryPointsGeoJson(
  itinerary: PlannedItinerary | null
): GeoJSON.FeatureCollection<GeoJSON.Point> | null {
  if (!itinerary) return null;
  const features: GeoJSON.Feature<GeoJSON.Point>[] = [];

  const firstLeg = itinerary.legs[0];
  const lastLeg = itinerary.legs[itinerary.legs.length - 1];

  const originCoord =
    firstLeg?.kind === 'walk'
      ? { lat: firstLeg.fromLat, lon: firstLeg.fromLon, label: firstLeg.fromLabel }
      : firstLeg?.kind === 'bus'
        ? {
            lat: firstLeg.boardStop.stopLat,
            lon: firstLeg.boardStop.stopLon,
            label: firstLeg.boardStop.stopName,
          }
        : null;

  if (originCoord) {
    features.push({
      type: 'Feature',
      id: 'itinerary-origin',
      geometry: { type: 'Point', coordinates: [originCoord.lon, originCoord.lat] },
      properties: { role: 'origin', label: originCoord.label },
    });
  }

  const busLegs = itinerary.legs.filter((l): l is BusLeg => l.kind === 'bus');
  busLegs.forEach((leg, idx) => {
    features.push({
      type: 'Feature',
      id: `board-${idx}`,
      geometry: { type: 'Point', coordinates: [leg.boardStop.stopLon, leg.boardStop.stopLat] },
      properties: {
        role: idx === 0 ? 'board' : 'transfer',
        label: idx === 0 ? `Embarque ${leg.routeShortName}` : `Troca → ${leg.routeShortName}`,
        isTi: leg.boardStop.stopCategory === 'ti' || leg.boardStop.stopCategory === 'brt',
      },
    });
  });

  const destCoord =
    lastLeg?.kind === 'walk'
      ? { lat: lastLeg.toLat, lon: lastLeg.toLon, label: lastLeg.toLabel }
      : lastLeg?.kind === 'bus'
        ? {
            lat: lastLeg.alightStop.stopLat,
            lon: lastLeg.alightStop.stopLon,
            label: lastLeg.alightStop.stopName,
          }
        : null;

  if (destCoord) {
    features.push({
      type: 'Feature',
      id: 'itinerary-destination',
      geometry: { type: 'Point', coordinates: [destCoord.lon, destCoord.lat] },
      properties: { role: 'destination', label: destCoord.label },
    });
  }

  return { type: 'FeatureCollection', features };
}

export function computeItineraryBounds(
  itinerary: PlannedItinerary | null
): [number, number, number, number] | null {
  if (!itinerary) return null;
  const pts: { lat: number; lon: number }[] = [];
  for (const leg of itinerary.legs) {
    if (leg.kind === 'walk') {
      if (leg.geometry && leg.geometry.length >= 2) {
        for (const p of leg.geometry) {
          pts.push(p);
        }
      } else {
        pts.push({ lat: leg.fromLat, lon: leg.fromLon }, { lat: leg.toLat, lon: leg.toLon });
      }
    } else {
      for (const p of leg.geometry) {
        pts.push(p);
      }
      pts.push(
        { lat: leg.boardStop.stopLat, lon: leg.boardStop.stopLon },
        { lat: leg.alightStop.stopLat, lon: leg.alightStop.stopLon }
      );
    }
  }
  return computeBoundsFromPoints(pts);
}
