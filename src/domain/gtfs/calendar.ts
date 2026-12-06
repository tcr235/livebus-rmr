import type { CalendarDateEntry, CalendarEntry, DayOfWeekKey } from '../models/transit';

export function resolveActiveServiceIds(
  dateYYYYMMDD: string,
  dayOfWeek: DayOfWeekKey,
  calendars: readonly CalendarEntry[],
  calendarDates: readonly CalendarDateEntry[]
): Set<string> {
  const active = new Set<string>();

  for (const cal of calendars) {
    if (cal.startDate <= dateYYYYMMDD && dateYYYYMMDD <= cal.endDate && cal[dayOfWeek] === 1) {
      active.add(cal.serviceId);
    }
  }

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
