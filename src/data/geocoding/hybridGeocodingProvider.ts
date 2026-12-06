import { RMR_BBOX } from '@/data/db/schema';
import type { TransitRepository } from '@/data/db/transitRepository';
import type { BoundingBox } from '@/domain/models/transit';

import type { GeocodingPlace, GeocodingProvider } from './types';

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    osm_id?: number;
    name?: string;
    street?: string;
    housenumber?: string;
    district?: string;
    suburb?: string;
    city?: string;
    state?: string;
  };
}

interface NominatimItem {
  place_id?: number;
  display_name?: string;
  lat?: string;
  lon?: string;
  name?: string;
  address?: {
    road?: string;
    suburb?: string;
    city?: string;
    town?: string;
  };
}

export interface HybridGeocodingOptions {
  bbox?: BoundingBox;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

function isInsideBbox(lat: number, lon: number, bbox: BoundingBox): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= bbox.minLat &&
    lat <= bbox.maxLat &&
    lon >= bbox.minLon &&
    lon <= bbox.maxLon
  );
}

async function fetchJsonWithTimeout(
  url: string,
  fetchFn: typeof fetch,
  timeoutMs: number,
  headers?: Record<string, string>
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchFn(url, {
      headers,
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

export class HybridGeocodingProvider implements GeocodingProvider {
  private readonly bbox: BoundingBox;
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;

  constructor(
    private readonly transitRepo: TransitRepository,
    options: HybridGeocodingOptions = {}
  ) {
    this.bbox = options.bbox ?? RMR_BBOX;
    this.fetchFn = options.fetchFn ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 3500;
  }

  async search(query: string, limit = 8): Promise<GeocodingPlace[]> {
    const trimmed = query.trim();

    // 1. Paradas e TIs locais no SQLite (funciona 100% offline mesmo com consulta vazia)
    const localResults = await this.transitRepo.searchStopsAndRoutes(trimmed, Math.min(limit, 8));
    const localPlaces: GeocodingPlace[] = [];
    const seenStopIds = new Set<string>();

    for (const item of localResults) {
      if (item.kind === 'stop' && !seenStopIds.has(item.stop.stopId)) {
        seenStopIds.add(item.stop.stopId);
        const catLabel =
          item.stop.stopCategory === 'ti'
            ? 'Terminal Integrado'
            : item.stop.stopCategory === 'brt'
              ? 'Estação BRT'
              : 'Parada de ônibus';
        localPlaces.push({
          id: `stop-${item.stop.stopId}`,
          label: item.stop.stopName,
          subtitle: item.stop.stopCode ? `${catLabel} · Cód. ${item.stop.stopCode}` : catLabel,
          lat: item.stop.stopLat,
          lon: item.stop.stopLon,
          source: 'local_stop',
          stopId: item.stop.stopId,
        });
      }
    }

    if (trimmed.length < 3) {
      return localPlaces.slice(0, limit);
    }

    // 2. Endereços e POIs via Photon (OpenStreetMap gratuito) com fallback para Nominatim
    const remotePlaces = await this.searchRemoteOsm(trimmed, limit);

    const combined = [...localPlaces];
    const seenCoords = new Set<string>(
      localPlaces.map((p) => `${p.lat.toFixed(4)},${p.lon.toFixed(4)}`)
    );

    for (const place of remotePlaces) {
      const coordKey = `${place.lat.toFixed(4)},${place.lon.toFixed(4)}`;
      if (!seenCoords.has(coordKey)) {
        seenCoords.add(coordKey);
        combined.push(place);
      }
    }

    return combined.slice(0, limit);
  }

  private async searchRemoteOsm(query: string, limit: number): Promise<GeocodingPlace[]> {
    const { minLon, minLat, maxLon, maxLat } = this.bbox;
    const encoded = encodeURIComponent(query);

    try {
      const photonUrl = `https://photon.komoot.io/api/?q=${encoded}&bbox=${minLon},${minLat},${maxLon},${maxLat}&limit=${limit}`;
      const data = (await fetchJsonWithTimeout(photonUrl, this.fetchFn, this.timeoutMs)) as {
        features?: PhotonFeature[];
      };

      const mapped = (data.features ?? [])
        .map((f, idx): GeocodingPlace | null => {
          const coords = f.geometry?.coordinates;
          if (!coords || coords.length < 2) return null;
          const [lon, lat] = coords;
          if (!isInsideBbox(lat, lon, this.bbox)) return null;

          const p = f.properties ?? {};
          const streetLine = [p.street, p.housenumber].filter(Boolean).join(', ');
          const label = p.name || streetLine || query;
          const subtitle = [p.district ?? p.suburb, p.city ?? 'Recife / Olinda']
            .filter(Boolean)
            .join(' · ');

          return {
            id: `photon-${p.osm_id ?? idx}`,
            label,
            subtitle: subtitle || 'Recife / Olinda',
            lat,
            lon,
            source: 'photon',
          };
        })
        .filter((item): item is GeocodingPlace => item !== null);

      if (mapped.length > 0) {
        return mapped;
      }
    } catch {
      // Continua para fallback Nominatim
    }

    try {
      const nominatimUrl = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encoded}&countrycodes=br&viewbox=${minLon},${maxLat},${maxLon},${minLat}&bounded=1&limit=${limit}&addressdetails=1`;
      const items = (await fetchJsonWithTimeout(nominatimUrl, this.fetchFn, this.timeoutMs, {
        'User-Agent': 'BusaoRMR/1.0 (Recife-Olinda Transit App)',
      })) as NominatimItem[];

      return items
        .map((item, idx): GeocodingPlace | null => {
          const lat = Number(item.lat);
          const lon = Number(item.lon);
          if (!isInsideBbox(lat, lon, this.bbox)) return null;

          const label =
            item.name ||
            item.address?.road ||
            item.display_name?.split(',')[0]?.trim() ||
            query;
          const subtitle = [
            item.address?.suburb,
            item.address?.city ?? item.address?.town ?? 'Recife / Olinda',
          ]
            .filter(Boolean)
            .join(' · ');

          return {
            id: `nominatim-${item.place_id ?? idx}`,
            label,
            subtitle: subtitle || 'Recife / Olinda',
            lat,
            lon,
            source: 'nominatim',
          };
        })
        .filter((item): item is GeocodingPlace => item !== null);
    } catch {
      // Modo 100% offline mantém apenas sugestões locais do SQLite
      return [];
    }
  }
}
