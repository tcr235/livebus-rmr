import React from 'react';
import { AccessibilityInfo } from 'react-native';
import * as ReactNative from 'react-native';
import { fireEvent, render, renderHook, screen } from '@testing-library/react-native';

import { A11yStopList } from '@/components/a11y/A11yStopList';
import { useArrivalAnnouncer } from '@/components/a11y/useArrivalAnnouncer';
import { ArrivalCard } from '@/components/ArrivalCard';
import { FocusHud } from '@/components/FocusHud';
import { LineFilterChips } from '@/components/LineFilterChips';
import { MapLayersPanel } from '@/components/MapLayersPanel';
import { SearchBar } from '@/components/SearchBar';
import type { Arrival, FocusSelection, Route, Stop, TrackedBus } from '@/domain/models/transit';
import { ANNOUNCE_ARRIVALS_PREF_KEY, useAccessibilityStore } from '@/store/accessibilityStore';

const STOP: Stop = {
  stopId: 'S1',
  stopCode: '1',
  stopName: 'TI Rio Doce',
  stopLat: -7.9592,
  stopLon: -34.8415,
  locationType: 1,
  stopCategory: 'ti',
};

const SELECTION: FocusSelection = {
  stop: STOP,
  routeId: 'R1',
  routeShortName: '2920',
  routeLongName: 'TI Rio Doce / TI CDU',
  tripHeadsign: 'TI CDU',
  shapeId: null,
  directionId: 0,
};

function bus(etaSeconds: number, source: TrackedBus['source'] = 'estimated_schedule'): TrackedBus {
  return {
    tripId: 'T1',
    routeId: 'R1',
    routeShortName: '2920',
    tripHeadsign: 'TI CDU',
    shapeId: null,
    lat: 0,
    lon: 0,
    bearing: 0,
    progress: 0.5,
    etaSeconds,
    distanceToTargetMeters: 1200,
    trafficLevel: 'fluid',
    trafficLabel: 'Fluido',
    source,
    sourceLabel: source === 'realtime' ? 'Tempo Real' : 'Estimado · Tabela',
    status: 'in_transit',
  };
}

const ROUTES: Route[] = ['2920', '2930'].map((n) => ({
  routeId: `R${n}`,
  routeShortName: n,
  routeLongName: `Linha ${n}`,
  routeType: 3,
  routeColor: null,
  routeTextColor: null,
}));

const ARRIVAL: Arrival = {
  tripId: 'T1',
  routeId: 'R1',
  routeShortName: '2920',
  routeLongName: 'TI Rio Doce / TI CDU',
  tripHeadsign: 'TI CDU',
  directionId: 0,
  shapeId: null,
  stopId: 'S1',
  stopSequence: 1,
  arrivalSeconds: 0,
  departureSeconds: 0,
  scheduledTime: '24:15',
  etaSeconds: 240,
  serviceDateStr: '20260101',
  isPostMidnightService: true,
};

function mockFontScale(fontScale: number) {
  ReactNative.Dimensions.set({
    window: { width: 360, height: 800, scale: 3, fontScale },
    screen: { width: 360, height: 800, scale: 3, fontScale },
  });
}

afterEach(() => {
  jest.restoreAllMocks();
  mockFontScale(2);
  useAccessibilityStore.getState().reset();
});

describe('rótulos de acessibilidade nos testIDs existentes', () => {
  it('SearchBar: search-input tem label e hint', async () => {
    await render(
      <SearchBar
        topInset={0}
        query=""
        results={[]}
        isOpen={false}
        onChangeQuery={jest.fn()}
        onFocusInput={jest.fn()}
        onClear={jest.fn()}
        onCloseSearch={jest.fn()}
        onSelectResult={jest.fn()}
      />
    );
    const input = screen.getByTestId('search-input');
    expect(input.props.accessibilityLabel).toBe('Buscar parada, TI ou linha');
    expect(input.props.accessibilityHint).toBeTruthy();
  });

  it('LineFilterChips: chips são botões com estado selecionado e rótulo falado', async () => {
    await render(
      <LineFilterChips
        routes={ROUTES}
        selectedRouteId="R2920"
        onlyFavorites={false}
        quickFilterText=""
        onSelectRoute={jest.fn()}
        onToggleOnlyFavorites={jest.fn()}
        onChangeQuickFilterText={jest.fn()}
      />
    );
    const chip = screen.getByTestId('line-filter-chip-2920');
    expect(chip.props.accessibilityRole).toBe('button');
    expect(chip.props.accessibilityLabel).toBe('Linha 2920');
    expect(chip.props.accessibilityState).toEqual({ selected: true });
    expect(screen.getByTestId('line-filter-chip-2930').props.accessibilityState).toEqual({
      selected: false,
    });
    expect(screen.getByTestId('line-filter-favorites-toggle').props.accessibilityRole).toBe('switch');
  });

  it('FocusHud: focus-hud e focus-exit-button, com Estimado vs Tempo Real', async () => {
    const { rerender } = await render(
      <FocusHud selection={SELECTION} trackedBuses={[bus(240)]} bottomInset={0} onExit={jest.fn()} />
    );
    const hud = screen.getByTestId('focus-hud');
    expect(hud.props.accessibilityRole).toBe('summary');
    expect(hud.props.accessibilityLabel).toContain('estimado por tabela');
    const exit = screen.getByTestId('focus-exit-button');
    expect(exit.props.accessibilityRole).toBe('button');
    expect(exit.props.accessibilityLabel).toBe('Sair do Modo Foco');

    await rerender(
      <FocusHud
        selection={SELECTION}
        trackedBuses={[bus(240, 'realtime')]}
        bottomInset={0}
        onExit={jest.fn()}
      />
    );
    expect(screen.getByTestId('focus-hud').props.accessibilityLabel).toContain('tempo real');
  });

  it('ArrivalCard: fala a linha, o tempo e a origem; botões têm role', async () => {
    await render(
      <ArrivalCard
        arrival={ARRIVAL}
        isFavoriteRoute={false}
        onToggleFavoriteRoute={jest.fn()}
        onTrackBus={jest.fn()}
      />
    );
    expect(
      screen.getByLabelText('Linha 2920, sai em 4 minutos, estimado por tabela, sentido TI CDU')
    ).toBeTruthy();
    expect(screen.getByTestId('track-bus-button-2920').props.accessibilityRole).toBe('button');
    expect(screen.getByTestId('line-favorite-button-2920').props.accessibilityRole).toBe('switch');
  });
});

describe('fontScale 2.0', () => {
  it('renderiza chips, card e HUD sem truncar texto (sem numberOfLines) e sem altura fixa', async () => {
    mockFontScale(2);
    await render(
      <>
        <LineFilterChips
          routes={ROUTES}
          selectedRouteId={null}
          onlyFavorites={false}
          quickFilterText=""
          onSelectRoute={jest.fn()}
          onToggleOnlyFavorites={jest.fn()}
          onChangeQuickFilterText={jest.fn()}
        />
        <ArrivalCard
          arrival={ARRIVAL}
          isFavoriteRoute
          onToggleFavoriteRoute={jest.fn()}
          onTrackBus={jest.fn()}
        />
        <FocusHud selection={SELECTION} trackedBuses={[bus(240)]} bottomInset={0} onExit={jest.fn()} />
      </>
    );
    const headsigns = screen.getAllByText('Sentido TI CDU');
    expect(headsigns.length).toBe(2);
    for (const node of headsigns) {
      expect(node.props.numberOfLines).toBeUndefined();
      expect(node.props.maxFontSizeMultiplier).toBe(2);
    }
    expect(screen.getByText('TI Rio Doce / TI CDU').props.numberOfLines).toBeUndefined();

    const flat = (id: string) => ReactNative.StyleSheet.flatten(screen.getByTestId(id).props.style);
    // minHeight cresce com a fonte e nunca há altura fixa.
    expect(flat('line-filter-chip-2920').minHeight).toBe(80);
    expect(flat('line-filter-chip-2920').height).toBeUndefined();
    expect(flat('focus-exit-button').height).toBeUndefined();
    expect(flat('focus-exit-button').minHeight).toBeGreaterThanOrEqual(84);
    expect(screen.getByTestId('focus-hud-eta').props.maxFontSizeMultiplier).toBe(2);
  });

  it('em fonte normal mantém truncamento de 1 linha', async () => {
    mockFontScale(1);
    await render(
      <FocusHud selection={SELECTION} trackedBuses={[bus(240)]} bottomInset={0} onExit={jest.fn()} />
    );
    expect(screen.getByText('Sentido TI CDU').props.numberOfLines).toBe(1);
  });
});

describe('lista alternativa de paradas', () => {
  it('renderiza itens navegáveis com rótulo falado e seleciona ao tocar', async () => {
    const onSelect = jest.fn();
    await render(
      <A11yStopList
        visible
        stops={[STOP, { ...STOP, stopId: 'S2', stopName: 'Parada Longe', stopCategory: 'stop', stopLat: -7.9, stopLon: -34.8 }]}
        center={{ lat: -7.9593, lon: -34.8415 }}
        topInset={0}
        onSelectStop={onSelect}
        onClose={jest.fn()}
      />
    );
    const item = screen.getByTestId('a11y-stop-list-item-0');
    expect(item.props.accessibilityRole).toBe('button');
    expect(item.props.accessibilityLabel).toMatch(/^Terminal Integrado TI Rio Doce, a \d+ metros$/);
    expect(screen.queryByTestId('a11y-stop-list-item-1')).toBeNull();
    await fireEvent.press(item);
    expect(onSelect).toHaveBeenCalledWith(STOP);
  });

  it('mostra estado vazio e não renderiza quando invisível', async () => {
    const { rerender } = await render(
      <A11yStopList visible stops={[]} center={{ lat: 0, lon: 0 }} topInset={0} onSelectStop={jest.fn()} onClose={jest.fn()} />
    );
    expect(screen.getByTestId('a11y-stop-list-empty')).toBeTruthy();
    await rerender(
      <A11yStopList visible={false} stops={[]} center={{ lat: 0, lon: 0 }} topInset={0} onSelectStop={jest.fn()} onClose={jest.fn()} />
    );
    expect(screen.queryByTestId('a11y-stop-list')).toBeNull();
  });
});

describe('toggle Anunciar chegadas', () => {
  const layers = { stops: true, bikeStations: false, cyclingNetwork: false, scooters: false };

  it('MapLayersPanel expõe switch com estado e abre a lista de paradas', async () => {
    const toggle = jest.fn();
    const openList = jest.fn();
    await render(
      <MapLayersPanel
        visible
        bottomOffset={0}
        layers={layers}
        isScooterConfigured={false}
        onToggleLayer={jest.fn()}
        announceArrivals
        onToggleAnnounceArrivals={toggle}
        onOpenAccessibleStopList={openList}
        onClose={jest.fn()}
      />
    );
    const sw = screen.getByTestId('a11y-announce-toggle');
    expect(sw.props.accessibilityRole).toBe('switch');
    expect(sw.props.accessibilityState).toEqual({ checked: true });
    await fireEvent.press(sw);
    await fireEvent.press(screen.getByTestId('a11y-stop-list-button'));
    expect(toggle).toHaveBeenCalled();
    expect(openList).toHaveBeenCalled();
  });

  it('store persiste e carrega a preferência em user_preferences', async () => {
    const saved = new Map<string, string>();
    const prefs = {
      getPreference: async (k: string) => saved.get(k) ?? null,
      setPreference: async (k: string, v: string) => void saved.set(k, v),
    };
    await useAccessibilityStore.getState().setAnnounceArrivals(true, prefs);
    expect(saved.get(ANNOUNCE_ARRIVALS_PREF_KEY)).toBe('true');
    useAccessibilityStore.getState().reset();
    await useAccessibilityStore.getState().loadAccessibilityPreferences(prefs);
    expect(useAccessibilityStore.getState().announceArrivals).toBe(true);
  });
});

describe('useArrivalAnnouncer', () => {
  it('não anuncia com o toggle desligado', async () => {
    const announce = jest.fn();
    await renderHook(() =>
      useArrivalAnnouncer({ selection: SELECTION, trackedBuses: [bus(240)], alightProgress: null, announce })
    );
    expect(announce).not.toHaveBeenCalled();
  });

  it('anuncia com throttle e distingue origem; "chegando" uma vez', async () => {
    useAccessibilityStore.setState({ announceArrivals: true });
    const announce = jest.fn();
    let now = 0;
    const { rerender } = await renderHook(
      (p: { buses: TrackedBus[] }) =>
        useArrivalAnnouncer({
          selection: SELECTION,
          trackedBuses: p.buses,
          alightProgress: null,
          announce,
          nowMs: () => now,
        }),
      { initialProps: { buses: [bus(600)] } }
    );
    expect(announce).toHaveBeenCalledWith('Linha 2920 chega em 10 minutos, estimado por tabela');

    now = 2_000;
    await rerender({ buses: [bus(590)] });
    expect(announce).toHaveBeenCalledTimes(1);

    now = 5_000;
    await rerender({ buses: [bus(30, 'realtime')] });
    expect(announce).toHaveBeenLastCalledWith('Linha 2920 chegando em TI Rio Doce, tempo real');
    expect(announce).toHaveBeenCalledTimes(2);

    now = 7_000;
    await rerender({ buses: [bus(20, 'realtime')] });
    expect(announce).toHaveBeenCalledTimes(2);
  });

  it('anuncia estágio do alerta de desembarque uma vez por mudança', async () => {
    useAccessibilityStore.setState({ announceArrivals: true });
    const announce = jest.fn();
    const progress = (stage: 'approaching' | 'imminent') =>
      ({
        stage,
        stopsRemaining: 2,
        distanceRemainingMeters: 400,
        targetStop: { stopName: 'Av. Norte' },
      }) as never;
    const { rerender } = await renderHook(
      (p: { stage: 'approaching' | 'imminent' }) =>
        useArrivalAnnouncer({
          selection: null,
          trackedBuses: [],
          alightProgress: progress(p.stage),
          announce,
          nowMs: () => 0,
        }),
      { initialProps: { stage: 'approaching' as 'approaching' | 'imminent' } }
    );
    expect(announce).toHaveBeenCalledWith('Aproximando: Av. Norte, 2 paradas, 400 metros');
    await rerender({ stage: 'imminent' });
    expect(announce).toHaveBeenLastCalledWith('Desça agora: Av. Norte, 2 paradas, 400 metros');
    await rerender({ stage: 'imminent' });
    expect(announce).toHaveBeenCalledTimes(2);
  });

  it('usa AccessibilityInfo.announceForAccessibility por padrão', async () => {
    useAccessibilityStore.setState({ announceArrivals: true });
    const spy = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
    await renderHook(() =>
      useArrivalAnnouncer({ selection: SELECTION, trackedBuses: [bus(300)], alightProgress: null })
    );
    expect(spy).toHaveBeenCalledTimes(1);
  });
});
