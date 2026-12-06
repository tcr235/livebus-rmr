import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { haversineDistanceMeters } from '../src/domain/geo/haversine';

export interface LatLonPoint {
  lat: number;
  lon: number;
}

export interface EnrichedShapeVertex extends LatLonPoint {
  distTraveled: number;
}

export interface OsrmEnrichOptions {
  cacheDir?: string;
  throttleMs?: number;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
  disabled?: boolean;
}

const DEFAULT_OSRM_BASE = 'https://router.project-osrm.org/route/v1/driving';
const MAX_WAYPOINTS_PER_REQUEST = 75;

let lastNetworkCallMs = 0;

export function computeCumulativeDistances(points: readonly LatLonPoint[]): number[] {
  if (points.length === 0) return [];
  const distances: number[] = [0];
  let acc = 0;
  for (let i = 1; i < points.length; i += 1) {
    const prev = points[i - 1]!;
    const curr = points[i]!;
    acc += haversineDistanceMeters(prev.lat, prev.lon, curr.lat, curr.lon);
    distances.push(Math.round(acc * 100) / 100);
  }
  return distances;
}

export function isShapeSparse(
  points: readonly LatLonPoint[],
  maxAvgGapMeters = 150
): boolean {
  if (points.length < 2) {
    return true;
  }
  let totalMeters = 0;
  for (let i = 1; i < points.length; i += 1) {
    const prev = points[i - 1]!;
    const curr = points[i]!;
    totalMeters += haversineDistanceMeters(prev.lat, prev.lon, curr.lat, curr.lon);
  }
  const avgGap = totalMeters / (points.length - 1);
  return avgGap > maxAvgGapMeters;
}

function hashWaypoints(waypoints: readonly LatLonPoint[]): string {
  const canonical = waypoints
    .map((pt) => `${pt.lat.toFixed(6)},${pt.lon.toFixed(6)}`)
    .join(';');
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

function toEnrichedVertices(points: readonly LatLonPoint[]): EnrichedShapeVertex[] {
  const dists = computeCumulativeDistances(points);
  return points.map((pt, idx) => ({
    lat: pt.lat,
    lon: pt.lon,
    distTraveled: dists[idx] ?? 0,
  }));
}

async function fetchOsrmSegment(
  segment: readonly LatLonPoint[],
  fetchFn: typeof fetch,
  timeoutMs: number,
  throttleMs: number
): Promise<LatLonPoint[] | null> {
  if (segment.length < 2) {
    return null;
  }

  const now = Date.now();
  const elapsed = now - lastNetworkCallMs;
  if (elapsed < throttleMs) {
    await new Promise((resolve) => setTimeout(resolve, throttleMs - elapsed));
  }
  lastNetworkCallMs = Date.now();

  const coords = segment.map((pt) => `${pt.lon.toFixed(6)},${pt.lat.toFixed(6)}`).join(';');
  const url = `${DEFAULT_OSRM_BASE}/${coords}?overview=full&geometries=geojson`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(url, { signal: controller.signal });
    if (!res.ok) {
      return null;
    }
    const payload = (await res.json()) as {
      code?: string;
      routes?: { geometry?: { coordinates?: [number, number][] } }[];
    };
    if (payload.code !== 'Ok') {
      return null;
    }
    const rawCoords = payload.routes?.[0]?.geometry?.coordinates;
    if (!Array.isArray(rawCoords) || rawCoords.length < 2) {
      return null;
    }
    return rawCoords.map(([lon, lat]) => ({ lat, lon }));
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function enrichPolylineWithOsrm(
  waypoints: readonly LatLonPoint[],
  options: OsrmEnrichOptions = {}
): Promise<EnrichedShapeVertex[]> {
  if (waypoints.length === 0) return [];
  if (waypoints.length === 1 || options.disabled) {
    return toEnrichedVertices(waypoints);
  }

  const cacheDir =
    options.cacheDir ?? path.resolve(process.cwd(), 'data/cache/osrm');
  const throttleMs = options.throttleMs ?? 250;
  const timeoutMs = options.timeoutMs ?? 12000;
  const fetchFn = options.fetchFn ?? fetch;

  const cacheKey = hashWaypoints(waypoints);
  const cacheFile = path.join(cacheDir, `${cacheKey}.json`);

  if (fs.existsSync(cacheFile)) {
    try {
      const cached = JSON.parse(fs.readFileSync(cacheFile, 'utf8')) as LatLonPoint[];
      if (Array.isArray(cached) && cached.length >= 2) {
        return toEnrichedVertices(cached);
      }
    } catch {
      // Cache corrompido: recalcula
    }
  }

  const merged: LatLonPoint[] = [];
  for (let start = 0; start < waypoints.length - 1; start += MAX_WAYPOINTS_PER_REQUEST - 1) {
    const end = Math.min(waypoints.length, start + MAX_WAYPOINTS_PER_REQUEST);
    const segment = waypoints.slice(start, end);
    const routed = await fetchOsrmSegment(segment, fetchFn, timeoutMs, throttleMs);
    const pts = routed ?? segment;

    for (let i = 0; i < pts.length; i += 1) {
      if (merged.length > 0 && i === 0) {
        continue;
      }
      merged.push(pts[i]!);
    }
  }

  const finalPts = merged.length >= 2 ? merged : [...waypoints];
  try {
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(cacheFile, JSON.stringify(finalPts), 'utf8');
  } catch {
    // Não falha ingestão se cache em disco não puder ser gravado
  }

  return toEnrichedVertices(finalPts);
}
