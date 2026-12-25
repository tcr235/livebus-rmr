import {
  daysBetweenYYYYMMDD,
  recifeDateFromServiceSeconds,
  resolveDayTypeDate,
} from '@/domain/gtfs/dayType';
import { getRecifeDateTimeParts } from '@/domain/gtfs/time';
import type { ScheduleEntry } from '@/domain/models/transit';
import { findLastDepartureKeys, scheduleEntryKey } from '@/domain/schedule/lastDeparture';

function entry(tripId: string, directionId: number, arrivalSeconds: number): ScheduleEntry {
  return {
    tripId,
    routeId: 'R1',
    routeShortName: '1',
    tripHeadsign: 'X',
    shapeId: null,
    directionId,
    arrivalSeconds,
    scheduledTime: '',
    isPast: false,
  };
}

describe('resolveDayTypeDate', () => {
  // Quinta-feira 2026-12-24 12:00 America/Recife
  const thursday = new Date('2026-12-24T15:00:00.000Z');

  it('"Hoje" usa a data atual em America/Recife', () => {
    expect(resolveDayTypeDate('today', thursday)).toEqual({
      dateStr: '20261224',
      dayOfWeek: 'thursday',
    });
  });

  it('"Dia útil" mantém hoje quando já é dia útil e "Sábado"/"Domingo" avançam', () => {
    expect(resolveDayTypeDate('weekday', thursday).dateStr).toBe('20261224');
    expect(resolveDayTypeDate('saturday', thursday)).toEqual({
      dateStr: '20261226',
      dayOfWeek: 'saturday',
    });
    expect(resolveDayTypeDate('sunday', thursday)).toEqual({
      dateStr: '20261227',
      dayOfWeek: 'sunday',
    });
  });

  it('"Dia útil" a partir de sábado resolve para a segunda-feira seguinte', () => {
    const saturday = new Date('2026-12-26T15:00:00.000Z');
    expect(resolveDayTypeDate('weekday', saturday)).toEqual({
      dateStr: '20261228',
      dayOfWeek: 'monday',
    });
  });

  it('usa o fuso de Recife na virada do dia (01:00Z ainda é o dia anterior)', () => {
    const lateNight = new Date('2026-12-25T01:00:00.000Z'); // 22:00 de quinta em Recife
    expect(resolveDayTypeDate('today', lateNight).dateStr).toBe('20261224');
  });
});

describe('recifeDateFromServiceSeconds', () => {
  it('converte segundos do dia de serviço em instante UTC-3, inclusive >= 24h e negativos', () => {
    const d = recifeDateFromServiceSeconds('20261224', 8 * 3600);
    expect(d.toISOString()).toBe('2026-12-24T11:00:00.000Z');

    const post = getRecifeDateTimeParts(recifeDateFromServiceSeconds('20261224', 25 * 3600 + 600));
    expect(post.dateStr).toBe('20261225');
    expect(post.secondsSinceMidnight).toBe(3600 + 600);

    const prev = getRecifeDateTimeParts(recifeDateFromServiceSeconds('20261224', -1800));
    expect(prev.dateStr).toBe('20261223');
    expect(prev.secondsSinceMidnight).toBe(86400 - 1800);
  });

  it('calcula diferença de dias entre datas', () => {
    expect(daysBetweenYYYYMMDD('20261231', '20270101')).toBe(1);
    expect(daysBetweenYYYYMMDD('20261224', '20261224')).toBe(0);
  });
});

describe('findLastDepartureKeys', () => {
  it('marca o último ônibus por sentido', () => {
    const entries = [
      entry('A1', 0, 20 * 3600),
      entry('A2', 0, 23 * 3600 + 30 * 60),
      entry('B1', 1, 22 * 3600),
    ];
    const keys = findLastDepartureKeys(entries);
    expect(keys.size).toBe(2);
    expect(keys.has(scheduleEntryKey(entries[1]!))).toBe(true);
    expect(keys.has(scheduleEntryKey(entries[2]!))).toBe(true);
  });

  it('considera viagens de madrugada (>= 24:00:00) como as últimas do dia de serviço', () => {
    const entries = [entry('N1', 0, 23 * 3600 + 50 * 60), entry('N2', 0, 25 * 3600 + 10 * 60)];
    const keys = findLastDepartureKeys(entries);
    expect(keys).toEqual(new Set([scheduleEntryKey(entries[1]!)]));
  });

  it('retorna vazio para grade vazia', () => {
    expect(findLastDepartureKeys([]).size).toBe(0);
  });
});
