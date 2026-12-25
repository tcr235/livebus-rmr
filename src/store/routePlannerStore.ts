import { create } from 'zustand';

import type { DayType } from '@/domain/gtfs/dayType';
import type { BikeStation } from '@/domain/models/micromobility';
import { planMultimodalBikeRoutes } from '@/domain/routing/multimodalBikeRouter';
import {
  DEFAULT_PLAN_TIME_SPEC,
  type PlanTimeMode,
  type PlanTimeSpec,
  planTransitRoutesForTimeSpec,
  roundUpToStep,
  stepSecondsOfDay,
} from '@/domain/routing/planTimeSpec';
import type {
  PlannedItinerary,
  RouteEndpoint,
  RoutingDataSource,
} from '@/domain/routing/types';

export const WALK_DISTANCE_OPTIONS_KM = [0.5, 1, 1.5, 2, 3] as const;

export type RoutePickerField = 'origin' | 'destination';

export interface RoutePlannerState {
  isOpen: boolean;
  origin: RouteEndpoint | null;
  destination: RouteEndpoint | null;
  pickingField: RoutePickerField | null;
  maxWalkKm: number | null;
  onlySingleFare: boolean;
  timeSpec: PlanTimeSpec;
  itineraries: PlannedItinerary[];
  selectedItinerary: PlannedItinerary | null;
  isPlanning: boolean;
  hasSearched: boolean;
  error: string | null;
  requestSeq: number;

  openPlanner: (defaultOrigin: RouteEndpoint) => void;
  closePlanner: () => void;
  setOrigin: (origin: RouteEndpoint) => void;
  setDestination: (destination: RouteEndpoint | null) => void;
  startPickingOnMap: (field: RoutePickerField) => void;
  cancelPickingOnMap: () => void;
  confirmPickedPoint: (endpoint: RouteEndpoint) => void;
  setMaxWalkKm: (km: number | null) => void;
  toggleOnlySingleFare: () => void;
  setTimeMode: (mode: PlanTimeMode, nowSecondsOfDay?: number) => void;
  setDayType: (dayType: DayType) => void;
  stepTime: (deltaSteps: number) => void;
  selectItinerary: (itinerary: PlannedItinerary | null) => void;
  updateSelectedItinerary: (itinerary: PlannedItinerary) => void;
  calculateRoutes: (
    dataSource: RoutingDataSource,
    now: Date,
    bikeStations?: readonly BikeStation[]
  ) => Promise<void>;
  reset: () => void;
}

export const useRoutePlannerStore = create<RoutePlannerState>((set, get) => ({
  isOpen: false,
  origin: null,
  destination: null,
  pickingField: null,
  maxWalkKm: null,
  onlySingleFare: false,
  timeSpec: DEFAULT_PLAN_TIME_SPEC,
  itineraries: [],
  selectedItinerary: null,
  isPlanning: false,
  hasSearched: false,
  error: null,
  requestSeq: 0,

  openPlanner: (defaultOrigin) =>
    set((state) => ({
      isOpen: true,
      origin: state.origin ?? defaultOrigin,
      pickingField: null,
      error: null,
    })),

  closePlanner: () =>
    set((state) => ({
      isOpen: false,
      pickingField: null,
      selectedItinerary: null,
      itineraries: [],
      destination: null,
      timeSpec: DEFAULT_PLAN_TIME_SPEC,
      hasSearched: false,
      isPlanning: false,
      error: null,
      requestSeq: state.requestSeq + 1,
    })),

  setOrigin: (origin) => set({ origin, selectedItinerary: null }),

  setDestination: (destination) =>
    set({
      destination,
      selectedItinerary: null,
      itineraries: destination ? get().itineraries : [],
      hasSearched: destination ? get().hasSearched : false,
    }),

  startPickingOnMap: (field) =>
    set({
      pickingField: field,
      selectedItinerary: null,
    }),

  cancelPickingOnMap: () => set({ pickingField: null }),

  confirmPickedPoint: (endpoint) =>
    set((state) => {
      if (state.pickingField === 'origin') {
        return {
          origin: endpoint,
          pickingField: null,
          selectedItinerary: null,
        };
      }
      if (state.pickingField === 'destination') {
        return {
          destination: endpoint,
          pickingField: null,
          selectedItinerary: null,
        };
      }
      return { pickingField: null };
    }),

  setMaxWalkKm: (km) => set({ maxWalkKm: km, selectedItinerary: null }),

  toggleOnlySingleFare: () =>
    set((state) => ({ onlySingleFare: !state.onlySingleFare, selectedItinerary: null })),

  setTimeMode: (mode, nowSecondsOfDay) =>
    set((state) => {
      const startFromNow = state.timeSpec.mode === 'now' && nowSecondsOfDay !== undefined;
      return {
        timeSpec: {
          ...state.timeSpec,
          mode,
          secondsOfDay: startFromNow
            ? roundUpToStep(nowSecondsOfDay)
            : state.timeSpec.secondsOfDay,
        },
        selectedItinerary: null,
      };
    }),

  setDayType: (dayType) =>
    set((state) => ({ timeSpec: { ...state.timeSpec, dayType }, selectedItinerary: null })),

  stepTime: (deltaSteps) =>
    set((state) => ({
      timeSpec: {
        ...state.timeSpec,
        secondsOfDay: stepSecondsOfDay(state.timeSpec.secondsOfDay, deltaSteps),
      },
      selectedItinerary: null,
    })),

  selectItinerary: (itinerary) => set({ selectedItinerary: itinerary }),

  updateSelectedItinerary: (itinerary) =>
    set((state) => {
      if (state.selectedItinerary?.id !== itinerary.id) {
        return state;
      }
      return {
        selectedItinerary: itinerary,
        itineraries: state.itineraries.map((item) =>
          item.id === itinerary.id ? itinerary : item
        ),
      };
    }),

  calculateRoutes: async (dataSource, now, bikeStations = []) => {
    const { origin, destination, maxWalkKm, onlySingleFare, timeSpec } = get();
    if (!origin || !destination) {
      return;
    }

    const seq = get().requestSeq + 1;
    set({ isPlanning: true, error: null, requestSeq: seq });

    try {
      const request = {
        origin,
        destination,
        now,
        maxWalkKm,
        onlySingleFare,
        maxTransfers: 2,
        maxResults: 10,
      };
      const [busItineraries, bikeItineraries] = await Promise.all([
        planTransitRoutesForTimeSpec(request, dataSource, timeSpec),
        // Disponibilidade de bicicletas é tempo real: só faz sentido para "Sair agora".
        timeSpec.mode === 'now' && bikeStations.length >= 2
          ? planMultimodalBikeRoutes({
              request,
              dataSource,
              bikeStations,
              maxResults: 2,
            }).catch(() => [] as PlannedItinerary[])
          : Promise.resolve([] as PlannedItinerary[]),
      ]);
      const itineraries = [...busItineraries, ...bikeItineraries];
      if (get().requestSeq !== seq) {
        return;
      }
      set({
        itineraries,
        isPlanning: false,
        hasSearched: true,
        error: null,
      });
    } catch (err) {
      if (get().requestSeq !== seq) {
        return;
      }
      set({
        itineraries: [],
        isPlanning: false,
        hasSearched: true,
        error: err instanceof Error ? err.message : 'Não foi possível calcular rotas agora.',
      });
    }
  },

  reset: () =>
    set({
      isOpen: false,
      origin: null,
      destination: null,
      pickingField: null,
      maxWalkKm: null,
      onlySingleFare: false,
      timeSpec: DEFAULT_PLAN_TIME_SPEC,
      itineraries: [],
      selectedItinerary: null,
      isPlanning: false,
      hasSearched: false,
      error: null,
      requestSeq: 0,
    }),
}));
