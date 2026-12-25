import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';

import { StopBottomSheet } from '@/components/StopBottomSheet';
import { PlannerTimeSelector } from '@/components/schedule/PlannerTimeSelector';
import type { PlanTimeSpec } from '@/domain/routing/planTimeSpec';
import type { Route, ScheduleEntry, Stop } from '@/domain/models/transit';

const STOP: Stop = {
  stopId: 'TI_RIO_DOCE',
  stopCode: '1',
  stopName: 'TI Rio Doce',
  stopLat: -7.95,
  stopLon: -34.84,
  locationType: 1,
  stopCategory: 'ti',
};

const ROUTES: Route[] = [
  {
    routeId: 'R2920',
    routeShortName: '2920',
    routeLongName: 'TI Rio Doce / TI CDU',
    routeType: 3,
    routeColor: null,
    routeTextColor: null,
  },
];

function entry(tripId: string, seconds: number, time: string): ScheduleEntry {
  return {
    tripId,
    routeId: 'R2920',
    routeShortName: '2920',
    tripHeadsign: 'TI CDU',
    shapeId: null,
    directionId: 0,
    arrivalSeconds: seconds,
    scheduledTime: time,
    isPast: false,
  };
}

async function renderSheet(props: Partial<React.ComponentProps<typeof StopBottomSheet>> = {}) {
  return await render(
    <StopBottomSheet
      stop={STOP}
      routes={ROUTES}
      arrivals={[]}
      fullSchedule={[]}
      isLoading={false}
      isFocusModeActive={false}
      isFavoriteStop={false}
      favoriteRouteIds={[]}
      selectedRouteId={null}
      onlyFavorites={false}
      showFullSchedule
      dbVersion="test"
      onSelectRoute={jest.fn()}
      onToggleOnlyFavorites={jest.fn()}
      onToggleFullSchedule={jest.fn()}
      onToggleFavoriteStop={jest.fn()}
      onToggleFavoriteRoute={jest.fn()}
      onTrackBus={jest.fn()}
      onClose={jest.fn()}
      {...props}
    />
  );
}

describe('PlannerTimeSelector', () => {
  const base: PlanTimeSpec = { mode: 'now', dayType: 'today', secondsOfDay: 8 * 3600 };

  async function setup(spec: PlanTimeSpec) {
    const handlers = {
      onSelectMode: jest.fn(),
      onSelectDayType: jest.fn(),
      onStepTime: jest.fn(),
    };
    await render(<PlannerTimeSelector timeSpec={spec} {...handlers} />);
    return handlers;
  }

  it('em "Sair agora" oculta horário e tipo de dia e permite trocar de modo', async () => {
    const h = await setup(base);
    expect(screen.queryByTestId('planner-time-value')).toBeNull();
    expect(screen.queryByTestId('planner-day-chip-sunday')).toBeNull();
    await fireEvent.press(screen.getByTestId('planner-time-mode-arrive'));
    expect(h.onSelectMode).toHaveBeenCalledWith('arrive');
    await fireEvent.press(screen.getByTestId('planner-time-mode-depart'));
    expect(h.onSelectMode).toHaveBeenCalledWith('depart');
  });

  it('em "Chegar até" mostra HH:MM, stepper de 15 min e chips de tipo de dia', async () => {
    const h = await setup({ mode: 'arrive', dayType: 'weekday', secondsOfDay: 8 * 3600 + 900 });
    expect(screen.getByTestId('planner-time-value').props.children).toBe('08:15');
    await fireEvent.press(screen.getByTestId('planner-time-increment'));
    await fireEvent.press(screen.getByTestId('planner-time-decrement'));
    expect(h.onStepTime).toHaveBeenNthCalledWith(1, 1);
    expect(h.onStepTime).toHaveBeenNthCalledWith(2, -1);
    await fireEvent.press(screen.getByTestId('planner-day-chip-sunday'));
    expect(h.onSelectDayType).toHaveBeenCalledWith('sunday');
    expect(screen.getByTestId('planner-day-chip-weekday').props.accessibilityState.selected).toBe(
      true
    );
  });
});

describe('StopBottomSheet · grade completa por tipo de dia', () => {
  it('exibe seletor de dia na grade e notifica a seleção', async () => {
    const onSelectScheduleDayType = jest.fn();
    await renderSheet({
      fullSchedule: [entry('T1', 20 * 3600, '20:00')],
      onSelectScheduleDayType,
    });
    await fireEvent.press(screen.getByTestId('schedule-day-chip-sunday'));
    expect(onSelectScheduleDayType).toHaveBeenCalledWith('sunday');
  });

  it('oculta o seletor de dia fora da grade completa', async () => {
    await renderSheet({ showFullSchedule: false, onSelectScheduleDayType: jest.fn() });
    expect(screen.queryByTestId('schedule-day-chip-sunday')).toBeNull();
  });

  it('marca "Último ônibus" apenas na última partida e destaca a madrugada', async () => {
    await renderSheet({
      fullSchedule: [entry('T1', 20 * 3600, '20:00'), entry('T2', 22 * 3600, '22:00')],
      onSelectScheduleDayType: jest.fn(),
    });
    expect(screen.getAllByTestId('schedule-last-bus-badge')).toHaveLength(1);
    expect(screen.getByText('Último ônibus')).toBeTruthy();
  });

  it('indica "Último · madrugada" quando a última viagem é >= 24:00', async () => {
    await renderSheet({
      fullSchedule: [entry('T1', 23 * 3600 + 30 * 60, '23:30'), entry('T2', 24 * 3600 + 20 * 60, '00:20')],
      scheduleDayType: 'saturday',
      onSelectScheduleDayType: jest.fn(),
    });
    expect(screen.getByText('Último · madrugada')).toBeTruthy();
    expect(screen.getByTestId('schedule-day-chip-saturday').props.accessibilityState.selected).toBe(
      true
    );
  });

  it('mostra mensagem vazia específica do dia selecionado', async () => {
    await renderSheet({ fullSchedule: [], scheduleDayType: 'sunday', onSelectScheduleDayType: jest.fn() });
    expect(screen.getByText(/para domingo nesta linha/)).toBeTruthy();
  });
});
