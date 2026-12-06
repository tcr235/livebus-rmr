import type { TransitRepository } from '@/data/db/transitRepository';
import { interpolateTripPosition } from '@/domain/geo/shapeInterpolation';
import type { ShapePoint, TrackedBus, TrackingSource } from '@/domain/models/transit';

import type { BusTrackingProvider, BusTrackingQuery, TrafficFactorProvider } from './types';

const MAX_TRACKED_BUSES = 2;

export class EstimatedTrackingProvider implements BusTrackingProvider {
  constructor(
    private readonly transitRepo: TransitRepository,
    private readonly trafficProvider: TrafficFactorProvider
  ) {}

  async getTrackedBuses(query: BusTrackingQuery): Promise<TrackedBus[]> {
    const { selection, now } = query;
    const traffic = await this.trafficProvider.getTrafficFactor({
      lat: selection.stop.stopLat,
      lon: selection.stop.stopLon,
      now,
    });

    const candidates = await this.transitRepo.getActiveTripsForRouteAndStop(
      selection.routeId,
      selection.stop.stopId,
      now,
      traffic.delaySeconds,
      selection.directionId
    );

    if (candidates.length === 0) {
      return [];
    }

    const shapeCache = new Map<string, ShapePoint[]>();
    const tracked: TrackedBus[] = [];

    const source: TrackingSource =
      traffic.delaySeconds > 0 ? 'estimated_traffic' : 'estimated_schedule';
    const sourceLabel =
      traffic.delaySeconds > 0 ? 'Estimado · Tabela + Trânsito' : 'Estimado · Tabela';

    for (const candidate of candidates) {
      const effectiveArrival = candidate.targetStopTime.arrivalSeconds + traffic.delaySeconds;
      if (effectiveArrival < candidate.effectiveNowSeconds - 15) {
        continue;
      }

      const shapeId = candidate.trip.shapeId;
      let shapePoints: ShapePoint[] = [];
      if (shapeId) {
        const cachedShape = shapeCache.get(shapeId);
        if (cachedShape) {
          shapePoints = cachedShape;
        } else {
          shapePoints = await this.transitRepo.getShapePoints(shapeId);
          shapeCache.set(shapeId, shapePoints);
        }
      }

      const interpolated = interpolateTripPosition({
        stopTimes: candidate.stopTimes,
        stopCoords: candidate.stopCoords,
        shape: shapePoints,
        targetStopSequence: candidate.targetStopTime.stopSequence,
        tNowSeconds: candidate.effectiveNowSeconds,
        delaySeconds: traffic.delaySeconds,
      });

      if (!interpolated) {
        continue;
      }

      tracked.push({
        tripId: candidate.trip.tripId,
        routeId: candidate.trip.routeId,
        routeShortName: selection.routeShortName,
        tripHeadsign: candidate.trip.tripHeadsign || selection.tripHeadsign,
        shapeId: candidate.trip.shapeId,
        lat: interpolated.lat,
        lon: interpolated.lon,
        bearing: interpolated.bearing,
        progress: interpolated.progress,
        etaSeconds: interpolated.etaSeconds,
        distanceToTargetMeters: interpolated.distanceToTargetMeters,
        trafficLevel: traffic.level,
        trafficLabel: traffic.label,
        source,
        sourceLabel,
        status: interpolated.status,
      });
    }

    tracked.sort((a, b) => a.etaSeconds - b.etaSeconds);
    return tracked.slice(0, MAX_TRACKED_BUSES);
  }
}
