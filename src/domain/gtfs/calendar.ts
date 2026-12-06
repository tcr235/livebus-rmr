import type { CalendarDateEntry, CalendarEntry, DayOfWeekKey } from '../models/transit';

export function resolveActiveServiceIds(
  dateYYYYMMDD: string,
  dayOfWeek: DayOfWeekKey,
  calendars: readonly CalendarEntry[],
  calendarDates: readonly CalendarDateEntry[]
): Set<string> {
  const strict = new Set<string>();
  const dayOfWeekFallback = new Set<string>();

  for (const cal of calendars) {
    if (cal[dayOfWeek] !== 1) {
      continue;
    }
    dayOfWeekFallback.add(cal.serviceId);
    if (cal.startDate <= dateYYYYMMDD && dateYYYYMMDD <= cal.endDate) {
      strict.add(cal.serviceId);
    }
  }

  // Se o calendário GTFS estiver vencido ou com cobertura parcial (< 50% das linhas do dia),
  // aplica fallback automático por dia da semana ignorando start_date/end_date.
  const useFallback =
    strict.size === 0 ||
    (dayOfWeekFallback.size > 0 && strict.size < dayOfWeekFallback.size * 0.5);

  const active = new Set<string>(useFallback ? dayOfWeekFallback : strict);

  for (const ex of calendarDates) {
    if (ex.date !== dateYYYYMMDD) {
      continue;
    }
    if (ex.exceptionType === 1) {
      active.add(ex.serviceId);
    } else if (ex.exceptionType === 2) {
      active.delete(ex.serviceId);
    }
  }

  return active;
}
