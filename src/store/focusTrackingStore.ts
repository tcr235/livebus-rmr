import { create } from 'zustand';

import type { TransitRepository } from '@/data/db/transitRepository';
import type { FocusSelection, ShapePoint, TrackedBus } from '@/domain/models/transit';
import type { BusTrackingProvider } from '@/domain/tracking/types';

export interface FocusTrackingState {
  activeSelection: FocusSelection | null;
  trackedBuses: TrackedBus[];
  activeShape: ShapePoint[];
  initialEtaSeconds: number | null;
  initialDistanceMeters: number | null;
  keepWidgetOnExit: boolean;
  isInPipMode: boolean;
  isLoading: boolean;
  lastUpdatedAt: number | null;

  startTracking: (
    selection: FocusSelection,
    provider: BusTrackingProvider,
    transitRepo: TransitRepository,
    now?: Date
  ) => Promise<void>;
  refreshTracking: (provider: BusTrackingProvider, now?: Date) => Promise<void>;
  toggleKeepWidgetOnExit: () => void;
  setIsInPipMode: (isInPip: boolean) => void;
  stopTracking: () => void;
}

export const useFocusTrackingStore = create<FocusTrackingState>((set, get) => ({
  // Regra rígida: nenhum ônibus é exibido por padrão no mapa
  activeSelection: null,
  trackedBuses: [],
  activeShape: [],
  initialEtaSeconds: null,
  initialDistanceMeters: null,
  keepWidgetOnExit: true,
  isInPipMode: false,
  isLoading: false,
  lastUpdatedAt: null,

  startTracking: async (selection, provider, transitRepo, now = new Date()) => {
    set({
      activeSelection: selection,
      initialEtaSeconds: null,
      initialDistanceMeters: null,
      isLoading: true,
    });

    const [activeShape, trackedBuses] = await Promise.all([
      selection.shapeId ? transitRepo.getShapePoints(selection.shapeId) : Promise.resolve([]),
      provider.getTrackedBuses({ selection, now }),
    ]);

    // Garante que o usuário não saiu durante o await
    if (get().activeSelection?.routeId !== selection.routeId) {
      return;
    }

    const firstBus = trackedBuses[0] ?? null;
    set({
      activeShape,
      trackedBuses,
      initialEtaSeconds: firstBus ? Math.max(120, firstBus.etaSeconds) : null,
      initialDistanceMeters: firstBus ? Math.max(200, firstBus.distanceToTargetMeters) : null,
      isLoading: false,
      lastUpdatedAt: now.getTime(),
    });
  },

  refreshTracking: async (provider, now = new Date()) => {
    const selection = get().activeSelection;
    if (!selection) {
      return;
    }
    const trackedBuses = await provider.getTrackedBuses({ selection, now });
    if (!get().activeSelection) {
      return;
    }
    const firstBus = trackedBuses[0] ?? null;
    set((state) => ({
      trackedBuses,
      initialEtaSeconds:
        state.initialEtaSeconds ?? (firstBus ? Math.max(120, firstBus.etaSeconds) : null),
      initialDistanceMeters:
        state.initialDistanceMeters ??
        (firstBus ? Math.max(200, firstBus.distanceToTargetMeters) : null),
      lastUpdatedAt: now.getTime(),
    }));
  },

  toggleKeepWidgetOnExit: () =>
    set((state) => ({ keepWidgetOnExit: !state.keepWidgetOnExit })),

  setIsInPipMode: (isInPip) => set({ isInPipMode: isInPip }),

  stopTracking: () =>
    set({
      activeSelection: null,
      trackedBuses: [],
      activeShape: [],
      initialEtaSeconds: null,
      initialDistanceMeters: null,
      isInPipMode: false,
      isLoading: false,
      lastUpdatedAt: null,
    }),
}));
