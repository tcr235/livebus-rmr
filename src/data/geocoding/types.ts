export interface GeocodingPlace {
  id: string;
  label: string;
  subtitle: string;
  lat: number;
  lon: number;
  source: 'local_stop' | 'photon' | 'nominatim';
  stopId?: string;
}

export interface GeocodingProvider {
  search(query: string, limit?: number): Promise<GeocodingPlace[]>;
}
