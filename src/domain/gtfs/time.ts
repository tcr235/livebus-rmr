import type { DayOfWeekKey } from '../models/transit';

export const RECIFE_TIMEZONE = 'America/Recife';

const GTFS_TIME_REGEX = /^(\d{1,3}):([0-5]\d):([0-5]\d)$/;

export function parseGtfsTimeToSeconds(raw: string): number {
  const trimmed = raw.trim();
  const match = GTFS_TIME_REGEX.exec(trimmed);
  if (!match) {
    throw new Error(`Horário GTFS inválido: "${raw}"`);
  }

  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);

  if (!Number.isFinite(hours) || hours < 0) {
    throw new Error(`Hora GTFS inválida: "${raw}"`);
  }

  return hours * 3600 + minutes * 60 + seconds;
}

export function formatSecondsToHHMM(seconds: number): string {
  const normalized = ((Math.floor(seconds) % 86400) + 86400) % 86400;
  const hh = Math.floor(normalized / 3600);
  const mm = Math.floor((normalized % 3600) / 60);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function formatSecondsToGtfsTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const hh = Math.floor(safe / 3600);
  const mm = Math.floor((safe % 3600) / 60);
  const ss = safe % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

export interface RecifeDateTimeParts {
  dateStr: string;
  dayOfWeek: DayOfWeekKey;
  secondsSinceMidnight: number;
  hours: number;
  minutes: number;
  seconds: number;
}

const WEEKDAY_MAP: Record<string, DayOfWeekKey> = {
  sunday: 'sunday',
  monday: 'monday',
  tuesday: 'tuesday',
  wednesday: 'wednesday',
  thursday: 'thursday',
  friday: 'friday',
  saturday: 'saturday',
};

const PREVIOUS_DAY_MAP: Record<DayOfWeekKey, DayOfWeekKey> = {
  sunday: 'saturday',
  monday: 'sunday',
  tuesday: 'monday',
  wednesday: 'tuesday',
  thursday: 'wednesday',
  friday: 'thursday',
  saturday: 'friday',
};

const recifeFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: RECIFE_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  weekday: 'long',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

export function getRecifeDateTimeParts(date: Date): RecifeDateTimeParts {
  const parts = recifeFormatter.formatToParts(date);
  const map = new Map<string, string>();
  for (const part of parts) {
    map.set(part.type, part.value);
  }

  const year = map.get('year') ?? '1970';
  const month = map.get('month') ?? '01';
  const day = map.get('day') ?? '01';
  const weekdayRaw = (map.get('weekday') ?? 'sunday').toLowerCase();
  const dayOfWeek = WEEKDAY_MAP[weekdayRaw] ?? 'sunday';

  const rawHour = Number(map.get('hour') ?? '0');
  const hours = rawHour === 24 ? 0 : rawHour;
  const minutes = Number(map.get('minute') ?? '0');
  const seconds = Number(map.get('second') ?? '0');

  return {
    dateStr: `${year}${month}${day}`,
    dayOfWeek,
    secondsSinceMidnight: hours * 3600 + minutes * 60 + seconds,
    hours,
    minutes,
    seconds,
  };
}

export function shiftYYYYMMDD(dateStr: string, deltaDays: number): string {
  const year = Number(dateStr.slice(0, 4));
  const month = Number(dateStr.slice(4, 6));
  const day = Number(dateStr.slice(6, 8));
  const utc = new Date(Date.UTC(year, month - 1, day + deltaDays));
  const y = utc.getUTCFullYear();
  const m = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const d = String(utc.getUTCDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

export interface RecifeServiceContext {
  dateStr: string;
  dayOfWeek: DayOfWeekKey;
  effectiveSeconds: number;
  isPostMidnightCarryover: boolean;
}

/**
 * Retorna os contextos de serviço ativos para o instante em America/Recife.
 * Entre 00:00 e 04:59, inclui também o dia de serviço anterior com
 * effectiveSeconds >= 86400 para contemplar viagens GTFS >= 24:00:00.
 */
export function getRecifeServiceContexts(date: Date): RecifeServiceContext[] {
  const current = getRecifeDateTimeParts(date);
  const contexts: RecifeServiceContext[] = [
    {
      dateStr: current.dateStr,
      dayOfWeek: current.dayOfWeek,
      effectiveSeconds: current.secondsSinceMidnight,
      isPostMidnightCarryover: false,
    },
  ];

  if (current.secondsSinceMidnight < 5 * 3600) {
    contexts.push({
      dateStr: shiftYYYYMMDD(current.dateStr, -1),
      dayOfWeek: PREVIOUS_DAY_MAP[current.dayOfWeek],
      effectiveSeconds: current.secondsSinceMidnight + 86400,
      isPostMidnightCarryover: true,
    });
  }

  return contexts;
}
