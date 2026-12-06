import { resolveActiveServiceIds } from '@/domain/gtfs/calendar';
import { classifyStopCategory } from '@/domain/gtfs/stopClassifier';
import {
  formatSecondsToHHMM,
  getRecifeDateTimeParts,
  getRecifeServiceContexts,
  parseGtfsTimeToSeconds,
} from '@/domain/gtfs/time';
import type { CalendarDateEntry, CalendarEntry } from '@/domain/models/transit';

describe('GTFS Time, Calendar e Classificação de Paradas', () => {
  describe('parseGtfsTimeToSeconds & formatSecondsToHHMM', () => {
    it('converte horários padrão e pós-meia-noite (>= 24:00:00) para segundos', () => {
      expect(parseGtfsTimeToSeconds('00:00:00')).toBe(0);
      expect(parseGtfsTimeToSeconds('06:30:15')).toBe(6 * 3600 + 30 * 60 + 15);
      expect(parseGtfsTimeToSeconds('24:15:00')).toBe(24 * 3600 + 15 * 60);
      expect(parseGtfsTimeToSeconds('25:30:00')).toBe(25 * 3600 + 30 * 60);
    });

    it('formata segundos normalizando horários >= 24h para HH:MM', () => {
      expect(formatSecondsToHHMM(24 * 3600 + 15 * 60)).toBe('00:15');
      expect(formatSecondsToHHMM(25 * 3600 + 30 * 60)).toBe('01:30');
      expect(formatSecondsToHHMM(18 * 3600 + 42 * 60)).toBe('18:42');
    });

    it('rejeita formatos inválidos de horário GTFS', () => {
      expect(() => parseGtfsTimeToSeconds('12:60:00')).toThrow();
      expect(() => parseGtfsTimeToSeconds('invalid')).toThrow();
    });
  });

  describe('Fuso horário America/Recife (UTC-3)', () => {
    it('resolve corretamente a data/hora local em Recife e o dia anterior na madrugada', () => {
      // 2026-12-07 00:25:00-03:00 === 2026-12-07T03:25:00Z
      const recifeMadrugada = new Date('2026-12-07T03:25:00.000Z');
      const parts = getRecifeDateTimeParts(recifeMadrugada);

      expect(parts.dateStr).toBe('20261207');
      expect(parts.dayOfWeek).toBe('monday');
      expect(parts.hours).toBe(0);
      expect(parts.minutes).toBe(25);
      expect(parts.secondsSinceMidnight).toBe(25 * 60);

      const contexts = getRecifeServiceContexts(recifeMadrugada);
      expect(contexts).toHaveLength(2);
      expect(contexts[0]).toEqual({
        dateStr: '20261207',
        dayOfWeek: 'monday',
        effectiveSeconds: 25 * 60,
        isPostMidnightCarryover: false,
      });
      expect(contexts[1]).toEqual({
        dateStr: '20261206',
        dayOfWeek: 'sunday',
        effectiveSeconds: 86400 + 25 * 60,
        isPostMidnightCarryover: true,
      });
    });

    it('não cria contexto carryover fora da madrugada (>= 05:00)', () => {
      // 2026-12-07 08:10:00-03:00 === 2026-12-07T11:10:00Z
      const morning = new Date('2026-12-07T11:10:00.000Z');
      const contexts = getRecifeServiceContexts(morning);
      expect(contexts).toHaveLength(1);
      expect(contexts[0]?.dateStr).toBe('20261207');
    });
  });

  describe('resolveActiveServiceIds com calendar e calendar_dates', () => {
    const calendars: CalendarEntry[] = [
      {
        serviceId: 'WEEKDAY',
        monday: 1,
        tuesday: 1,
        wednesday: 1,
        thursday: 1,
        friday: 1,
        saturday: 0,
        sunday: 0,
        startDate: '20260101',
        endDate: '20261231',
      },
      {
        serviceId: 'SUNDAY',
        monday: 0,
        tuesday: 0,
        wednesday: 0,
        thursday: 0,
        friday: 0,
        saturday: 0,
        sunday: 1,
        startDate: '20260101',
        endDate: '20261231',
      },
    ];

    const calendarDates: CalendarDateEntry[] = [
      { serviceId: 'WEEKDAY', date: '20261225', exceptionType: 2 },
      { serviceId: 'SUNDAY', date: '20261225', exceptionType: 1 },
      { serviceId: 'SPECIAL_EVENT', date: '20261225', exceptionType: 1 },
    ];

    it('aplica calendar regular em dia útil normal', () => {
      const active = resolveActiveServiceIds('20261207', 'monday', calendars, calendarDates);
      expect(active.has('WEEKDAY')).toBe(true);
      expect(active.has('SUNDAY')).toBe(false);
    });

    it('sobrescreve calendar quando calendar_dates remove ou adiciona serviço', () => {
      const active = resolveActiveServiceIds('20261225', 'friday', calendars, calendarDates);
      expect(active.has('WEEKDAY')).toBe(false);
      expect(active.has('SUNDAY')).toBe(true);
      expect(active.has('SPECIAL_EVENT')).toBe(true);
    });
  });

  describe('classifyStopCategory', () => {
    it('classifica Terminais Integrados, Estações BRT e paradas comuns', () => {
      expect(classifyStopCategory('TI Rio Doce', 0)).toBe('ti');
      expect(classifyStopCategory('Terminal Integrado Pelópidas', 0)).toBe('ti');
      expect(classifyStopCategory('Plataforma Central', 1)).toBe('ti');
      expect(classifyStopCategory('Estação BRT Tacaruna', 0)).toBe('brt');
      expect(classifyStopCategory('Estação Conde da Boa Vista', 0)).toBe('brt');
      expect(classifyStopCategory('Av. Norte - Casa Amarela', 0)).toBe('stop');
      expect(classifyStopCategory('Rua da Estação Antiga? Não, parada normal: Av. Caxangá', 0)).toBe('brt');
      expect(classifyStopCategory('Parada Tiradentes', 0)).toBe('stop');
    });
  });
});
