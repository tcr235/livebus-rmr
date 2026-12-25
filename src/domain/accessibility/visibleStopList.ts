import { haversineDistanceMeters } from '@/domain/geo/haversine';
import type { Stop, StopCategory } from '@/domain/models/transit';

export interface AccessibleStopItem {
  stop: Stop;
  distanceMeters: number;
  spokenLabel: string;
}

const CATEGORY_SPOKEN: Record<StopCategory, string> = {
  ti: 'Terminal Integrado',
  brt: 'Estação BRT',
  stop: 'Parada',
};

export function formatSpokenMeters(meters: number): string {
  const safe = Math.max(0, Math.round(meters));
  if (safe >= 1000) return `${(safe / 1000).toFixed(1).replace('.', ',')} quilômetros`;
  return `${safe} metros`;
}

export function buildStopSpokenLabel(stop: Stop, distanceMeters: number): string {
  return `${CATEGORY_SPOKEN[stop.stopCategory]} ${stop.stopName}, a ${formatSpokenMeters(distanceMeters)}`;
}

/**
 * Lista alternativa (para leitores de tela) das paradas próximas ao centro do mapa,
 * ordenada por distância. Substitui a navegação pela camada nativa do mapa.
 */
export function buildAccessibleStopList(
  stops: readonly Stop[],
  center: { lat: number; lon: number },
  options: { maxItems?: number; radiusMeters?: number } = {}
): AccessibleStopItem[] {
  const { maxItems = 30, radiusMeters = 1500 } = options;
  return stops
    .map((stop) => ({
      stop,
      distanceMeters: haversineDistanceMeters(center.lat, center.lon, stop.stopLat, stop.stopLon),
    }))
    .filter((item) => item.distanceMeters <= radiusMeters)
    .sort((a, b) => a.distanceMeters - b.distanceMeters)
    .slice(0, maxItems)
    .map((item) => ({ ...item, spokenLabel: buildStopSpokenLabel(item.stop, item.distanceMeters) }));
}
