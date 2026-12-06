export type StopCategory = 'ti' | 'brt' | 'stop';

export interface Stop {
  stopId: string;
  stopCode: string | null;
  stopName: string;
  stopLat: number;
  stopLon: number;
  locationType: number;
  parentStation?: string | null;
  stopCategory: StopCategory;
}

export interface Route {
  routeId: string;
  routeShortName: string;
  routeLongName: string;
  routeType: number;
  routeColor: string | null;
  routeTextColor: string | null;
}

export interface Trip {
  tripId: string;
  routeId: string;
  serviceId: string;
  tripHeadsign: string;
  directionId: number;
  shapeId: string | null;
}

export interface StopTime {
  tripId: string;
  stopId: string;
  arrivalSeconds: number;
  departureSeconds: number;
  stopSequence: number;
  shapeDistTraveled: number | null;
}

export interface ShapePoint {
  shapeId: string;
  lat: number;
  lon: number;
  sequence: number;
  distTraveled: number | null;
}

export type DayOfWeekKey =
  | 'sunday'
  | 'monday'
  | 'tuesday'
  | 'wednesday'
  | 'thursday'
  | 'friday'
  | 'saturday';

export interface CalendarEntry {
  serviceId: string;
  monday: number;
  tuesday: number;
  wednesday: number;
  thursday: number;
  friday: number;
  saturday: number;
  sunday: number;
  startDate: string;
  endDate: string;
}

export interface CalendarDateEntry {
  serviceId: string;
  date: string;
  exceptionType: number;
}

export interface Arrival {
  tripId: string;
  routeId: string;
  routeShortName: string;
  routeLongName: string;
  tripHeadsign: string;
  directionId: number;
  shapeId: string | null;
  stopId: string;
  stopSequence: number;
  arrivalSeconds: number;
  departureSeconds: number;
  scheduledTime: string;
  etaSeconds: number;
  serviceDateStr: string;
  isPostMidnightService: boolean;
}

export interface ScheduleEntry {
  tripId: string;
  routeId: string;
  routeShortName: string;
  tripHeadsign: string;
  shapeId: string | null;
  directionId: number;
  arrivalSeconds: number;
  scheduledTime: string;
  isPast: boolean;
}

export type TrafficLevel = 'fluid' | 'moderate' | 'intense';

export interface TrafficFactor {
  level: TrafficLevel;
  factor: number;
  delaySeconds: number;
  source: 'external_api' | 'heuristic';
  label: string;
}

export type TrackingSource = 'estimated_traffic' | 'estimated_schedule' | 'realtime';

export type BusMotionStatus = 'in_transit' | 'awaiting_departure' | 'arriving';

export interface TrackedBus {
  tripId: string;
  routeId: string;
  routeShortName: string;
  tripHeadsign: string;
  shapeId: string | null;
  lat: number;
  lon: number;
  bearing: number;
  progress: number;
  etaSeconds: number;
  distanceToTargetMeters: number;
  trafficLevel: TrafficLevel;
  trafficLabel: string;
  source: TrackingSource;
  sourceLabel: string;
  status: BusMotionStatus;
}

export interface FocusSelection {
  stop: Stop;
  routeId: string;
  routeShortName: string;
  routeLongName: string;
  tripHeadsign: string;
  shapeId: string | null;
  directionId: number;
  preferredTripId?: string;
}

export interface BoundingBox {
  minLat: number;
  maxLat: number;
  minLon: number;
  maxLon: number;
}

export interface RouteDirectionInfo {
  route: Route;
  directionId: number;
  directionTag: 'Ida' | 'Volta';
  tripHeadsign: string;
  originStopName: string;
  destinationStopName: string;
  directionLabel: string;
  shapeId: string | null;
  primaryStop: Stop;
}

export interface RoutePreviewState {
  direction: RouteDirectionInfo;
  shape: ShapePoint[];
  stops: Stop[];
}

export type SearchResult =
  | {
      kind: 'stop';
      stop: Stop;
    }
  | ({
      kind: 'route';
    } & RouteDirectionInfo);
