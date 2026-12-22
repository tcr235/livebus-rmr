export interface BikeStation {
  id: string;
  name: string;
  lat: number;
  lon: number;
  freeBikes: number;
  emptySlots: number;
  address: string;
  lastUpdated: number;
  isRealtime: boolean;
}

export interface BikeStationsResult {
  stations: BikeStation[];
  isOfflineCache: boolean;
  lastUpdated: number | null;
}

export type CyclingSegmentKind = 'ciclovia' | 'ciclofaixa';

export interface ScooterVehicle {
  id: string;
  lat: number;
  lon: number;
  batteryPercent: number | null;
  providerName: string;
  isReserved: boolean;
  isDisabled: boolean;
}

export interface MapLayerVisibility {
  stops: boolean;
  bikeStations: boolean;
  cyclingNetwork: boolean;
  scooters: boolean;
}

export const DEFAULT_MAP_LAYERS: MapLayerVisibility = {
  stops: true,
  bikeStations: false,
  cyclingNetwork: false,
  scooters: false,
};
