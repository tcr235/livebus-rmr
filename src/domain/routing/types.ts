import type { BikeStation } from '@/domain/models/micromobility';
import type { BoundingBox, DayOfWeekKey, ShapePoint, Stop, StopTime } from '@/domain/models/transit';

export interface RouteEndpoint {
  label: string;
  subtitle?: string;
  lat: number;
  lon: number;
  stopId?: string;
  isCurrentLocation?: boolean;
}

export interface WalkLeg {
  kind: 'walk';
  fromLabel: string;
  toLabel: string;
  fromLat: number;
  fromLon: number;
  toLat: number;
  toLon: number;
  distanceMeters: number;
  durationSeconds: number;
  isTransfer: boolean;
  isInsideTi?: boolean;
  geometry?: { lat: number; lon: number }[];
  isExactFootRoute?: boolean;
}

export interface BusLeg {
  kind: 'bus';
  routeId: string;
  routeShortName: string;
  routeLongName: string;
  tripId: string;
  directionId: number;
  directionTag: 'Ida' | 'Volta';
  tripHeadsign: string;
  shapeId: string | null;
  boardStop: Stop;
  alightStop: Stop;
  boardSeconds: number;
  alightSeconds: number;
  boardTime: string;
  alightTime: string;
  durationSeconds: number;
  stopCount: number;
  geometry: { lat: number; lon: number }[];
}

export interface BikeLeg {
  kind: 'bike';
  fromStation: BikeStation;
  toStation: BikeStation;
  distanceMeters: number;
  durationSeconds: number;
  geometry?: { lat: number; lon: number }[];
  isExactBikeRoute?: boolean;
}

export type ItineraryLeg = WalkLeg | BusLeg | BikeLeg;

export type FareIntegrationKind =
  | 'direct'
  | 'physical_ti'
  | 'temporal_vem'
  | 'no_integration';

export interface FareIntegrationInfo {
  kind: FareIntegrationKind;
  fareCount: number;
  isSingleFare: boolean;
  hasBikeRental?: boolean;
  badgeLabel: string;
  badgeTone: 'success' | 'info' | 'warning';
  note: string | null;
}

export type RouteHighlightTag = 'fastest' | 'fewest_buses' | 'direct' | 'single_fare';

export interface PlannedItinerary {
  id: string;
  legs: ItineraryLeg[];
  totalDurationSeconds: number;
  totalWalkMeters: number;
  totalWalkSeconds: number;
  busCount: number;
  transfersCount: number;
  departureSeconds: number;
  arrivalSeconds: number;
  departureTime: string;
  arrivalTime: string;
  fareInfo: FareIntegrationInfo;
  scoreSeconds: number;
  highlights: RouteHighlightTag[];
  isMultimodalBike?: boolean;
  isNextShiftFallback?: boolean;
  scheduleNotice?: string | null;
}

export interface RoutePlanRequest {
  origin: RouteEndpoint;
  destination: RouteEndpoint;
  now: Date;
  maxWalkKm: number | null;
  onlySingleFare?: boolean;
  maxTransfers?: number;
  maxResults?: number;
}

export interface RoutingDepartureCandidate {
  tripId: string;
  routeId: string;
  routeShortName: string;
  routeLongName: string;
  directionId: number;
  tripHeadsign: string;
  shapeId: string | null;
  boardStopId: string;
  boardStopSequence: number;
  arrivalSeconds: number;
  departureSeconds: number;
}

export interface RoutingTripDetails {
  tripId: string;
  stopTimes: StopTime[];
  stopsById: Map<string, Stop>;
}

export interface RoutePattern {
  routeId: string;
  routeShortName: string;
  routeLongName: string;
  directionId: number;
  tripHeadsign: string;
  shapeId: string | null;
  stopIds: string[];
  stopSeqs: number[];
  avgOffsetSeconds: number[];
}

export interface RoutingPatternNetwork {
  stopsById: Map<string, Stop>;
  patterns: RoutePattern[];
}

export interface RoutingDataSource {
  getStopsInBoundingBox: (bbox: BoundingBox) => Promise<Stop[]>;
  getSiblingStationStops: (stopIds: readonly string[]) => Promise<Stop[]>;
  getActiveServiceIdsForDate: (dateStr: string, dayOfWeek: DayOfWeekKey) => Promise<string[]>;
  getUpcomingDeparturesFromStops: (params: {
    stopIds: readonly string[];
    serviceIds: readonly string[];
    minDepartureSeconds: number;
    maxDepartureSeconds: number;
  }) => Promise<RoutingDepartureCandidate[]>;
  getTripStopTimesWithStops: (tripIds: readonly string[]) => Promise<Map<string, RoutingTripDetails>>;
  getShapePoints: (shapeId: string) => Promise<ShapePoint[]>;
  getRoutePatternNetwork?: () => Promise<RoutingPatternNetwork>;
  getNextDepartureForRouteStop?: (params: {
    routeId: string;
    directionId: number;
    stopId: string;
    serviceIds: readonly string[];
    minDepartureSeconds: number;
    maxDepartureSeconds: number;
  }) => Promise<RoutingDepartureCandidate | null>;
  getTripStopTimesForPair?: (params: {
    tripId: string;
    boardStopSequence: number;
    alightStopId: string;
  }) => Promise<{
    alightSeconds: number;
    alightStopSequence: number;
    stopTimes: StopTime[];
    stopsById: Map<string, Stop>;
  } | null>;
}
