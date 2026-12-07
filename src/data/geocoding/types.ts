export interface GeocodingPlace {
  id: string;
  label: string;
  subtitle: string;
  lat: number;
  lon: number;
  source: 'local_stop' | 'photon' | 'nominatim' | 'map_pin';
  stopId?: string;
  houseNumber?: string | null;
  isApproximateNumber?: boolean;
  approximateHint?: string | null;
  isPoi?: boolean;
}

export interface GeocodingRequestOptions {
  signal?: AbortSignal;
}

export interface GeocodingProvider {
  search(
    query: string,
    limit?: number,
    options?: GeocodingRequestOptions
  ): Promise<GeocodingPlace[]>;
  reverseGeocode(
    lat: number,
    lon: number,
    options?: GeocodingRequestOptions
  ): Promise<GeocodingPlace>;
}
