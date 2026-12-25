import type { HeadwayBandId, HeadwayBandSummary, LineServiceSummary } from './types';

const HOUR = 3600;

interface BandDefinition {
  id: HeadwayBandId;
  label: string;
  rangeLabel: string;
}

export const HEADWAY_BANDS: readonly BandDefinition[] = [
  { id: 'morningPeak', label: 'Pico manhã', rangeLabel: '6h–9h' },
  { id: 'offPeak', label: 'Entrepico', rangeLabel: '9h–17h' },
  { id: 'eveningPeak', label: 'Pico noite', rangeLabel: '17h–20h' },
  { id: 'lateNight', label: 'Madrugada', rangeLabel: '20h–6h' },
];

/**
 * Faixa horária de uma saída. Opera sobre segundos brutos do dia de serviço GTFS:
 * valores >= 86400 (24:00:00+) pertencem à madrugada do mesmo dia de serviço.
 */
export function headwayBandForSeconds(seconds: number): HeadwayBandId {
  if (seconds < 6 * HOUR) return 'lateNight';
  if (seconds < 9 * HOUR) return 'morningPeak';
  if (seconds < 17 * HOUR) return 'offPeak';
  if (seconds < 20 * HOUR) return 'eveningPeak';
  return 'lateNight';
}

/** A madrugada tem dois trechos disjuntos (0h–6h e 20h–fim); intervalos não os atravessam. */
function segmentKey(seconds: number): string {
  const band = headwayBandForSeconds(seconds);
  return band === 'lateNight' ? `${band}:${seconds < 6 * HOUR ? 'early' : 'late'}` : band;
}

/**
 * Intervalo médio por faixa horária. O intervalo entre duas saídas consecutivas só
 * entra na média se ambas pertencem ao mesmo trecho contínuo da faixa.
 */
export function computeHeadwayByBand(departures: readonly number[]): HeadwayBandSummary[] {
  const sorted = Array.from(new Set(departures)).sort((a, b) => a - b);
  const gaps = new Map<HeadwayBandId, number[]>();
  const counts = new Map<HeadwayBandId, number>();

  sorted.forEach((dep, i) => {
    const band = headwayBandForSeconds(dep);
    counts.set(band, (counts.get(band) ?? 0) + 1);
    const prev = sorted[i - 1];
    if (prev !== undefined && segmentKey(prev) === segmentKey(dep)) {
      const list = gaps.get(band) ?? [];
      list.push(dep - prev);
      gaps.set(band, list);
    }
  });

  return HEADWAY_BANDS.map((def) => {
    const list = gaps.get(def.id) ?? [];
    const average =
      list.length > 0
        ? Math.max(1, Math.round(list.reduce((sum, g) => sum + g, 0) / list.length / 60))
        : null;
    return {
      bandId: def.id,
      label: def.label,
      rangeLabel: def.rangeLabel,
      tripCount: counts.get(def.id) ?? 0,
      averageHeadwayMinutes: average,
    };
  });
}

export function summarizeLineService(departures: readonly number[]): LineServiceSummary {
  if (departures.length === 0) {
    return {
      tripCount: 0,
      firstDepartureSeconds: null,
      lastDepartureSeconds: null,
      bands: computeHeadwayByBand([]),
    };
  }
  return {
    tripCount: departures.length,
    firstDepartureSeconds: Math.min(...departures),
    lastDepartureSeconds: Math.max(...departures),
    bands: computeHeadwayByBand(departures),
  };
}

export function formatHeadway(minutes: number | null): string {
  return minutes === null ? 'sem dados' : `a cada ${minutes} min`;
}
