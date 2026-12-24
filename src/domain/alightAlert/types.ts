import type { ShapePoint, StopCategory } from '@/domain/models/transit';

export interface AlightStopOption {
  stopId: string;
  stopName: string;
  stopLat: number;
  stopLon: number;
  stopCategory: StopCategory;
  stopSequence: number;
  arrivalSeconds: number;
  scheduledTime: string;
  shapeDistTraveled: number | null;
}

export interface AlightTripSequence {
  tripId: string;
  routeId: string;
  routeShortName: string;
  tripHeadsign: string;
  shapeId: string | null;
  boardStopId: string;
  boardStopSequence: number;
  /** Paradas estritamente após a parada de embarque (opções válidas de desembarque). */
  stops: AlightStopOption[];
  /** Sequência completa oficial de stop_times da viagem, ordenada por stop_sequence. */
  allTripStops: AlightStopOption[];
  shape: ShapePoint[];
}

export type AlightAlertStage =
  | 'monitoring'
  | 'approaching'
  | 'imminent'
  | 'arrived'
  | 'off_route';

export type AlightAlertEventKind =
  | 'approaching_alert'
  | 'imminent_alert'
  | 'arrived_alert'
  | 'off_route_detected'
  | 'back_on_route';

export type AlightHapticPattern = 'warning' | 'heavy' | 'success' | 'none';

export interface AlightAlertEvent {
  kind: AlightAlertEventKind;
  title: string;
  body: string;
  hapticPattern: AlightHapticPattern;
}

export interface GpsFix {
  lat: number;
  lon: number;
  accuracyMeters?: number | null;
  timestampMs: number;
}

export interface AlightAlertThresholds {
  approachStops: number;
  approachMeters: number;
  approachHysteresisMeters: number;
  imminentStops: number;
  imminentMeters: number;
  imminentHysteresisMeters: number;
  arrivedMeters: number;
  offRouteMeters: number;
  backOnRouteMeters: number;
  offRouteConsecutiveFixes: number;
  maxAcceptableAccuracyMeters: number;
}

export const DEFAULT_ALIGHT_ALERT_THRESHOLDS: AlightAlertThresholds = {
  approachStops: 2,
  approachMeters: 500,
  approachHysteresisMeters: 140,
  imminentStops: 1,
  imminentMeters: 180,
  imminentHysteresisMeters: 70,
  arrivedMeters: 55,
  offRouteMeters: 350,
  backOnRouteMeters: 220,
  offRouteConsecutiveFixes: 2,
  maxAcceptableAccuracyMeters: 150,
};

export interface ProjectedAlightStop extends AlightStopOption {
  shapeIndex: number;
  distOnPolyline: number;
}

export interface PreparedAlightRouteGeometry {
  routeShortName: string;
  tripId: string;
  polyline: ShapePoint[];
  cumulativeMeters: number[];
  stops: ProjectedAlightStop[];
  boardStop: ProjectedAlightStop;
  targetStop: ProjectedAlightStop;
  totalSegmentMeters: number;
}

export interface AlightMonitorProgress {
  stage: AlightAlertStage;
  stopsRemaining: number;
  distanceRemainingMeters: number;
  lateralOffsetMeters: number;
  nearestStop: AlightStopOption | null;
  targetStop: AlightStopOption;
  isOffRoute: boolean;
  passedTarget: boolean;
  progressPercent: number;
  firedApproaching: boolean;
  firedImminent: boolean;
  firedArrived: boolean;
  consecutiveOffRouteFixes: number;
  lastProjectedDistanceMeters: number | null;
  lastFixTimestampMs: number | null;
  gpsAccuracyMeters: number | null;
}

export interface AlightEvaluationResult {
  state: AlightMonitorProgress;
  events: AlightAlertEvent[];
}
