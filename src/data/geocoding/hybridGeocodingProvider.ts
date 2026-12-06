import { RMR_BBOX } from '@/data/db/schema';
import type { TransitRepository } from '@/data/db/transitRepository';
import { haversineDistanceMeters } from '@/domain/geo/haversine';
import { cleanStopNameForDirection } from '@/domain/gtfs/directionLabel';
import type { BoundingBox } from '@/domain/models/transit';
import { boundingBoxAroundPoint } from '@/domain/routing/walking';

import { expandStreetAbbreviations, parseAddressQuery } from './addressParser';
import type { GeocodingPlace, GeocodingProvider, GeocodingRequestOptions } from './types';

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
    house_number?: string;
    neighbourhood?: string;
    quarter?: string;
    suburb?: string;
    city?: string;
    town?: string;
  };
}

interface NominatimReverseResponse {
  place_id?: number;
  display_name?: string;
  name?: string;
  address?: {
    road?: string;
    house_number?: string;
    neighbourhood?: string;
    quarter?: string;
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

const APPROXIMATE_NUMBER_HINT = 'Número aproximado na via · Ajuste o pino no mapa se precisar';
const USER_AGENT_HEADER = {
  'User-Agent': 'BusaoRMR/1.0 (Recife-Olinda Transit App)',
};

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

function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === 'AbortError';
}

async function fetchJsonWithTimeout(
  url: string,
  fetchFn: typeof fetch,
  timeoutMs: number,
  options: { headers?: Record<string, string>; signal?: AbortSignal } = {}
): Promise<unknown> {
  if (options.signal?.aborted) {
    const abortErr = new Error('Aborted');
    abortErr.name = 'AbortError';
    throw abortErr;
  }

  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  options.signal?.addEventListener('abort', onExternalAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchFn(url, {
      headers: options.headers,
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    return await response.json();
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onExternalAbort);
  }
}

function formatSubtitle(parts: (string | undefined)[]): string {
  const filtered = parts.map((p) => p?.trim()).filter((p): p is string => Boolean(p && p.length > 0));
  const unique: string[] = [];
  for (const part of filtered) {
    if (!unique.some((u) => u.toLowerCase() === part.toLowerCase())) {
      unique.push(part);
    }
  }
  return unique.join(' · ') || 'Recife / Olinda';
}

function appendApproximateNumber(
  place: GeocodingPlace,
  searchedNumber: string,
  fallbackStreet: string
): GeocodingPlace {
  const baseStreet = place.label.replace(/,\s*\d+[a-zA-Z0-9-]*$/, '').trim() || fallbackStreet;
  return {
    ...place,
    id: `${place.id}-approx-${searchedNumber}`,
    label: `${baseStreet}, ${searchedNumber}`,
    houseNumber: searchedNumber,
    isApproximateNumber: true,
    approximateHint: APPROXIMATE_NUMBER_HINT,
  };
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
    this.timeoutMs = options.timeoutMs ?? 4500;
  }

  async search(
    query: string,
    limit = 8,
    options: GeocodingRequestOptions = {}
  ): Promise<GeocodingPlace[]> {
    const externalSignal = options.signal;
    if (externalSignal?.aborted) {
      return [];
    }

    const parsed = parseAddressQuery(query);
    const localQuery = parsed.houseNumber ? parsed.street : parsed.trimmed;

    // 1. Paradas e TIs locais no SQLite (funciona 100% offline mesmo com consulta vazia)
    const localResults = await this.transitRepo.searchStopsAndRoutes(localQuery, Math.min(limit, 8));
    if (externalSignal?.aborted) {
      return [];
    }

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

    if (parsed.trimmed.length < 3) {
      return localPlaces.slice(0, limit);
    }

    // 2. Busca remota em cascata:
    //    Com número -> tenta match exato (Nominatim + Photon); se não achar housenumber exato,
    //    retenta na via e marca como aproximado.
    let remotePlaces: GeocodingPlace[] = [];
    if (parsed.houseNumber) {
      const [nominatimExact, photonExact] = await Promise.all([
        this.queryNominatim(parsed.normalizedFullQuery, limit, externalSignal),
        this.queryPhoton(parsed.normalizedFullQuery, limit, externalSignal),
      ]);

      if (externalSignal?.aborted) {
        return [];
      }

      const exactNumberMatches = [...nominatimExact, ...photonExact].filter(
        (p) => Boolean(p.houseNumber && p.houseNumber.trim().length > 0)
      );

      if (exactNumberMatches.length > 0) {
        remotePlaces = exactNumberMatches.map((p) => ({
          ...p,
          isApproximateNumber: false,
          approximateHint: null,
        }));
      } else {
        // Fallback: busca logradouro sem número para aproximação na via
        const baseCandidates =
          nominatimExact.length > 0 || photonExact.length > 0
            ? [...photonExact, ...nominatimExact]
            : await this.searchRemoteUnnumbered(parsed.streetOnlyQuery, limit, externalSignal);

        if (externalSignal?.aborted) {
          return [];
        }

        const displayStreet = expandStreetAbbreviations(parsed.street);
        remotePlaces = baseCandidates.map((place) =>
          appendApproximateNumber(place, parsed.houseNumber!, displayStreet)
        );
      }
    } else {
      remotePlaces = await this.searchRemoteUnnumbered(
        parsed.streetOnlyQuery || parsed.trimmed,
        limit,
        externalSignal
      );
    }

    if (externalSignal?.aborted) {
      return [];
    }

    // Com número predial explícito, prioriza o endereço numerado antes das paradas locais próximas
    const combined: GeocodingPlace[] = parsed.houseNumber ? [] : [...localPlaces];
    const seenKeys = new Set<string>(
      combined.map((p) => `${p.lat.toFixed(4)},${p.lon.toFixed(4)}`)
    );

    for (const place of remotePlaces) {
      const coordKey = `${place.lat.toFixed(4)},${place.lon.toFixed(4)}`;
      if (!seenKeys.has(coordKey)) {
        seenKeys.add(coordKey);
        combined.push(place);
      }
    }

    if (parsed.houseNumber) {
      for (const local of localPlaces) {
        const coordKey = `${local.lat.toFixed(4)},${local.lon.toFixed(4)}`;
        if (!seenKeys.has(coordKey)) {
          seenKeys.add(coordKey);
          combined.push(local);
        }
      }
    }

    return combined.slice(0, limit);
  }

  async reverseGeocode(
    lat: number,
    lon: number,
    options: GeocodingRequestOptions = {}
  ): Promise<GeocodingPlace> {
    const externalSignal = options.signal;

    // 1. Tenta Photon Reverse
    try {
      const photonUrl = `https://photon.komoot.io/reverse?lon=${lon}&lat=${lat}&limit=1`;
      const data = (await fetchJsonWithTimeout(photonUrl, this.fetchFn, this.timeoutMs, {
        signal: externalSignal,
      })) as { features?: PhotonFeature[] };

      const feature = data.features?.[0];
      const p = feature?.properties;
      if (p) {
        const streetLine = p.street
          ? p.housenumber
            ? `${p.street}, ${p.housenumber}`
            : p.street
          : p.name;
        if (streetLine) {
          return {
            id: `reverse-photon-${lat.toFixed(5)},${lon.toFixed(5)}`,
            label: streetLine,
            subtitle: formatSubtitle([p.district ?? p.suburb, p.city ?? 'Recife / Olinda']),
            lat,
            lon,
            source: 'photon',
            houseNumber: p.housenumber ?? null,
            isApproximateNumber: false,
          };
        }
      }
    } catch (err) {
      if (isAbortError(err) && externalSignal?.aborted) {
        throw err;
      }
    }

    // 2. Fallback Nominatim Reverse
    try {
      const nominatimUrl = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}&addressdetails=1&zoom=18`;
      const data = (await fetchJsonWithTimeout(nominatimUrl, this.fetchFn, this.timeoutMs, {
        headers: USER_AGENT_HEADER,
        signal: externalSignal,
      })) as NominatimReverseResponse;

      const addr = data.address;
      const roadLine = addr?.road
        ? addr.house_number
          ? `${addr.road}, ${addr.house_number}`
          : addr.road
        : data.name || data.display_name?.split(',')[0]?.trim();

      if (roadLine) {
        return {
          id: `reverse-nominatim-${lat.toFixed(5)},${lon.toFixed(5)}`,
          label: roadLine,
          subtitle: formatSubtitle([
            addr?.suburb ?? addr?.neighbourhood ?? addr?.quarter,
            addr?.city ?? addr?.town ?? 'Recife / Olinda',
          ]),
          lat,
          lon,
          source: 'nominatim',
          houseNumber: addr?.house_number ?? null,
          isApproximateNumber: false,
        };
      }
    } catch (err) {
      if (isAbortError(err) && externalSignal?.aborted) {
        throw err;
      }
    }

    // 3. Fallback offline: parada mais próxima no SQLite ou coordenadas
    return this.buildOfflineReverseFallback(lat, lon);
  }

  private async buildOfflineReverseFallback(lat: number, lon: number): Promise<GeocodingPlace> {
    try {
      const box = boundingBoxAroundPoint(lat, lon, 600);
      const nearby = await this.transitRepo.getStopsInBoundingBox(box);
      let closestStop = nearby[0];
      let closestMeters = Number.POSITIVE_INFINITY;

      for (const stop of nearby) {
        const dist = haversineDistanceMeters(lat, lon, stop.stopLat, stop.stopLon);
        if (dist < closestMeters) {
          closestMeters = dist;
          closestStop = stop;
        }
      }

      if (closestStop && closestMeters <= 600) {
        return {
          id: `pin-near-${closestStop.stopId}`,
          label: `Próximo a ${cleanStopNameForDirection(closestStop.stopName)}`,
          subtitle: `${Math.round(closestMeters)} m · ${lat.toFixed(4)}, ${lon.toFixed(4)}`,
          lat,
          lon,
          source: 'map_pin',
        };
      }
    } catch {
      // Ignora erro ao consultar SQLite e cai nas coordenadas puras
    }

    return {
      id: `pin-coords-${lat.toFixed(5)},${lon.toFixed(5)}`,
      label: `Ponto no mapa (${lat.toFixed(4)}, ${lon.toFixed(4)})`,
      subtitle: 'Localização selecionada no mapa',
      lat,
      lon,
      source: 'map_pin',
    };
  }

  private async searchRemoteUnnumbered(
    query: string,
    limit: number,
    signal?: AbortSignal
  ): Promise<GeocodingPlace[]> {
    const photon = await this.queryPhoton(query, limit, signal);
    if (photon.length > 0 || signal?.aborted) {
      return photon;
    }
    return this.queryNominatim(query, limit, signal);
  }

  private async queryPhoton(
    query: string,
    limit: number,
    signal?: AbortSignal
  ): Promise<GeocodingPlace[]> {
    const { minLon, minLat, maxLon, maxLat } = this.bbox;
    const encoded = encodeURIComponent(query);

    try {
      const photonUrl = `https://photon.komoot.io/api/?q=${encoded}&bbox=${minLon},${minLat},${maxLon},${maxLat}&limit=${limit}`;
      const data = (await fetchJsonWithTimeout(photonUrl, this.fetchFn, this.timeoutMs, {
        signal,
      })) as { features?: PhotonFeature[] };

      return (data.features ?? [])
        .map((f, idx): GeocodingPlace | null => {
          const coords = f.geometry?.coordinates;
          if (!coords || coords.length < 2) return null;
          const [lon, lat] = coords;
          if (!isInsideBbox(lat, lon, this.bbox)) return null;

          const p = f.properties ?? {};
          const streetWithNumber = p.street
            ? p.housenumber
              ? `${p.street}, ${p.housenumber}`
              : p.street
            : undefined;
          const label = streetWithNumber || p.name || query;
          const subtitle = formatSubtitle([
            p.district ?? p.suburb,
            p.city ?? 'Recife / Olinda',
          ]);

          return {
            id: `photon-${p.osm_id ?? idx}-${p.housenumber ?? 's'}`,
            label,
            subtitle,
            lat,
            lon,
            source: 'photon',
            houseNumber: p.housenumber ?? null,
          };
        })
        .filter((item): item is GeocodingPlace => item !== null);
    } catch {
      return [];
    }
  }

  private async queryNominatim(
    query: string,
    limit: number,
    signal?: AbortSignal
  ): Promise<GeocodingPlace[]> {
    const { minLon, minLat, maxLon, maxLat } = this.bbox;
    const encoded = encodeURIComponent(query);

    try {
      const nominatimUrl = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encoded}&countrycodes=br&viewbox=${minLon},${maxLat},${maxLon},${minLat}&bounded=1&limit=${limit}&addressdetails=1`;
      const items = (await fetchJsonWithTimeout(nominatimUrl, this.fetchFn, this.timeoutMs, {
        headers: USER_AGENT_HEADER,
        signal,
      })) as NominatimItem[];

      return items
        .map((item, idx): GeocodingPlace | null => {
          const lat = Number(item.lat);
          const lon = Number(item.lon);
          if (!isInsideBbox(lat, lon, this.bbox)) return null;

          const addr = item.address;
          const roadLine = addr?.road
            ? addr.house_number
              ? `${addr.road}, ${addr.house_number}`
              : addr.road
            : undefined;

          const label =
            roadLine ||
            item.name ||
            item.display_name?.split(',')[0]?.trim() ||
            query;
          const subtitle = formatSubtitle([
            addr?.suburb ?? addr?.neighbourhood ?? addr?.quarter,
            addr?.city ?? addr?.town ?? 'Recife / Olinda',
          ]);

          return {
            id: `nominatim-${item.place_id ?? idx}-${addr?.house_number ?? 's'}`,
            label,
            subtitle,
            lat,
            lon,
            source: 'nominatim',
            houseNumber: addr?.house_number ?? null,
          };
        })
        .filter((item): item is GeocodingPlace => item !== null);
    } catch {
      return [];
    }
  }
}
