import { create } from 'zustand';

import type { TransitRepository } from '@/data/db/transitRepository';
import type { FocusSelection, ShapePoint, TrackedBus } from '@/domain/models/transit';
import type { BusTrackingProvider } from '@/domain/tracking/types';

export interface FocusTrackingState {
  activeSelection: FocusSelection | null;
  trackedBuses: TrackedBus[];
  activeShape: ShapePoint[];
  isLoading: boolean;
  lastUpdatedAt: number | null;

  startTracking: (
    selection: FocusSelection,
    provider: BusTrackingProvider,
    transitRepo: TransitRepository,
    now?: Date
  ) => Promise<void>;
  refreshTracking: (provider: BusTrackingProvider, now?: Date) => Promise<void>;
  stopTracking: () => void;
}

export const useFocusTrackingStore = create<FocusTrackingState>((set, get) => ({
  // Regra rígida: nenhum ônibus é exibido por padrão no mapa
  activeSelection: null,
  trackedBuses: [],
  activeShape: [],
  isLoading: false,
  lastUpdatedAt: null,

  startTracking: async (selection, provider, transitRepo, now = new Date()) => {
    set({
      activeSelection: selection,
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

    set({
      activeShape,
      trackedBuses,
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
    set({
      trackedBuses,
      lastUpdatedAt: now.getTime(),
    });
  },

  stopTracking: () =>
    set({
      activeSelection: null,
      trackedBuses: [],
      activeShape: [],
      isLoading: false,
      lastUpdatedAt: null,
    }),
}));
