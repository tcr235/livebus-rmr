import type { BoundingBox } from '@/domain/models/transit';

export const RMR_BBOX: BoundingBox = {
  minLat: -8.175,
  maxLat: -7.935,
  minLon: -35.035,
  maxLon: -34.810,
};

export const RMR_DEFAULT_CENTER = {
  lat: -8.0476,
  lon: -34.8813,
  zoom: 12,
};

export const TRANSIT_TABLES_SQL = `
CREATE TABLE IF NOT EXISTS stops (
  stop_id TEXT PRIMARY KEY,
  stop_code TEXT,
  stop_name TEXT NOT NULL,
  stop_lat REAL NOT NULL,
  stop_lon REAL NOT NULL,
  location_type INTEGER NOT NULL DEFAULT 0,
  parent_station TEXT,
  stop_category TEXT NOT NULL CHECK (stop_category IN ('ti', 'brt', 'stop'))
);

CREATE TABLE IF NOT EXISTS routes (
  route_id TEXT PRIMARY KEY,
  route_short_name TEXT NOT NULL,
  route_long_name TEXT NOT NULL,
  route_type INTEGER NOT NULL DEFAULT 3,
  route_color TEXT,
  route_text_color TEXT
);

CREATE TABLE IF NOT EXISTS calendar (
  service_id TEXT PRIMARY KEY,
  monday INTEGER NOT NULL,
  tuesday INTEGER NOT NULL,
  wednesday INTEGER NOT NULL,
  thursday INTEGER NOT NULL,
  friday INTEGER NOT NULL,
  saturday INTEGER NOT NULL,
  sunday INTEGER NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS calendar_dates (
  service_id TEXT NOT NULL,
  date TEXT NOT NULL,
  exception_type INTEGER NOT NULL,
  PRIMARY KEY (service_id, date)
);

CREATE TABLE IF NOT EXISTS trips (
  trip_id TEXT PRIMARY KEY,
  route_id TEXT NOT NULL,
  service_id TEXT NOT NULL,
  trip_headsign TEXT NOT NULL,
  direction_id INTEGER NOT NULL DEFAULT 0,
  shape_id TEXT
);

CREATE TABLE IF NOT EXISTS stop_times (
  trip_id TEXT NOT NULL,
  stop_id TEXT NOT NULL,
  arrival_seconds INTEGER NOT NULL,
  departure_seconds INTEGER NOT NULL,
  stop_sequence INTEGER NOT NULL,
  shape_dist_traveled REAL
);

CREATE TABLE IF NOT EXISTS shapes (
  shape_id TEXT NOT NULL,
  shape_pt_lat REAL NOT NULL,
  shape_pt_lon REAL NOT NULL,
  shape_pt_sequence INTEGER NOT NULL,
  shape_dist_traveled REAL
);

CREATE TABLE IF NOT EXISTS metadata (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

export const TRANSIT_INDEXES_SQL = `
CREATE INDEX IF NOT EXISTS idx_stops_geo ON stops(stop_lat, stop_lon);
CREATE INDEX IF NOT EXISTS idx_stops_category ON stops(stop_category);
CREATE INDEX IF NOT EXISTS idx_stops_parent ON stops(parent_station);
CREATE INDEX IF NOT EXISTS idx_trips_route ON trips(route_id);
CREATE INDEX IF NOT EXISTS idx_stop_times_stop_time ON stop_times(stop_id, arrival_seconds);
CREATE INDEX IF NOT EXISTS idx_stop_times_trip_seq ON stop_times(trip_id, stop_sequence);
CREATE INDEX IF NOT EXISTS idx_shapes_id_seq ON shapes(shape_id, shape_pt_sequence);
`;

export const TRANSIT_SCHEMA_SQL = `${TRANSIT_TABLES_SQL}\n${TRANSIT_INDEXES_SQL}`;

export const USER_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS user_favorite_stops (
  stop_id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS user_favorite_routes (
  route_id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS user_preferences (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_saved_places (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('home', 'work', 'school', 'other')),
  address TEXT,
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  created_at INTEGER NOT NULL
);
`;
