import type { BoundingBox, StopCategory } from '@/domain/models/transit';

export const STOPS_MIN_ZOOM = 13.5;
export const TI_BRT_MIN_ZOOM = STOPS_MIN_ZOOM;
export const REGULAR_STOPS_MIN_ZOOM = STOPS_MIN_ZOOM;
export const BIKE_STATIONS_MIN_ZOOM = 13.0;
export const VIEWPORT_BUFFER_RATIO = 0.15;
export const VIEWPORT_DEBOUNCE_MS = 250;

export interface LoadedViewportState {
  loadedBbox: BoundingBox;
  zoom: number;
  categories: StopCategory[];
}

export function boundsTupleToBoundingBox(
  bounds: readonly [number, number, number, number]
): BoundingBox {
  const [west, south, east, north] = bounds;
  return {
    minLat: Math.min(south, north),
    maxLat: Math.max(south, north),
    minLon: Math.min(west, east),
    maxLon: Math.max(west, east),
  };
}

export function expandBoundingBox(
  bbox: BoundingBox,
  marginRatio = VIEWPORT_BUFFER_RATIO
): BoundingBox {
  const latSpan = Math.max(0.002, bbox.maxLat - bbox.minLat);
  const lonSpan = Math.max(0.002, bbox.maxLon - bbox.minLon);
  const latPad = latSpan * marginRatio;
  const lonPad = lonSpan * marginRatio;

  return {
    minLat: bbox.minLat - latPad,
    maxLat: bbox.maxLat + latPad,
    minLon: bbox.minLon - lonPad,
    maxLon: bbox.maxLon + lonPad,
  };
}

export function isBoundingBoxContained(inner: BoundingBox, outer: BoundingBox): boolean {
  return (
    inner.minLat >= outer.minLat &&
    inner.maxLat <= outer.maxLat &&
    inner.minLon >= outer.minLon &&
    inner.maxLon <= outer.maxLon
  );
}

export function isPointInBoundingBox(lat: number, lon: number, bbox: BoundingBox): boolean {
  return lat >= bbox.minLat && lat <= bbox.maxLat && lon >= bbox.minLon && lon <= bbox.maxLon;
}

export function resolveViewportStopCategories(zoom: number): StopCategory[] {
  if (zoom < STOPS_MIN_ZOOM) {
    return [];
  }
  return ['ti', 'brt', 'stop'];
}

function sameCategorySet(a: readonly StopCategory[], b: readonly StopCategory[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((cat, idx) => cat === b[idx]);
}

export function shouldReloadViewport(
  prev: LoadedViewportState | null,
  nextBbox: BoundingBox,
  nextZoom: number
): boolean {
  if (!prev) {
    return true;
  }
  const nextCategories = resolveViewportStopCategories(nextZoom);
  if (!sameCategorySet(prev.categories, nextCategories)) {
    return true;
  }
  // Atualiza o loadedBbox ao cruzar o limiar das estações de bike (13.0)
  if ((prev.zoom >= BIKE_STATIONS_MIN_ZOOM) !== (nextZoom >= BIKE_STATIONS_MIN_ZOOM)) {
    return true;
  }
  return !isBoundingBoxContained(nextBbox, prev.loadedBbox);
}

export function estimateBoundingBoxFromCenter(
  lat: number,
  lon: number,
  zoom: number
): BoundingBox {
  const scale = Math.pow(2, Math.max(8, Math.min(19, zoom)));
  const latHalf = (180 / scale) * 1.3;
  const lonHalf = (360 / scale) * 0.65;
  return {
    minLat: lat - latHalf,
    maxLat: lat + latHalf,
    minLon: lon - lonHalf,
    maxLon: lon + lonHalf,
  };
}
