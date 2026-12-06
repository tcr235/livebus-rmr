import { haversineDistanceMeters } from '@/domain/geo/haversine';
import type { BoundingBox } from '@/domain/models/transit';

export const WALK_MESH_FACTOR = 1.25;
export const WALK_SPEED_KMH = 4.5;
export const WALK_SPEED_MPS = (WALK_SPEED_KMH * 1000) / 3600; // 1.25 m/s

export interface WalkMetrics {
  distanceMeters: number;
  durationSeconds: number;
}

export function estimateWalkMetrics(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): WalkMetrics {
  const straightMeters = haversineDistanceMeters(lat1, lon1, lat2, lon2);
  const distanceMeters = Math.round(straightMeters * WALK_MESH_FACTOR);
  const durationSeconds = distanceMeters === 0 ? 0 : Math.max(30, Math.round(distanceMeters / WALK_SPEED_MPS));
  return { distanceMeters, durationSeconds };
}

export function formatWalkDistance(meters: number): string {
  if (meters < 1000) {
    return `${Math.round(meters)} m`;
  }
  const km = (meters / 1000).toFixed(1).replace('.', ',');
  return `${km} km`;
}

export function boundingBoxAroundPoint(
  lat: number,
  lon: number,
  radiusMeters: number
): BoundingBox {
  const safeRadius = Math.max(100, radiusMeters);
  const latDelta = safeRadius / 111320;
  const cosLat = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  const lonDelta = safeRadius / (111320 * cosLat);
  return {
    minLat: lat - latDelta,
    maxLat: lat + latDelta,
    minLon: lon - lonDelta,
    maxLon: lon + lonDelta,
  };
}
