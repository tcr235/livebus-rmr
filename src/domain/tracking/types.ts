import type { FocusSelection, TrackedBus, TrafficFactor } from '@/domain/models/transit';

export interface TrafficQueryContext {
  lat?: number;
  lon?: number;
  now: Date;
  signal?: AbortSignal;
}

export interface TrafficFactorProvider {
  getTrafficFactor(context: TrafficQueryContext): Promise<TrafficFactor>;
}

export interface BusTrackingQuery {
  selection: FocusSelection;
  now: Date;
}

export interface BusTrackingProvider {
  getTrackedBuses(query: BusTrackingQuery): Promise<TrackedBus[]>;
}
