import { haversineDistanceMeters } from '@/domain/geo/haversine';
import type { TrackedBus } from '@/domain/models/transit';

import type { BusTrackingProvider, BusTrackingQuery } from './types';

interface GtfsRtVehicleJson {
  tripId?: string;
  routeId?: string;
  routeShortName?: string;
  lat?: number;
  lon?: number;
  bearing?: number;
  etaSeconds?: number;
}

export interface GtfsRtTrackingProviderOptions {
  feedUrl?: string;
  fetchFn?: typeof fetch;
  fallbackProvider: BusTrackingProvider;
}

const MAX_TRACKED_BUSES = 2;

export class GtfsRtTrackingProvider implements BusTrackingProvider {
  private readonly feedUrl: string;
  private readonly fetchFn: typeof fetch;
  private readonly fallbackProvider: BusTrackingProvider;

  constructor(options: GtfsRtTrackingProviderOptions) {
    this.feedUrl = (options.feedUrl ?? process.env.EXPO_PUBLIC_GTFS_RT_URL ?? '').trim();
    this.fetchFn = options.fetchFn ?? fetch;
    this.fallbackProvider = options.fallbackProvider;
  }

  async getTrackedBuses(query: BusTrackingQuery): Promise<TrackedBus[]> {
    if (!this.feedUrl) {
      return this.fallbackProvider.getTrackedBuses(query);
    }

    try {
      const url = new URL(this.feedUrl);
      url.searchParams.set('routeId', query.selection.routeId);
      url.searchParams.set('stopId', query.selection.stop.stopId);

      const response = await this.fetchFn(url.toString());
      if (!response.ok) {
        return this.fallbackProvider.getTrackedBuses(query);
      }

      const payload = (await response.json()) as { vehicles?: GtfsRtVehicleJson[] };
      const vehicles = Array.isArray(payload.vehicles) ? payload.vehicles : [];
      const matching = vehicles.filter(
        (v) =>
          typeof v.lat === 'number' &&
          typeof v.lon === 'number' &&
          (!v.routeId || v.routeId === query.selection.routeId)
      );

      if (matching.length === 0) {
        return this.fallbackProvider.getTrackedBuses(query);
      }

      const mapped: TrackedBus[] = matching.map((v, idx) => {
        const dist = Math.round(
          haversineDistanceMeters(
            v.lat!,
            v.lon!,
            query.selection.stop.stopLat,
            query.selection.stop.stopLon
          )
        );
        const etaSeconds =
          typeof v.etaSeconds === 'number' && Number.isFinite(v.etaSeconds)
            ? Math.max(0, Math.round(v.etaSeconds))
            : Math.round(dist / 6.5);

        return {
          tripId: v.tripId ?? `RT_${query.selection.routeId}_${idx}`,
          routeId: query.selection.routeId,
          routeShortName: v.routeShortName ?? query.selection.routeShortName,
          tripHeadsign: query.selection.tripHeadsign,
          shapeId: query.selection.shapeId,
          lat: v.lat!,
          lon: v.lon!,
          bearing: typeof v.bearing === 'number' ? v.bearing : 0,
          progress: 0.5,
          etaSeconds,
          distanceToTargetMeters: dist,
          trafficLevel: 'fluid',
          trafficLabel: 'Telemetria GPS',
          source: 'realtime',
          sourceLabel: 'Tempo Real',
          status: etaSeconds <= 60 ? 'arriving' : 'in_transit',
        };
      });

      mapped.sort((a, b) => a.etaSeconds - b.etaSeconds);
      return mapped.slice(0, MAX_TRACKED_BUSES);
    } catch {
      return this.fallbackProvider.getTrackedBuses(query);
    }
  }
}
