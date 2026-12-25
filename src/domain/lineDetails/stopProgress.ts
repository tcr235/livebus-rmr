import type { LineStopEntry, LineStopProgress } from './types';

/** Tempo estimado entre paradas e acumulado, a partir dos horários de uma viagem (>= 24h ok). */
export function buildStopProgress(stops: readonly LineStopEntry[]): LineStopProgress[] {
  const first = stops[0];
  return stops.map((stop, index) => {
    const prev = stops[index - 1];
    return {
      ...stop,
      secondsFromPrevious: prev ? Math.max(0, stop.arrivalSeconds - prev.arrivalSeconds) : 0,
      secondsFromStart: first ? Math.max(0, stop.arrivalSeconds - first.arrivalSeconds) : 0,
    };
  });
}

export function formatMinutes(seconds: number): string {
  return `${Math.max(0, Math.round(seconds / 60))} min`;
}
