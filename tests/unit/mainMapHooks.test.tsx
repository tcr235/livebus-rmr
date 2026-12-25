import React, { useEffect } from 'react';
import { BackHandler, Keyboard } from 'react-native';
import { act, render, waitFor } from '@testing-library/react-native';

import { useAndroidBackNavigation } from '@/components/mainMap/useAndroidBackNavigation';
import { useLiveFocusTracking } from '@/components/mainMap/useLiveFocusTracking';
import { useStopSheetState } from '@/components/mainMap/useStopSheetState';
import type { FavoritesRepository } from '@/data/db/favoritesRepository';
import type { TransitRepository } from '@/data/db/transitRepository';
import type { LiveTrackingBridge } from '@/data/tracking/liveTrackingBridge';
import type { Arrival, Route, ScheduleEntry, Stop } from '@/domain/models/transit';
import type { BusTrackingProvider } from '@/domain/tracking/types';
import { useFocusTrackingStore } from '@/store/focusTrackingStore';

const mockStop: Stop = {
  stopId: 'S1',
  stopCode: '100',
  stopName: 'TI Rio Doce',
  stopLat: -7.962,
  stopLon: -34.841,
  locationType: 1,
  parentStation: null,
  stopCategory: 'ti',
};

const mockStop2: Stop = {
  ...mockStop,
  stopId: 'S2',
  stopName: 'TI PE-15',
};

const mockRoute: Route = {
  routeId: 'R2920',
  routeShortName: '2920',
  routeLongName: 'TI Rio Doce / CDU',
  routeType: 3,
  routeColor: null,
  routeTextColor: null,
};

const mockArrival: Arrival = {
  tripId: 'T1',
  routeId: 'R2920',
  routeShortName: '2920',
  routeLongName: 'TI Rio Doce / CDU',
  tripHeadsign: 'CDU',
  shapeId: 'SH1',
  directionId: 0,
  stopId: 'S1',
  stopSequence: 1,
  arrivalSeconds: 36600,
  departureSeconds: 36600,
  scheduledTime: '10:10',
  etaSeconds: 600,
  serviceDateStr: '20261207',
  isPostMidnightService: false,
};

const mockScheduleEntry: ScheduleEntry = {
  tripId: 'T1',
  routeId: 'R2920',
  routeShortName: '2920',
  directionId: 0,
  tripHeadsign: 'CDU',
  shapeId: 'SH1',
  arrivalSeconds: 36600,
  scheduledTime: '10:10',
  isPast: false,
};

describe('Hooks extraídos de MainMapScreen', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('useAndroidBackNavigation', () => {
    it('respeita a pilha completa de prioridade do botão Voltar e keyboardDidHide', async () => {
      let backCallback: (() => boolean) | null = null;
      let keyboardHideCallback: (() => void) | null = null;

      jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, cb) => {
        backCallback = cb as () => boolean;
        return { remove: jest.fn() };
      });
      jest.spyOn(Keyboard, 'addListener').mockImplementation((event, cb) => {
        if (event === 'keyboardDidHide') keyboardHideCallback = cb as () => void;
        return { remove: jest.fn() } as ReturnType<typeof Keyboard.addListener>;
      });

      const baseProps: Parameters<typeof useAndroidBackNavigation>[0] = {
        isDbReady: true,
        isOnboardingVisible: true,
        onboardingStep: 1,
        previousOnboardingStep: jest.fn(),
        completeOnboarding: jest.fn(async () => undefined),
        favoritesRepo: {} as FavoritesRepository,
        isAboutOpen: true,
        setAboutOpen: jest.fn(),
        isSearchOpen: true,
        searchQuery: '',
        handleCloseSearch: jest.fn(),
        pickingField: 'origin',
        cancelPickingOnMap: jest.fn(),
        isPlannerOpen: true,
        selectedItinerary: { id: 'IT1' } as never,
        selectItinerary: jest.fn(),
        closePlanner: jest.fn(),
        activeSelection: { routeId: 'R2920' } as never,
        stopTracking: jest.fn(),
        selectedStop: mockStop,
        clearSelectedStop: jest.fn(),
        isNearbyOpen: true,
        closeNearby: jest.fn(),
        isLayersPanelOpen: true,
        setLayersPanelOpen: jest.fn(),
        selectedBikeStation: { id: 'BK1' } as never,
        selectBikeStation: jest.fn(),
        isFavoritesOpen: true,
        setFavoritesOpen: jest.fn(),
        routePreview: { stops: [] } as never,
        clearRoutePreview: jest.fn(),
      };

      function Harness(props: typeof baseProps) {
        useAndroidBackNavigation(props);
        return null;
      }

      const { rerender } = await render(<Harness {...baseProps} />);

      // 1a. Onboarding passo 2 (index 1) -> volta para passo 1
      expect(backCallback!()).toBe(true);
      expect(baseProps.previousOnboardingStep).toHaveBeenCalledTimes(1);

      // 1b. Onboarding passo 1 (index 0) -> conclui
      await rerender(<Harness {...baseProps} onboardingStep={0} />);
      expect(backCallback!()).toBe(true);
      expect(baseProps.completeOnboarding).toHaveBeenCalledTimes(1);

      // 2. About
      let p = { ...baseProps, isOnboardingVisible: false };
      await rerender(<Harness {...p} />);
      expect(backCallback!()).toBe(true);
      expect(baseProps.setAboutOpen).toHaveBeenCalledWith(false);

      // 3. Search + keyboardDidHide vazio vs preenchido
      p = { ...p, isAboutOpen: false };
      await rerender(<Harness {...p} searchQuery="2920" />);
      keyboardHideCallback!();
      expect(baseProps.handleCloseSearch).not.toHaveBeenCalled();

      await rerender(<Harness {...p} searchQuery="   " />);
      keyboardHideCallback!();
      expect(baseProps.handleCloseSearch).toHaveBeenCalledTimes(1);
      expect(backCallback!()).toBe(true);
      expect(baseProps.handleCloseSearch).toHaveBeenCalledTimes(2);

      // 4. Pin picker
      p = { ...p, isSearchOpen: false };
      await rerender(<Harness {...p} />);
      expect(backCallback!()).toBe(true);
      expect(baseProps.cancelPickingOnMap).toHaveBeenCalledTimes(1);

      // 5a. Planner com itinerário selecionado
      p = { ...p, pickingField: null };
      await rerender(<Harness {...p} />);
      expect(backCallback!()).toBe(true);
      expect(baseProps.selectItinerary).toHaveBeenCalledWith(null);

      // 5b. Planner sem itinerário
      p = { ...p, selectedItinerary: null };
      await rerender(<Harness {...p} />);
      expect(backCallback!()).toBe(true);
      expect(baseProps.closePlanner).toHaveBeenCalledTimes(1);

      // 6. Modo Foco
      p = { ...p, isPlannerOpen: false };
      await rerender(<Harness {...p} />);
      expect(backCallback!()).toBe(true);
      expect(baseProps.stopTracking).toHaveBeenCalledTimes(1);

      // 7. Stop sheet
      p = { ...p, activeSelection: null };
      await rerender(<Harness {...p} />);
      expect(backCallback!()).toBe(true);
      expect(baseProps.clearSelectedStop).toHaveBeenCalledTimes(1);

      // 7b. Nearby departures sheet
      p = { ...p, selectedStop: null };
      await rerender(<Harness {...p} />);
      expect(backCallback!()).toBe(true);
      expect(baseProps.closeNearby).toHaveBeenCalledTimes(1);

      // 8. Layers panel
      p = { ...p, isNearbyOpen: false };
      await rerender(<Harness {...p} />);
      expect(backCallback!()).toBe(true);
      expect(baseProps.setLayersPanelOpen).toHaveBeenCalledWith(false);

      // 9. Bike station sheet
      p = { ...p, isLayersPanelOpen: false };
      await rerender(<Harness {...p} />);
      expect(backCallback!()).toBe(true);
      expect(baseProps.selectBikeStation).toHaveBeenCalledWith(null);

      // 10. Favorites panel
      p = { ...p, selectedBikeStation: null };
      await rerender(<Harness {...p} />);
      expect(backCallback!()).toBe(true);
      expect(baseProps.setFavoritesOpen).toHaveBeenCalledWith(false);

      // 11. Route preview
      p = { ...p, isFavoritesOpen: false };
      await rerender(<Harness {...p} />);
      expect(backCallback!()).toBe(true);
      expect(baseProps.clearRoutePreview).toHaveBeenCalledTimes(1);

      // Nada aberto -> false
      p = { ...p, routePreview: null };
      await rerender(<Harness {...p} />);
      expect(backCallback!()).toBe(false);
    });
  });

  describe('useStopSheetState', () => {
    it('carrega linhas/chegadas, respeita pré-seleção, reseta filtros ao trocar parada e abre grade completa', async () => {
      const transitRepo = {
        getRoutesForStop: jest.fn(async () => [mockRoute]),
        getUpcomingArrivalsForStop: jest.fn(async () => [mockArrival]),
        getFullDayScheduleForStopLine: jest.fn(async () => [mockScheduleEntry]),
      } as unknown as TransitRepository;
      const nowProvider = () => new Date('2026-12-07T13:00:00.000Z');

      let latest!: ReturnType<typeof useStopSheetState>;
      function Harness(props: {
        stop: Stop | null;
        preRoute: string | null;
        preDir: number | null;
      }) {
        const state = useStopSheetState({
          transitRepo,
          selectedStop: props.stop,
          preselectedRouteId: props.preRoute,
          preselectedDirectionId: props.preDir,
          nowProvider,
        });
        useEffect(() => {
          latest = state;
        });
        return null;
      }

      const { rerender } = await render(
        <Harness stop={mockStop} preRoute="R2920" preDir={1} />
      );

      await waitFor(() => {
        expect(latest.stopRoutes).toEqual([mockRoute]);
        expect(latest.arrivals).toEqual([mockArrival]);
      });
      expect(latest.selectedRouteId).toBe('R2920');
      expect(transitRepo.getUpcomingArrivalsForStop).toHaveBeenCalledWith(
        'S1',
        expect.any(Date),
        expect.objectContaining({ directionId: 1, windowMinutes: 90, limit: 30 })
      );

      await act(async () => {
        latest.handleToggleOnlyFavorites();
        latest.handleToggleFullSchedule();
      });
      expect(latest.onlyFavorites).toBe(true);
      await waitFor(() => {
        expect(latest.fullSchedule).toEqual([mockScheduleEntry]);
      });

      // Troca de parada zera filtros derivados da chave anterior
      await rerender(<Harness stop={mockStop2} preRoute={null} preDir={null} />);
      await waitFor(() => {
        expect(latest.selectedRouteId).toBeNull();
        expect(latest.showFullSchedule).toBe(false);
      });
    });
  });

  describe('useLiveFocusTracking', () => {
    it('gerencia permissão, start/update/stop do liveTrackingBridge e eventos PiP/Encerrar', async () => {
      let pipCb: ((inPip: boolean) => void) | null = null;
      let stopCb: (() => void) | null = null;

      const bridge: LiveTrackingBridge = {
        requestNotificationPermission: jest.fn(async () => true),
        start: jest.fn(async () => undefined),
        update: jest.fn(async () => undefined),
        stop: jest.fn(async () => undefined),
        setPipAutoEnter: jest.fn(async () => undefined),
        subscribePipModeChange: jest.fn((cb) => {
          pipCb = cb;
          return () => undefined;
        }),
        subscribeStopAction: jest.fn((cb) => {
          stopCb = cb;
          return () => undefined;
        }),
      };

      const trackedBus = {
        tripId: 'T1',
        routeId: 'R2920',
        routeShortName: '2920',
        tripHeadsign: 'CDU',
        shapeId: 'SH1',
        lat: -7.97,
        lon: -34.85,
        bearing: 180,
        progress: 0.4,
        etaSeconds: 300,
        distanceToTargetMeters: 1500,
        trafficLevel: 'moderate' as const,
        trafficLabel: 'Moderado',
        source: 'estimated_schedule' as const,
        sourceLabel: 'Estimado · Tabela',
        status: 'in_transit' as const,
      };

      const trackingProvider: BusTrackingProvider = {
        getTrackedBuses: jest.fn(async () => [trackedBus]),
      };
      const transitRepo = {
        getShapePoints: jest.fn(async () => []),
      } as unknown as TransitRepository;

      let latest!: ReturnType<typeof useLiveFocusTracking>;
      function Harness() {
        const state = useLiveFocusTracking({
          transitRepo,
          trackingProvider,
          liveTrackingBridge: bridge,
          selectedStop: mockStop,
          selectStop: jest.fn(),
          closePlanner: jest.fn(),
          nowProvider: () => new Date('2026-12-07T13:00:00.000Z'),
        });
        useEffect(() => {
          latest = state;
        });
        return null;
      }

      const { unmount } = await render(<Harness />);

      await act(async () => {
        await latest.handleTrackBus(mockArrival);
      });

      await waitFor(() => {
        expect(bridge.requestNotificationPermission).toHaveBeenCalledTimes(1);
        expect(bridge.start).toHaveBeenCalledTimes(1);
        expect(bridge.setPipAutoEnter).toHaveBeenCalledWith(true);
      });

      // Atualização subsequente chama update com novo ETA/distância
      await act(async () => {
        useFocusTrackingStore.setState({
          trackedBuses: [{ ...trackedBus, etaSeconds: 180, distanceToTargetMeters: 900 }],
        });
      });
      await waitFor(() => {
        expect(bridge.update).toHaveBeenCalledWith(
          expect.objectContaining({
            routeShortName: '2920',
            etaLabel: '3 min',
            distanceLabel: '900 m',
          })
        );
      });

      // Evento nativo PiP
      await act(async () => {
        pipCb?.(true);
      });
      expect(useFocusTrackingStore.getState().isInPipMode).toBe(true);

      // Desligar widget para o serviço
      await act(async () => {
        latest.handleToggleKeepWidgetOnExit();
      });
      await waitFor(() => {
        expect(bridge.stop).toHaveBeenCalled();
        expect(bridge.setPipAutoEnter).toHaveBeenCalledWith(false);
      });

      // Ação "Encerrar" na notificação limpa o rastreamento
      await act(async () => {
        stopCb?.();
      });
      expect(useFocusTrackingStore.getState().activeSelection).toBeNull();
      await unmount();
    });
  });
});
