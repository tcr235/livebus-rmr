import { create } from 'zustand';

import type { FavoritesRepository } from '@/data/db/favoritesRepository';
import type { TransitRepository } from '@/data/db/transitRepository';
import type { Route, Stop } from '@/domain/models/transit';
import type { FavoritesWidgetBridge } from '@/data/widget/widgetBridge';
import { saveWidgetConfig } from '@/data/widget/widgetConfigRepository';
import { loadFavoritesWidgetPayload } from '@/data/widget/widgetDataService';
import { DEFAULT_WIDGET_CONFIG } from '@/domain/widget/buildWidgetPayload';
import {
  WIDGET_MAX_ROUTES,
  WIDGET_MAX_STOPS,
  type WidgetConfig,
  type WidgetPayload,
} from '@/domain/widget/types';

export interface WidgetConfigState {
  config: WidgetConfig;
  payload: WidgetPayload | null;
  favoriteStops: Stop[];
  favoriteRoutes: Route[];
  isLoading: boolean;
  isSaving: boolean;
  savedNotice: boolean;
  error: string | null;
  hydrated: boolean;

  load: (
    transitRepo: TransitRepository,
    favoritesRepo: FavoritesRepository,
    now?: Date
  ) => Promise<void>;
  toggleStop: (
    stopId: string,
    transitRepo: TransitRepository,
    favoritesRepo: FavoritesRepository,
    now?: Date
  ) => Promise<void>;
  toggleRoute: (
    routeId: string,
    transitRepo: TransitRepository,
    favoritesRepo: FavoritesRepository,
    now?: Date
  ) => Promise<void>;
  toggleOnlyFavoriteRoutes: (
    transitRepo: TransitRepository,
    favoritesRepo: FavoritesRepository,
    now?: Date
  ) => Promise<void>;
  save: (
    transitRepo: TransitRepository,
    favoritesRepo: FavoritesRepository,
    widgetBridge: FavoritesWidgetBridge,
    now?: Date
  ) => Promise<WidgetPayload | null>;
  clearSavedNotice: () => void;
  reset: () => void;
}

function emptyConfig(): WidgetConfig {
  return {
    ...DEFAULT_WIDGET_CONFIG,
    selectedStopIds: [],
    selectedRouteIds: [],
  };
}

export const useWidgetConfigStore = create<WidgetConfigState>((set, get) => ({
  config: emptyConfig(),
  payload: null,
  favoriteStops: [],
  favoriteRoutes: [],
  isLoading: false,
  isSaving: false,
  savedNotice: false,
  error: null,
  hydrated: false,

  load: async (transitRepo, favoritesRepo, now = new Date()) => {
    set({ isLoading: true, error: null, savedNotice: false });
    try {
      await favoritesRepo.initUserSchema();
      const result = await loadFavoritesWidgetPayload({ transitRepo, favoritesRepo, now });
      set({
        config: result.config,
        payload: result.payload,
        favoriteStops: result.favoriteStops,
        favoriteRoutes: result.favoriteRoutes,
        isLoading: false,
        hydrated: true,
      });
    } catch (err) {
      set({
        isLoading: false,
        error: err instanceof Error ? err.message : 'Erro ao carregar configuração do widget.',
      });
    }
  },

  toggleStop: async (stopId, transitRepo, favoritesRepo, now = new Date()) => {
    const current = get().config;
    const exists = current.selectedStopIds.includes(stopId);
    let nextStopIds: string[];
    if (exists) {
      nextStopIds = current.selectedStopIds.filter((id) => id !== stopId);
    } else if (current.selectedStopIds.length < WIDGET_MAX_STOPS) {
      nextStopIds = [...current.selectedStopIds, stopId];
    } else {
      return;
    }

    const nextConfig: WidgetConfig = { ...current, selectedStopIds: nextStopIds };
    set({ config: nextConfig, savedNotice: false, error: null });
    try {
      const result = await loadFavoritesWidgetPayload({
        transitRepo,
        favoritesRepo,
        now,
        configOverride: nextConfig,
      });
      set({ payload: result.payload });
    } catch {
      // Mantém seleção local mesmo se o preview falhar
    }
  },

  toggleRoute: async (routeId, transitRepo, favoritesRepo, now = new Date()) => {
    const current = get().config;
    const exists = current.selectedRouteIds.includes(routeId);
    let nextRouteIds: string[];
    if (exists) {
      nextRouteIds = current.selectedRouteIds.filter((id) => id !== routeId);
    } else if (current.selectedRouteIds.length < WIDGET_MAX_ROUTES) {
      nextRouteIds = [...current.selectedRouteIds, routeId];
    } else {
      return;
    }

    const nextConfig: WidgetConfig = { ...current, selectedRouteIds: nextRouteIds };
    set({ config: nextConfig, savedNotice: false, error: null });
    try {
      const result = await loadFavoritesWidgetPayload({
        transitRepo,
        favoritesRepo,
        now,
        configOverride: nextConfig,
      });
      set({ payload: result.payload });
    } catch {
      // Mantém seleção local
    }
  },

  toggleOnlyFavoriteRoutes: async (transitRepo, favoritesRepo, now = new Date()) => {
    const current = get().config;
    const nextConfig: WidgetConfig = {
      ...current,
      onlyFavoriteRoutes: !current.onlyFavoriteRoutes,
    };
    set({ config: nextConfig, savedNotice: false, error: null });
    try {
      const result = await loadFavoritesWidgetPayload({
        transitRepo,
        favoritesRepo,
        now,
        configOverride: nextConfig,
      });
      set({ payload: result.payload });
    } catch {
      // Mantém toggle local
    }
  },

  save: async (transitRepo, favoritesRepo, widgetBridge, now = new Date()) => {
    set({ isSaving: true, error: null, savedNotice: false });
    try {
      const savedConfig = await saveWidgetConfig(favoritesRepo, get().config);
      const result = await loadFavoritesWidgetPayload({
        transitRepo,
        favoritesRepo,
        now,
        configOverride: savedConfig,
      });
      await widgetBridge.syncPayload(result.payload);
      await widgetBridge.schedulePeriodicUpdates();
      set({
        config: savedConfig,
        payload: result.payload,
        isSaving: false,
        savedNotice: true,
      });
      return result.payload;
    } catch (err) {
      set({
        isSaving: false,
        error: err instanceof Error ? err.message : 'Erro ao salvar configuração do widget.',
      });
      return null;
    }
  },

  clearSavedNotice: () => set({ savedNotice: false }),

  reset: () =>
    set({
      config: emptyConfig(),
      payload: null,
      favoriteStops: [],
      favoriteRoutes: [],
      isLoading: false,
      isSaving: false,
      savedNotice: false,
      error: null,
      hydrated: false,
    }),
}));
