import type { DayOfWeekKey } from '../models/transit';

import { getRecifeDateTimeParts, shiftYYYYMMDD } from './time';

/** Tipo de dia escolhido pelo passageiro para consultar horários futuros. */
export type DayType = 'today' | 'weekday' | 'saturday' | 'sunday';

export const DAY_TYPES: readonly DayType[] = ['today', 'weekday', 'saturday', 'sunday'];

export const DAY_TYPE_LABELS: Record<DayType, string> = {
  today: 'Hoje',
  weekday: 'Dia útil',
  saturday: 'Sábado',
  sunday: 'Domingo',
};

export interface ResolvedServiceDate {
  dateStr: string;
  dayOfWeek: DayOfWeekKey;
}

const WEEKDAYS: readonly DayOfWeekKey[] = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'];

const DAY_OF_WEEK_BY_UTC_INDEX: readonly DayOfWeekKey[] = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
];

export function dayOfWeekForYYYYMMDD(dateStr: string): DayOfWeekKey {
  const utc = new Date(
    Date.UTC(Number(dateStr.slice(0, 4)), Number(dateStr.slice(4, 6)) - 1, Number(dateStr.slice(6, 8)))
  );
  return DAY_OF_WEEK_BY_UTC_INDEX[utc.getUTCDay()]!;
}

function matchesDayType(dayType: Exclude<DayType, 'today'>, dayOfWeek: DayOfWeekKey): boolean {
  if (dayType === 'weekday') return WEEKDAYS.includes(dayOfWeek);
  return dayType === dayOfWeek;
}

/**
 * Resolve a data de serviço (America/Recife) para o tipo de dia escolhido:
 * "Hoje" usa a data atual; os demais usam a próxima ocorrência (incluindo hoje)
 * do tipo de dia, de modo que `calendar`/`calendar_dates` (feriados) sejam
 * consultados para uma data real.
 */
export function resolveDayTypeDate(dayType: DayType, now: Date): ResolvedServiceDate {
  const current = getRecifeDateTimeParts(now);
  if (dayType === 'today') {
    return { dateStr: current.dateStr, dayOfWeek: current.dayOfWeek };
  }

  let dateStr = current.dateStr;
  for (let offset = 0; offset < 7; offset += 1) {
    dateStr = shiftYYYYMMDD(current.dateStr, offset);
    const dayOfWeek = dayOfWeekForYYYYMMDD(dateStr);
    if (matchesDayType(dayType, dayOfWeek)) {
      return { dateStr, dayOfWeek };
    }
  }
  return { dateStr: current.dateStr, dayOfWeek: current.dayOfWeek };
}

const RECIFE_UTC_OFFSET_SECONDS = 3 * 3600;

/**
 * Constrói o instante absoluto para `secondsOfDay` (pode ser negativo ou >= 86400)
 * da data `dateStr` em America/Recife (UTC-3, sem horário de verão).
 */
export function recifeDateFromServiceSeconds(dateStr: string, secondsOfDay: number): Date {
  const baseUtc = Date.UTC(
    Number(dateStr.slice(0, 4)),
    Number(dateStr.slice(4, 6)) - 1,
    Number(dateStr.slice(6, 8))
  );
  return new Date(baseUtc + (secondsOfDay + RECIFE_UTC_OFFSET_SECONDS) * 1000);
}

export function daysBetweenYYYYMMDD(fromDateStr: string, toDateStr: string): number {
  const toUtc = (s: string) =>
    Date.UTC(Number(s.slice(0, 4)), Number(s.slice(4, 6)) - 1, Number(s.slice(6, 8)));
  return Math.round((toUtc(toDateStr) - toUtc(fromDateStr)) / 86_400_000);
}
