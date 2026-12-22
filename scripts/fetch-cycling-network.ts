import fs from 'node:fs';
import path from 'node:path';

export type CyclingSegmentKind = 'ciclovia' | 'ciclofaixa';

export interface CyclingFeature {
  type: 'Feature';
  id: string;
  geometry: {
    type: 'LineString';
    coordinates: [number, number][];
  };
  properties: {
    kind: CyclingSegmentKind;
    name: string;
  };
}

export interface CyclingFeatureCollection {
  type: 'FeatureCollection';
  features: CyclingFeature[];
}

export interface OverpassElement {
  type?: string;
  id?: number;
  tags?: Record<string, string>;
  geometry?: { lat: number; lon: number }[];
}

export interface CyclingNetworkStats {
  featureCount: number;
  cicloviaCount: number;
  ciclofaixaCount: number;
  maxConsecutiveJumpMeters: number;
  allCoordsInBbox: boolean;
}

export const RMR_CYCLING_BBOX = {
  minLat: -8.175,
  maxLat: -7.935,
  minLon: -35.035,
  maxLon: -34.81,
} as const;

export const MAX_CONSECUTIVE_VERTEX_METERS = 250;

export const OVERPASS_MIRRORS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://lz4.overpass-api.de/api/interpreter',
] as const;

export const OSRM_BIKE_BASE_URL = 'https://routing.openstreetmap.de/routed-bike/route/v1/bike';

const RMR_OVERPASS_BBOX = `${RMR_CYCLING_BBOX.minLat},${RMR_CYCLING_BBOX.minLon},${RMR_CYCLING_BBOX.maxLat},${RMR_CYCLING_BBOX.maxLon}`;
const EARTH_RADIUS_METERS = 6371000;
const USER_AGENT = 'BusaoRMR/1.0 (https://github.com/busaormr)';

const FALLBACK_CORRIDORS: {
  id: string;
  name: string;
  kind: CyclingSegmentKind;
  waypoints: [number, number][]; // [lon, lat]
}[] = [
  {
    id: 'osrm-orla-boa-viagem',
    name: 'Ciclovia Orla de Boa Viagem',
    kind: 'ciclovia',
    waypoints: [
      [-34.8819, -8.0865],
      [-34.8902, -8.1065],
      [-34.8986, -8.1281],
      [-34.9068, -8.1486],
    ],
  },
  {
    id: 'osrm-via-mangue',
    name: 'Ciclovia Via Mangue',
    kind: 'ciclovia',
    waypoints: [
      [-34.8918, -8.0858],
      [-34.8975, -8.0985],
      [-34.9064, -8.1245],
    ],
  },
  {
    id: 'osrm-orla-olinda',
    name: 'Ciclovia Orla de Olinda (Carmo - Rio Doce)',
    kind: 'ciclovia',
    waypoints: [
      [-34.8475, -8.0135],
      [-34.8404, -7.9942],
      [-34.8376, -7.9685],
      [-34.8382, -7.9575],
    ],
  },
  {
    id: 'osrm-agamenon',
    name: 'Ciclovia Av. Agamenon Magalhães',
    kind: 'ciclovia',
    waypoints: [
      [-34.8971, -8.0635],
      [-34.8924, -8.0462],
      [-34.8828, -8.0295],
    ],
  },
  {
    id: 'osrm-rui-barbosa',
    name: 'Ciclofaixa Av. Rui Barbosa / Jaqueira',
    kind: 'ciclofaixa',
    waypoints: [
      [-34.8998, -8.0502],
      [-34.9045, -8.0375],
      [-34.9082, -8.0322],
    ],
  },
  {
    id: 'osrm-parque-capibaribe',
    name: 'Ciclovia Parque Capibaribe / Beira Rio',
    kind: 'ciclovia',
    waypoints: [
      [-34.9038, -8.0555],
      [-34.9162, -8.0462],
      [-34.9228, -8.0418],
    ],
  },
  {
    id: 'osrm-ufpe-campus',
    name: 'Ciclovia Campus UFPE / Av. dos Reitores',
    kind: 'ciclovia',
    waypoints: [
      [-34.9438, -8.0402],
      [-34.9478, -8.0472],
      [-34.9535, -8.0575],
    ],
  },
  {
    id: 'osrm-boa-vista-aurora',
    name: 'Ciclofaixa Boa Vista / Rua da Aurora',
    kind: 'ciclofaixa',
    waypoints: [
      [-34.8965, -8.0568],
      [-34.8895, -8.0592],
      [-34.8772, -8.0628],
    ],
  },
  {
    id: 'osrm-av-norte',
    name: 'Ciclofaixa Av. Norte Miguel Arraes',
    kind: 'ciclofaixa',
    waypoints: [
      [-34.8862, -8.0375],
      [-34.8985, -8.0325],
      [-34.9225, -8.0242],
    ],
  },
];

function round5(value: number): number {
  return Math.round(value * 100000) / 100000;
}

export function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_METERS * c;
}

export function isCoordInRmrBbox(coord: readonly [number, number]): boolean {
  const [lon, lat] = coord;
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) {
    return false;
  }
  return (
    lat >= RMR_CYCLING_BBOX.minLat &&
    lat <= RMR_CYCLING_BBOX.maxLat &&
    lon >= RMR_CYCLING_BBOX.minLon &&
    lon <= RMR_CYCLING_BBOX.maxLon
  );
}

export function classifyCyclingTags(tags: Record<string, string>): CyclingSegmentKind {
  const highway = (tags.highway ?? '').toLowerCase();
  const cyclewayValues = [
    tags.cycleway,
    tags['cycleway:left'],
    tags['cycleway:right'],
    tags['cycleway:both'],
  ]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .map((v) => v.toLowerCase().trim());

  if (
    highway === 'cycleway' ||
    cyclewayValues.some((v) => v === 'track' || v === 'separate' || v.includes('track'))
  ) {
    return 'ciclovia';
  }
  return 'ciclofaixa';
}

function densifyEdge(
  from: [number, number],
  to: [number, number],
  maxStepMeters: number
): [number, number][] {
  const dist = haversineMeters(from[1], from[0], to[1], to[0]);
  if (dist <= maxStepMeters) {
    return [to];
  }
  const steps = Math.ceil(dist / maxStepMeters);
  const out: [number, number][] = [];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    out.push([round5(from[0] + (to[0] - from[0]) * t), round5(from[1] + (to[1] - from[1]) * t)]);
  }
  return out;
}

export function sanitizeCyclingFeatures(
  features: readonly CyclingFeature[],
  maxJumpMeters = MAX_CONSECUTIVE_VERTEX_METERS
): CyclingFeature[] {
  const out: CyclingFeature[] = [];
  const usedIds = new Set<string>();

  for (const feature of features) {
    if (feature.geometry.type !== 'LineString' || !Array.isArray(feature.geometry.coordinates)) {
      continue;
    }

    // Divide a linha em trechos contíguos exclusivamente dentro do bounding box da RMR
    const chunks: [number, number][][] = [];
    let currentChunk: [number, number][] = [];

    for (const raw of feature.geometry.coordinates) {
      if (!Array.isArray(raw) || raw.length < 2) {
        if (currentChunk.length >= 2) chunks.push(currentChunk);
        currentChunk = [];
        continue;
      }
      const rounded: [number, number] = [round5(raw[0]), round5(raw[1])];
      if (!isCoordInRmrBbox(rounded)) {
        if (currentChunk.length >= 2) chunks.push(currentChunk);
        currentChunk = [];
        continue;
      }
      const prev = currentChunk[currentChunk.length - 1];
      if (prev && haversineMeters(prev[1], prev[0], rounded[1], rounded[0]) < 0.5) {
        continue;
      }
      currentChunk.push(rounded);
    }
    if (currentChunk.length >= 2) chunks.push(currentChunk);

    chunks.forEach((coords, chunkIdx) => {
      if (coords.length < 2) return;
      for (let i = 1; i < coords.length; i++) {
        const a = coords[i - 1]!;
        const b = coords[i]!;
        if (haversineMeters(a[1], a[0], b[1], b[0]) > maxJumpMeters) {
          // Descarta o trecho inteiro se houver salto consecutivo irreal
          return;
        }
      }
      const baseId = chunkIdx === 0 ? feature.id : `${feature.id}-part-${chunkIdx}`;
      let uniqueId = baseId;
      let counter = 1;
      while (usedIds.has(uniqueId)) {
        uniqueId = `${baseId}-${counter}`;
        counter++;
      }
      usedIds.add(uniqueId);

      out.push({
        type: 'Feature',
        id: uniqueId,
        geometry: {
          type: 'LineString',
          coordinates: coords,
        },
        properties: {
          kind: feature.properties.kind === 'ciclovia' ? 'ciclovia' : 'ciclofaixa',
          name: feature.properties.name?.trim() || 'Via ciclável RMR',
        },
      });
    });
  }

  return out;
}

export function parseOverpassCyclingElements(
  elements: readonly OverpassElement[],
  maxJumpMeters = MAX_CONSECUTIVE_VERTEX_METERS
): CyclingFeatureCollection {
  const rawFeatures: CyclingFeature[] = [];

  for (const el of elements) {
    if (el.type !== 'way' || !el.geometry || el.geometry.length < 2) {
      continue;
    }
    const tags = el.tags ?? {};
    const coords = el.geometry
      .filter((pt) => Number.isFinite(pt.lat) && Number.isFinite(pt.lon))
      .map((pt): [number, number] => [round5(pt.lon), round5(pt.lat)]);
    if (coords.length < 2) continue;

    rawFeatures.push({
      type: 'Feature',
      id: `osm-way-${el.id ?? rawFeatures.length}`,
      geometry: {
        type: 'LineString',
        coordinates: coords,
      },
      properties: {
        kind: classifyCyclingTags(tags),
        name: tags.name?.trim() || 'Via ciclável RMR',
      },
    });
  }

  return {
    type: 'FeatureCollection',
    features: sanitizeCyclingFeatures(rawFeatures, maxJumpMeters),
  };
}

export function inspectCyclingNetworkStats(
  collection: CyclingFeatureCollection
): CyclingNetworkStats {
  let cicloviaCount = 0;
  let ciclofaixaCount = 0;
  let maxConsecutiveJumpMeters = 0;
  let allCoordsInBbox = true;

  for (const feature of collection.features) {
    if (feature.properties.kind === 'ciclovia') {
      cicloviaCount++;
    } else {
      ciclofaixaCount++;
    }
    const coords = feature.geometry.coordinates;
    for (let i = 0; i < coords.length; i++) {
      const curr = coords[i]!;
      if (!isCoordInRmrBbox(curr)) {
        allCoordsInBbox = false;
      }
      if (i > 0) {
        const prev = coords[i - 1]!;
        const jump = haversineMeters(prev[1], prev[0], curr[1], curr[0]);
        if (jump > maxConsecutiveJumpMeters) {
          maxConsecutiveJumpMeters = jump;
        }
      }
    }
  }

  return {
    featureCount: collection.features.length,
    cicloviaCount,
    ciclofaixaCount,
    maxConsecutiveJumpMeters: Math.round(maxConsecutiveJumpMeters * 10) / 10,
    allCoordsInBbox,
  };
}

async function sleepMs(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

export async function fetchFromOverpass(
  fetchFn: typeof fetch = fetch,
  options?: { timeoutMs?: number; retriesPerMirror?: number }
): Promise<{ data: CyclingFeatureCollection; mirror: string } | null> {
  const timeoutMs = options?.timeoutMs ?? 30000;
  const retriesPerMirror = options?.retriesPerMirror ?? 2;

  const query = `
[out:json][timeout:25];
(
  way["highway"="cycleway"](${RMR_OVERPASS_BBOX});
  way["cycleway"~"^(track|lane|shared_lane|opposite_lane|separate)$"](${RMR_OVERPASS_BBOX});
  way["cycleway:left"~"^(track|lane|shared_lane|opposite_lane|separate)$"](${RMR_OVERPASS_BBOX});
  way["cycleway:right"~"^(track|lane|shared_lane|opposite_lane|separate)$"](${RMR_OVERPASS_BBOX});
  way["cycleway:both"~"^(track|lane|shared_lane|opposite_lane|separate)$"](${RMR_OVERPASS_BBOX});
);
out geom;
`.trim();

  for (const mirror of OVERPASS_MIRRORS) {
    for (let attempt = 1; attempt <= retriesPerMirror; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        console.log(`[geo:cycling] Tentando Overpass (${mirror}) tentativa ${attempt}/${retriesPerMirror}...`);
        const res = await fetchFn(mirror, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
            'User-Agent': USER_AGENT,
          },
          body: `data=${encodeURIComponent(query)}`,
          signal: controller.signal,
        });
        if (!res.ok) {
          console.warn(`[geo:cycling] Mirror respondeu HTTP ${res.status}: ${mirror}`);
          if (attempt < retriesPerMirror) {
            await sleepMs(1200 * attempt);
          }
          continue;
        }
        const json = (await res.json()) as { elements?: OverpassElement[] };
        const parsed = parseOverpassCyclingElements(json.elements ?? []);
        if (parsed.features.length >= 20) {
          return { data: parsed, mirror };
        }
        console.warn(
          `[geo:cycling] Mirror retornou poucos trechos válidos (${parsed.features.length}): ${mirror}`
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn(`[geo:cycling] Falha em ${mirror} (tentativa ${attempt}): ${msg}`);
        if (attempt < retriesPerMirror) {
          await sleepMs(1200 * attempt);
        }
      } finally {
        clearTimeout(timer);
      }
    }
  }

  return null;
}

export async function buildRoutedFallbackCyclingNetwork(
  fetchFn: typeof fetch = fetch
): Promise<CyclingFeatureCollection | null> {
  const rawFeatures: CyclingFeature[] = [];

  for (const corridor of FALLBACK_CORRIDORS) {
    const coordStr = corridor.waypoints.map(([lon, lat]) => `${lon},${lat}`).join(';');
    const url = `${OSRM_BIKE_BASE_URL}/${coordStr}?overview=full&geometries=geojson`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const res = await fetchFn(url, {
        headers: { 'User-Agent': USER_AGENT },
        signal: controller.signal,
      });
      if (!res.ok) {
        console.warn(`[geo:cycling] OSRM bike falhou (${res.status}) para ${corridor.id}`);
        continue;
      }
      const json = (await res.json()) as {
        routes?: { geometry?: { coordinates?: [number, number][] } }[];
      };
      const routeCoords = json.routes?.[0]?.geometry?.coordinates;
      if (!routeCoords || routeCoords.length < 2) {
        continue;
      }

      // Densifica qualquer segmento reto longo ao longo da própria via roteada para manter <= 250 m
      const densified: [number, number][] = [[round5(routeCoords[0]![0]), round5(routeCoords[0]![1])]];
      for (let i = 1; i < routeCoords.length; i++) {
        const prev = densified[densified.length - 1]!;
        const curr: [number, number] = [round5(routeCoords[i]![0]), round5(routeCoords[i]![1])];
        densified.push(...densifyEdge(prev, curr, 220));
      }

      rawFeatures.push({
        type: 'Feature',
        id: corridor.id,
        geometry: {
          type: 'LineString',
          coordinates: densified,
        },
        properties: {
          kind: corridor.kind,
          name: corridor.name,
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[geo:cycling] Erro OSRM bike em ${corridor.id}: ${msg}`);
    } finally {
      clearTimeout(timer);
    }
  }

  const sanitized = sanitizeCyclingFeatures(rawFeatures);
  return sanitized.length >= 5 ? { type: 'FeatureCollection', features: sanitized } : null;
}

export async function generateCyclingGeoJson(rootDir = process.cwd()): Promise<{
  source: 'overpass' | 'osrm-fallback';
  mirror?: string;
  stats: CyclingNetworkStats;
}> {
  const geoPath = path.resolve(rootDir, 'assets/geo/rmr-cycling-network.geojson');
  const bundledJsonPath = path.resolve(rootDir, 'src/data/micromobility/cyclingNetwork.json');

  const fromOsm = await fetchFromOverpass();
  let data: CyclingFeatureCollection | null = fromOsm?.data ?? null;
  let source: 'overpass' | 'osrm-fallback' = 'overpass';

  if (!data) {
    console.warn('[geo:cycling] Todos os mirrors Overpass falharam; tentando fallback roteado OSRM bike...');
    data = await buildRoutedFallbackCyclingNetwork();
    source = 'osrm-fallback';
  }

  if (!data) {
    throw new Error(
      'Não foi possível obter geometria cicloviária real via Overpass nem via fallback roteado OSRM bike.'
    );
  }

  fs.mkdirSync(path.dirname(geoPath), { recursive: true });
  fs.mkdirSync(path.dirname(bundledJsonPath), { recursive: true });

  const serialized = JSON.stringify(data);
  fs.writeFileSync(geoPath, serialized, 'utf8');
  fs.writeFileSync(bundledJsonPath, serialized, 'utf8');

  return {
    source,
    mirror: fromOsm?.mirror,
    stats: inspectCyclingNetworkStats(data),
  };
}

if (require.main === module) {
  generateCyclingGeoJson()
    .then((summary) => {
      console.log(
        `[geo:cycling] Rede cicloviária gerada (${summary.source}${summary.mirror ? ` · ${summary.mirror}` : ''}): ` +
          `${summary.stats.featureCount} trechos (${summary.stats.cicloviaCount} ciclovias, ` +
          `${summary.stats.ciclofaixaCount} ciclofaixas), maior salto=${summary.stats.maxConsecutiveJumpMeters}m, ` +
          `bboxOk=${summary.stats.allCoordsInBbox}.`
      );
    })
    .catch((err) => {
      console.error('[geo:cycling] Erro ao gerar malha cicloviária:', err);
      process.exit(1);
    });
}
