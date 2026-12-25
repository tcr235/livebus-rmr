import type { ScheduleEntry } from '../models/transit';

/**
 * Identifica o último ônibus do dia por sentido (`directionId`) em uma grade.
 * Compara `arrivalSeconds` (segundos desde 00:00 do dia de serviço), logo viagens
 * de madrugada (>= 24:00:00) vencem corretamente viagens de 23:xx.
 * Retorna as chaves `tripId:arrivalSeconds` das entradas marcadas como últimas.
 */
export function findLastDepartureKeys(entries: readonly ScheduleEntry[]): Set<string> {
  const lastByDirection = new Map<number, ScheduleEntry>();
  for (const entry of entries) {
    const current = lastByDirection.get(entry.directionId);
    if (!current || entry.arrivalSeconds > current.arrivalSeconds) {
      lastByDirection.set(entry.directionId, entry);
    }
  }
  return new Set(Array.from(lastByDirection.values()).map(scheduleEntryKey));
}

export function scheduleEntryKey(entry: Pick<ScheduleEntry, 'tripId' | 'arrivalSeconds'>): string {
  return `${entry.tripId}-${entry.arrivalSeconds}`;
}

/** True quando o último ônibus cruza a meia-noite (horário GTFS >= 24:00:00). */
export function isPostMidnightDeparture(entry: Pick<ScheduleEntry, 'arrivalSeconds'>): boolean {
  return entry.arrivalSeconds >= 86400;
}
