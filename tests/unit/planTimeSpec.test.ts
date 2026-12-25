import { getRecifeDateTimeParts } from '@/domain/gtfs/time';
import {
  describePlanTimeSpec,
  filterItinerariesArrivingBy,
  type PlanTimeSpec,
  planTransitRoutesForTimeSpec,
  resolvePlanReferenceDate,
  roundUpToStep,
  stepSecondsOfDay,
} from '@/domain/routing/planTimeSpec';
import type { PlannedItinerary, RoutingDataSource } from '@/domain/routing/types';
import { useRoutePlannerStore } from '@/store/routePlannerStore';

function itinerary(
  departureSeconds: number,
  arrivalSeconds: number,
  extra: Partial<PlannedItinerary> = {}
): PlannedItinerary {
  return {
    id: `it-${departureSeconds}`,
    legs: [],
    totalDurationSeconds: arrivalSeconds - departureSeconds,
    departureSeconds,
    arrivalSeconds,
    ...extra,
  } as PlannedItinerary;
}

describe('filtro "Chegar até"', () => {
  const ref = new Date('2026-12-07T13:00:00.000Z'); // segunda 10:00

  it('mantém apenas itinerários que chegam até o horário-alvo e ignora próximo turno', () => {
    const list = [
      itinerary(36000, 39000),
      itinerary(36300, 39600), // chega exatamente às 11:00
      itinerary(36600, 39601),
      itinerary(37000, 38000, { isNextShiftFallback: true }),
    ];
    const kept = filterItinerariesArrivingBy(list, ref, '20261207', 39600);
    expect(kept.map((i) => i.departureSeconds)).toEqual([36000, 36300]);
  });

  it('trata o contexto pós-meia-noite (>= 24:00) na madrugada do dia seguinte', () => {
    // Referência: terça 00:10 -> contexto primário (dia 08) e carryover (dia 07, +86400)
    const lateRef = new Date('2026-12-08T03:10:00.000Z');
    const target = 30 * 60; // chegar até 00:30 de terça
    const list = [
      itinerary(700, 1500), // primário: chega 00:25 -> ok
      itinerary(86400 + 700, 86400 + 2100), // carryover: chega 00:35 -> excede
      itinerary(86400 + 900, 86400 + 1700), // carryover: chega 00:28 -> ok
    ];
    const kept = filterItinerariesArrivingBy(list, lateRef, '20261208', target);
    expect(kept.map((i) => i.departureSeconds)).toEqual([700, 86400 + 900]);
  });

  it('converte referência no dia anterior ao alvo (chegar até 00:20 com referência 23:50)', () => {
    const prevDayRef = new Date('2026-12-08T02:50:00.000Z'); // segunda 23:50
    const list = [itinerary(85800, 86700), itinerary(85900, 87000)]; // chega 00:05 / 00:10 terça
    const kept = filterItinerariesArrivingBy(list, prevDayRef, '20261208', 20 * 60);
    expect(kept).toHaveLength(2);
    const strict = filterItinerariesArrivingBy(list, prevDayRef, '20261208', 8 * 60);
    expect(strict.map((i) => i.arrivalSeconds)).toEqual([86700]);
  });
});

describe('helpers de tempo', () => {
  it('arredonda para cima a 15 min e dá a volta em 24h', () => {
    expect(roundUpToStep(10 * 3600 + 1)).toBe(10 * 3600 + 900);
    expect(roundUpToStep(23 * 3600 + 50 * 60)).toBe(0);
    expect(stepSecondsOfDay(0, -1)).toBe(86400 - 900);
  });

  it('resolve referência futura em America/Recife pelo tipo de dia', () => {
    const now = new Date('2026-12-24T15:00:00.000Z'); // quinta
    const spec: PlanTimeSpec = { mode: 'depart', dayType: 'sunday', secondsOfDay: 7 * 3600 };
    const parts = getRecifeDateTimeParts(resolvePlanReferenceDate(spec, now));
    expect(parts.dateStr).toBe('20261227');
    expect(parts.dayOfWeek).toBe('sunday');
    expect(parts.secondsSinceMidnight).toBe(7 * 3600);
    expect(resolvePlanReferenceDate({ ...spec, mode: 'now' }, now)).toBe(now);
  });

  it('descreve o modo selecionado', () => {
    expect(describePlanTimeSpec({ mode: 'now', dayType: 'today', secondsOfDay: 0 })).toBe(
      'Sair agora'
    );
    expect(
      describePlanTimeSpec({ mode: 'arrive', dayType: 'saturday', secondsOfDay: 8 * 3600 + 900 })
    ).toBe('Chegar até 08:15 · Sábado');
  });
});

describe('planTransitRoutesForTimeSpec (fonte sem serviço)', () => {
  it('consulta o calendário na data do tipo de dia escolhido', async () => {
    const getActive = jest.fn(async () => [] as string[]);
    const ds = { getActiveServiceIdsForDate: getActive } as unknown as RoutingDataSource;
    const request = {
      origin: { label: 'A', lat: -8.05, lon: -34.9 },
      destination: { label: 'B', lat: -8.0, lon: -34.85 },
      now: new Date('2026-12-24T15:00:00.000Z'),
      maxWalkKm: null,
    };
    await planTransitRoutesForTimeSpec(request, ds, {
      mode: 'depart',
      dayType: 'saturday',
      secondsOfDay: 9 * 3600,
    });
    expect(getActive).toHaveBeenCalledWith('20261226', 'saturday');
  });
});

describe('routePlannerStore · seletor de horário', () => {
  beforeEach(() => useRoutePlannerStore.getState().reset());

  it('inicia em "agora" e usa o horário atual arredondado ao ativar "Sair às"', () => {
    const s = useRoutePlannerStore.getState();
    expect(s.timeSpec.mode).toBe('now');
    s.setTimeMode('depart', 10 * 3600 + 7 * 60);
    expect(useRoutePlannerStore.getState().timeSpec).toMatchObject({
      mode: 'depart',
      secondsOfDay: 10 * 3600 + 15 * 60,
    });
    useRoutePlannerStore.getState().stepTime(2);
    useRoutePlannerStore.getState().setDayType('sunday');
    useRoutePlannerStore.getState().setTimeMode('arrive', 12 * 3600);
    expect(useRoutePlannerStore.getState().timeSpec).toEqual({
      mode: 'arrive',
      dayType: 'sunday',
      secondsOfDay: 10 * 3600 + 45 * 60,
    });
  });

  it('restaura "Sair agora" ao fechar o planejador', () => {
    useRoutePlannerStore.getState().setTimeMode('arrive', 9 * 3600);
    useRoutePlannerStore.getState().closePlanner();
    expect(useRoutePlannerStore.getState().timeSpec.mode).toBe('now');
  });
});
