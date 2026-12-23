import { RMR_BBOX } from '@/data/db/schema';
import type { TransitRepository } from '@/data/db/transitRepository';
import {
  fetchJsonWithResilience,
  isAbortError,
  LruTtlCache,
  type ResilientRetryOptions,
} from '@/data/http';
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
  namedetails?: {
    name?: string;
    'name:pt'?: string;
    short_name?: string;
  };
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
  namedetails?: {
    name?: string;
    'name:pt'?: string;
  };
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
  cacheTtlMs?: number;
  maxCacheEntries?: number;
  nowFn?: () => number;
  retryOptions?: ResilientRetryOptions;
}

const DEFAULT_CACHE_TTL_MS = 5 * 60 * 1000;
const DEFAULT_MAX_CACHE_ENTRIES = 100;

const APPROXIMATE_NUMBER_HINT = 'Número aproximado na via · Ajuste o pino no mapa se precisar';
const USER_AGENT_HEADER = {
  'User-Agent': 'BusaoRMR/1.0 (Recife-Olinda Transit App)',
};
const RMR_CENTER_BIAS = { lat: -8.05, lon: -34.9 };

const RMR_ACRONYM_EXPANSIONS: Record<string, string> = {
  cin: 'Centro de Informática UFPE Recife',
  ufpe: 'UFPE Recife',
  upe: 'UPE Recife',
  ufrpe: 'UFRPE Recife',
  ifpe: 'IFPE Recife',
  imip: 'IMIP Recife',
  unicap: 'UNICAP Recife',
  hcp: 'Hospital de Câncer de Pernambuco Recife',
  hr: 'Hospital da Restauração Recife',
  cesar: 'CESAR School Recife',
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

function normalizeForComparison(text: string): string {
  return expandStreetAbbreviations(text)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isDistinctPoiName(
  rawName: string | undefined,
  rawRoad: string | undefined,
  houseNumber: string | undefined
): boolean {
  const name = rawName?.trim();
  if (!name || /^\d+[a-zA-Z]?$/.test(name)) {
    return false;
  }
  const normName = normalizeForComparison(name);
  if (!normName) return false;
  if (!rawRoad) return true;

  const normRoad = normalizeForComparison(rawRoad);
  const normRoadNum = houseNumber
    ? normalizeForComparison(`${rawRoad} ${houseNumber}`)
    : '';
  return normName !== normRoad && normName !== normRoadNum;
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

function formatPhotonOrNominatimPlace(params: {
  id: string;
  source: 'photon' | 'nominatim';
  lat: number;
  lon: number;
  rawName?: string;
  road?: string;
  houseNumber?: string;
  neighborhood?: string;
  city?: string;
  fallbackQuery: string;
}): GeocodingPlace {
  const streetWithNumber = params.road
    ? params.houseNumber
      ? `${params.road}, ${params.houseNumber}`
      : params.road
    : undefined;
  const poi = isDistinctPoiName(params.rawName, params.road, params.houseNumber);

  if (poi && params.rawName) {
    return {
      id: params.id,
      label: params.rawName.trim(),
      subtitle: formatSubtitle([streetWithNumber, params.neighborhood, params.city ?? 'Recife / Olinda']),
      lat: params.lat,
      lon: params.lon,
      source: params.source,
      houseNumber: params.houseNumber ?? null,
      isPoi: true,
    };
  }

  return {
    id: params.id,
    label: streetWithNumber || params.rawName?.trim() || params.fallbackQuery,
    subtitle: formatSubtitle([params.neighborhood, params.city ?? 'Recife / Olinda']),
    lat: params.lat,
    lon: params.lon,
    source: params.source,
    houseNumber: params.houseNumber ?? null,
    isPoi: false,
  };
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
    isPoi: false,
  };
}

function deduplicateRemotePlaces(
  places: readonly GeocodingPlace[],
  query: string
): GeocodingPlace[] {
  const normQuery = normalizeForComparison(query);
  const queryTokens = normQuery.split(' ').filter((t) => t.length >= 2);
  const deduped: GeocodingPlace[] = [];

  for (const place of places) {
    const normLabel = normalizeForComparison(place.label);
    const matchIdx = deduped.findIndex((existing) => {
      const dist = haversineDistanceMeters(existing.lat, existing.lon, place.lat, place.lon);
      if (dist > 50) return false;
      if (dist <= 30) return true;
      const existingNorm = normalizeForComparison(existing.label);
      return (
        existingNorm === normLabel ||
        existingNorm.includes(normLabel) ||
        normLabel.includes(existingNorm)
      );
    });

    if (matchIdx === -1) {
      deduped.push(place);
    } else {
      const existing = deduped[matchIdx]!;
      // Mantém preferencialmente o resultado com título completo de POI
      if (!existing.isPoi && place.isPoi) {
        deduped[matchIdx] = place;
      }
    }
  }

  // Ordena priorizando POIs/locais cujo título bate com o termo digitado
  return deduped.sort((a, b) => {
    const scoreOf = (item: GeocodingPlace) => {
      const norm = normalizeForComparison(item.label);
      let s = item.isPoi ? 2 : 0;
      if (normQuery && norm === normQuery) s += 6;
      else if (normQuery && norm.startsWith(normQuery)) s += 4;
      else if (queryTokens.length > 0 && queryTokens.every((t) => norm.includes(t))) s += 3;
      return s;
    };
    return scoreOf(b) - scoreOf(a);
  });
}

export class HybridGeocodingProvider implements GeocodingProvider {
  private readonly bbox: BoundingBox;
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;
  private readonly nowFn: () => number;
  private readonly retryOptions?: ResilientRetryOptions;
  private readonly remoteSearchCache: LruTtlCache<string, GeocodingPlace[]>;
  private readonly reverseCache: LruTtlCache<string, GeocodingPlace>;

  constructor(
    private readonly transitRepo: TransitRepository,
    options: HybridGeocodingOptions = {}
  ) {
    this.bbox = options.bbox ?? RMR_BBOX;
    this.fetchFn = options.fetchFn ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 4500;
    this.nowFn = options.nowFn ?? Date.now;
    this.retryOptions = options.retryOptions;
    const maxEntries = options.maxCacheEntries ?? DEFAULT_MAX_CACHE_ENTRIES;
    const ttlMs = options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;
    this.remoteSearchCache = new LruTtlCache<string, GeocodingPlace[]>({
      maxEntries,
      ttlMs,
      nowFn: this.nowFn,
    });
    this.reverseCache = new LruTtlCache<string, GeocodingPlace>({
      maxEntries,
      ttlMs,
      nowFn: this.nowFn,
    });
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
          isPoi: item.stop.stopCategory !== 'stop',
        });
      }
    }

    if (parsed.trimmed.length < 2) {
      return localPlaces.slice(0, limit);
    }

    // 2. Busca remota em cascata:
    //    Com número -> tenta match exato (Nominatim + Photon); se não achar housenumber exato,
    //    retenta na via e marca como aproximado.
    //    Sem número -> consulta Photon + Nominatim em paralelo preservando nomes de POIs/locais.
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
      remotePlaces = await this.searchRemoteWithPoiBias(
        parsed.streetOnlyQuery || parsed.trimmed,
        limit,
        externalSignal
      );
    }

    if (externalSignal?.aborted) {
      return [];
    }

    // Com número predial explícito, prioriza o endereço numerado antes das paradas locais próximas
    if (parsed.houseNumber) {
      const combined = [...remotePlaces];
      const seenKeys = new Set(combined.map((p) => `${p.lat.toFixed(4)},${p.lon.toFixed(4)}`));
      for (const local of localPlaces) {
        const key = `${local.lat.toFixed(4)},${local.lon.toFixed(4)}`;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          combined.push(local);
        }
      }
      return combined.slice(0, limit);
    }

    // Para locais/POIs e paradas sem número: mantém POIs em destaque junto com paradas/TIs
    const combined: GeocodingPlace[] = [];
    const seenKeys = new Set<string>();
    const normQuery = normalizeForComparison(parsed.trimmed);

    const pushUnique = (place: GeocodingPlace) => {
      const nearDup = combined.some(
        (c) =>
          haversineDistanceMeters(c.lat, c.lon, place.lat, place.lon) < 40 &&
          normalizeForComparison(c.label) === normalizeForComparison(place.label)
      );
      const coordKey = `${place.lat.toFixed(4)},${place.lon.toFixed(4)}`;
      if (!nearDup && !seenKeys.has(coordKey)) {
        seenKeys.add(coordKey);
        combined.push(place);
      }
    };

    const exactLocalStops = localPlaces.filter((l) =>
      normalizeForComparison(l.label).includes(normQuery)
    );
    const otherLocalStops = localPlaces.filter(
      (l) => !normalizeForComparison(l.label).includes(normQuery)
    );

    // TIs/Paradas que batem exatamente + POIs remotos que batem com o nome
    const topPois = remotePlaces.filter((p) => p.isPoi);
    const otherRemote = remotePlaces.filter((p) => !p.isPoi);

    for (const p of topPois) pushUnique(p);
    for (const l of exactLocalStops) pushUnique(l);
    for (const p of otherRemote) pushUnique(p);
    for (const l of otherLocalStops) pushUnique(l);

    return combined.slice(0, limit);
  }

  async reverseGeocode(
    lat: number,
    lon: number,
    options: GeocodingRequestOptions = {}
  ): Promise<GeocodingPlace> {
    const externalSignal = options.signal;
    const cacheKey = `${lat.toFixed(5)},${lon.toFixed(5)}`;
    const cached = this.reverseCache.get(cacheKey);
    if (cached) {
      return cached;
    }

    // 1. Tenta Photon Reverse
    try {
      const photonUrl = `https://photon.komoot.io/reverse?lon=${lon}&lat=${lat}&limit=1`;
      const data = await fetchJsonWithResilience<{ features?: PhotonFeature[] }>(photonUrl, {
        fetchFn: this.fetchFn,
        timeoutMs: this.timeoutMs,
        signal: externalSignal,
        nowFn: this.nowFn,
        ...this.retryOptions,
      });

      const p = data.features?.[0]?.properties;
      if (p) {
        const streetLine = p.street
          ? p.housenumber
            ? `${p.street}, ${p.housenumber}`
            : p.street
          : undefined;
        const poi = isDistinctPoiName(p.name, p.street, p.housenumber);
        const label = poi && p.name ? p.name : streetLine || p.name;
        if (label) {
          const place: GeocodingPlace = {
            id: `reverse-photon-${lat.toFixed(5)},${lon.toFixed(5)}`,
            label,
            subtitle: formatSubtitle([
              poi ? streetLine : undefined,
              p.district ?? p.suburb,
              p.city ?? 'Recife / Olinda',
            ]),
            lat,
            lon,
            source: 'photon',
            houseNumber: p.housenumber ?? null,
            isApproximateNumber: false,
            isPoi: poi,
          };
          this.reverseCache.set(cacheKey, place);
          return place;
        }
      }
    } catch (err) {
      if (isAbortError(err) && externalSignal?.aborted) {
        throw err;
      }
    }

    // 2. Fallback Nominatim Reverse
    try {
      const nominatimUrl = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}&addressdetails=1&namedetails=1&zoom=18`;
      const data = await fetchJsonWithResilience<NominatimReverseResponse>(nominatimUrl, {
        fetchFn: this.fetchFn,
        timeoutMs: this.timeoutMs,
        headers: USER_AGENT_HEADER,
        signal: externalSignal,
        nowFn: this.nowFn,
        ...this.retryOptions,
      });

      const addr = data.address;
      const roadLine = addr?.road
        ? addr.house_number
          ? `${addr.road}, ${addr.house_number}`
          : addr.road
        : undefined;
      const poiName = data.namedetails?.['name:pt'] || data.namedetails?.name || data.name;
      const poi = isDistinctPoiName(poiName, addr?.road, addr?.house_number);
      const label =
        (poi && poiName) || roadLine || data.display_name?.split(',')[0]?.trim();

      if (label) {
        const place: GeocodingPlace = {
          id: `reverse-nominatim-${lat.toFixed(5)},${lon.toFixed(5)}`,
          label,
          subtitle: formatSubtitle([
            poi ? roadLine : undefined,
            addr?.suburb ?? addr?.neighbourhood ?? addr?.quarter,
            addr?.city ?? addr?.town ?? 'Recife / Olinda',
          ]),
          lat,
          lon,
          source: 'nominatim',
          houseNumber: addr?.house_number ?? null,
          isApproximateNumber: false,
          isPoi: poi,
        };
        this.reverseCache.set(cacheKey, place);
        return place;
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

  private async searchRemoteWithPoiBias(
    query: string,
    limit: number,
    signal?: AbortSignal
  ): Promise<GeocodingPlace[]> {
    const [photon, nominatim] = await Promise.all([
      this.queryPhoton(query, Math.max(limit, 8), signal),
      this.queryNominatim(query, Math.max(limit, 8), signal),
    ]);

    if (signal?.aborted) {
      return [];
    }

    let merged = deduplicateRemotePlaces([...photon, ...nominatim], query);

    // Para siglas locais curtas (ex.: CIn, UFPE, UPE, IMIP) ou retorno vazio, força viés Recife
    const norm = normalizeForComparison(query);
    const acronymQuery = RMR_ACRONYM_EXPANSIONS[norm];
    const hasRelevantHit = merged.some(
      (p) => p.isPoi || normalizeForComparison(p.label).includes(norm)
    );
    if ((merged.length === 0 || (acronymQuery && !hasRelevantHit)) && !signal?.aborted) {
      const biasedQuery = acronymQuery ?? `${query} Recife`;
      const [photonBiased, nomBiased] = await Promise.all([
        this.queryPhoton(biasedQuery, limit, signal),
        this.queryNominatim(biasedQuery, limit, signal),
      ]);
      if (!signal?.aborted) {
        merged = deduplicateRemotePlaces([...merged, ...photonBiased, ...nomBiased], query);
      }
    }

    return merged;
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
    const cacheKey = `photon:${normalizeForComparison(query)}:${limit}`;
    const cached = this.remoteSearchCache.get(cacheKey);
    if (cached) {
      return cached;
    }

    const { minLon, minLat, maxLon, maxLat } = this.bbox;
    const encoded = encodeURIComponent(query);

    try {
      const photonUrl = `https://photon.komoot.io/api/?q=${encoded}&lat=${RMR_CENTER_BIAS.lat}&lon=${RMR_CENTER_BIAS.lon}&bbox=${minLon},${minLat},${maxLon},${maxLat}&limit=${limit}`;
      const data = await fetchJsonWithResilience<{ features?: PhotonFeature[] }>(photonUrl, {
        fetchFn: this.fetchFn,
        timeoutMs: this.timeoutMs,
        signal,
        nowFn: this.nowFn,
        ...this.retryOptions,
      });

      const results = (data.features ?? [])
        .map((f, idx): GeocodingPlace | null => {
          const coords = f.geometry?.coordinates;
          if (!coords || coords.length < 2) return null;
          const [lon, lat] = coords;
          if (!isInsideBbox(lat, lon, this.bbox)) return null;

          const p = f.properties ?? {};
          return formatPhotonOrNominatimPlace({
            id: `photon-${p.osm_id ?? idx}-${p.housenumber ?? 's'}`,
            source: 'photon',
            lat,
            lon,
            rawName: p.name,
            road: p.street,
            houseNumber: p.housenumber,
            neighborhood: p.district ?? p.suburb,
            city: p.city,
            fallbackQuery: query,
          });
        })
        .filter((item): item is GeocodingPlace => item !== null);
      this.remoteSearchCache.set(cacheKey, results);
      return results;
    } catch {
      return [];
    }
  }

  private async queryNominatim(
    query: string,
    limit: number,
    signal?: AbortSignal
  ): Promise<GeocodingPlace[]> {
    const cacheKey = `nominatim:${normalizeForComparison(query)}:${limit}`;
    const cached = this.remoteSearchCache.get(cacheKey);
    if (cached) {
      return cached;
    }

    const { minLon, minLat, maxLon, maxLat } = this.bbox;
    const encoded = encodeURIComponent(query);

    try {
      const nominatimUrl = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encoded}&countrycodes=br&viewbox=${minLon},${maxLat},${maxLon},${minLat}&bounded=1&limit=${limit}&addressdetails=1&namedetails=1`;
      const items = await fetchJsonWithResilience<NominatimItem[]>(nominatimUrl, {
        fetchFn: this.fetchFn,
        timeoutMs: this.timeoutMs,
        headers: USER_AGENT_HEADER,
        signal,
        nowFn: this.nowFn,
        ...this.retryOptions,
      });

      const results = items
        .map((item, idx): GeocodingPlace | null => {
          const lat = Number(item.lat);
          const lon = Number(item.lon);
          if (!isInsideBbox(lat, lon, this.bbox)) return null;

          const addr = item.address;
          const rawName =
            item.namedetails?.['name:pt'] ||
            item.namedetails?.name ||
            item.name ||
            item.namedetails?.short_name;

          return formatPhotonOrNominatimPlace({
            id: `nominatim-${item.place_id ?? idx}-${addr?.house_number ?? 's'}`,
            source: 'nominatim',
            lat,
            lon,
            rawName,
            road: addr?.road,
            houseNumber: addr?.house_number,
            neighborhood: addr?.suburb ?? addr?.neighbourhood ?? addr?.quarter,
            city: addr?.city ?? addr?.town,
            fallbackQuery: item.display_name?.split(',')[0]?.trim() || query,
          });
        })
        .filter((item): item is GeocodingPlace => item !== null);
      this.remoteSearchCache.set(cacheKey, results);
      return results;
    } catch {
      return [];
    }
  }
}
