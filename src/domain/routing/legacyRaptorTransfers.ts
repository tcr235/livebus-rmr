import type { Stop } from '@/domain/models/transit';

import { isPhysicalTiTransfer } from './fareIntegration';
import {
  MAX_FALLBACK_ACCESS_STOPS,
  MAX_TRANSFER_WALK_METERS,
  MIN_STREET_TRANSFER_WAIT_SECONDS,
  MIN_TI_TRANSFER_WAIT_SECONDS,
} from './itineraryBuilder';
import type { SpatialAccessStop } from './patternGraph';
import type { RoutingDataSource, RoutingDepartureCandidate } from './types';
import { boundingBoxAroundPoint, estimateWalkMetrics } from './walking';

export interface FallbackLabel {
  round: number;
  stop: Stop;
  arrivalSeconds: number;
  totalWalkMeters: number;
  totalWalkSeconds: number;
  prevLabel: FallbackLabel | null;
  boardStop: Stop | null;
  boardSeconds: number;
  departureCandidate: RoutingDepartureCandidate | null;
  boardStopSequence: number;
  alightStopSequence: number;
  transferWalkMeters: number;
  transferWalkSeconds: number;
  isTransferInsideTi: boolean;
  initialAccess: SpatialAccessStop;
}

export interface FallbackFrontierEntry {
  stop: Stop;
  earliestTimeSeconds: number;
  walkMeters: number;
  walkSeconds: number;
  prevLabel: FallbackLabel | null;
  transferWalkMeters: number;
  transferWalkSeconds: number;
  isTransferInsideTi: boolean;
  initialAccess: SpatialAccessStop;
}

export function pickFallbackAccessStops(
  lat: number,
  lon: number,
  candidates: readonly Stop[],
  radiusMeters: number
): Map<string, SpatialAccessStop> {
  const ranked: SpatialAccessStop[] = [];
  for (const stop of candidates) {
    const m = estimateWalkMetrics(lat, lon, stop.stopLat, stop.stopLon);
    if (m.distanceMeters <= radiusMeters) {
      ranked.push({ stop, walkMeters: m.distanceMeters, walkSeconds: m.durationSeconds });
    }
  }
  ranked.sort((a, b) => a.walkMeters - b.walkMeters);
  const selected = new Map<string, SpatialAccessStop>();
  for (const item of ranked.slice(0, MAX_FALLBACK_ACCESS_STOPS)) {
    selected.set(item.stop.stopId, item);
  }
  return selected;
}

export function attachSiblingPlatforms(
  accessMap: Map<string, SpatialAccessStop>,
  siblings: readonly Stop[]
): void {
  const byParent = new Map<string, SpatialAccessStop>();
  for (const acc of accessMap.values()) {
    const key = acc.stop.parentStation ?? acc.stop.stopId;
    const existing = byParent.get(key);
    if (!existing || acc.walkMeters < existing.walkMeters) {
      byParent.set(key, acc);
    }
  }
  for (const sib of siblings) {
    if (accessMap.has(sib.stopId)) continue;
    const key = sib.parentStation ?? sib.stopId;
    const parentAcc = byParent.get(key);
    if (parentAcc) {
      accessMap.set(sib.stopId, {
        stop: sib,
        walkMeters: parentAcc.walkMeters,
        walkSeconds: parentAcc.walkSeconds,
      });
    }
  }
}

export async function buildNextTransferFrontier(
  reachedInRound: Map<string, FallbackLabel>,
  dataSource: RoutingDataSource,
  maxWalkMeters: number | null
): Promise<Map<string, FallbackFrontierEntry>> {
  const hubCandidates = Array.from(reachedInRound.values())
    .sort((a, b) => a.arrivalSeconds - b.arrivalSeconds)
    .slice(0, 48);

  const nextFrontier = new Map<string, FallbackFrontierEntry>();
  const sibStops = await dataSource.getSiblingStationStops(hubCandidates.map((h) => h.stop.stopId));
  const sibMap = new Map<string, Stop[]>();
  for (const s of sibStops) {
    const key = s.parentStation ?? s.stopId;
    const arr = sibMap.get(key) ?? [];
    arr.push(s);
    sibMap.set(key, arr);
  }

  for (const hub of hubCandidates) {
    const remainingBudget =
      maxWalkMeters !== null ? maxWalkMeters - hub.totalWalkMeters : MAX_TRANSFER_WALK_METERS;
    if (remainingBudget < 0) continue;

    const baseReady = hub.arrivalSeconds + MIN_TI_TRANSFER_WAIT_SECONDS;
    nextFrontier.set(hub.stop.stopId, {
      stop: hub.stop,
      earliestTimeSeconds: baseReady,
      walkMeters: hub.totalWalkMeters,
      walkSeconds: hub.totalWalkSeconds,
      prevLabel: hub,
      transferWalkMeters: 0,
      transferWalkSeconds: 0,
      isTransferInsideTi: hub.stop.stopCategory === 'ti' || hub.stop.stopCategory === 'brt',
      initialAccess: hub.initialAccess,
    });

    const parentKey = hub.stop.parentStation ?? hub.stop.stopId;
    for (const sib of sibMap.get(parentKey) ?? []) {
      if (sib.stopId === hub.stop.stopId) continue;
      nextFrontier.set(sib.stopId, {
        stop: sib,
        earliestTimeSeconds: baseReady,
        walkMeters: hub.totalWalkMeters,
        walkSeconds: hub.totalWalkSeconds,
        prevLabel: hub,
        transferWalkMeters: 0,
        transferWalkSeconds: 0,
        isTransferInsideTi: true,
        initialAccess: hub.initialAccess,
      });
    }

    const walkRadius = Math.min(MAX_TRANSFER_WALK_METERS, remainingBudget);
    if (walkRadius < 40) continue;

    const nearby = await dataSource.getStopsInBoundingBox(
      boundingBoxAroundPoint(hub.stop.stopLat, hub.stop.stopLon, walkRadius)
    );
    for (const n of nearby) {
      if (n.stopId === hub.stop.stopId) continue;
      const metrics = estimateWalkMetrics(hub.stop.stopLat, hub.stop.stopLon, n.stopLat, n.stopLon);
      if (metrics.distanceMeters > walkRadius) continue;
      if (maxWalkMeters !== null && hub.totalWalkMeters + metrics.distanceMeters > maxWalkMeters) {
        continue;
      }
      const insideTi = isPhysicalTiTransfer(hub.stop, n, metrics.distanceMeters);
      const readyTime =
        hub.arrivalSeconds +
        Math.max(
          insideTi ? MIN_TI_TRANSFER_WAIT_SECONDS : MIN_STREET_TRANSFER_WAIT_SECONDS,
          metrics.durationSeconds + 45
        );
      const prevN = nextFrontier.get(n.stopId);
      if (!prevN || readyTime < prevN.earliestTimeSeconds) {
        nextFrontier.set(n.stopId, {
          stop: n,
          earliestTimeSeconds: readyTime,
          walkMeters: hub.totalWalkMeters + metrics.distanceMeters,
          walkSeconds: hub.totalWalkSeconds + metrics.durationSeconds,
          prevLabel: hub,
          transferWalkMeters: metrics.distanceMeters,
          transferWalkSeconds: metrics.durationSeconds,
          isTransferInsideTi: insideTi,
          initialAccess: hub.initialAccess,
        });
      }
    }
  }

  return nextFrontier;
}
