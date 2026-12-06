import { create } from 'zustand';

import type { FavoritesRepository } from '@/data/db/favoritesRepository';

export interface FavoritesState {
  favoriteStopIds: string[];
  favoriteRouteIds: string[];
  hydrated: boolean;

  loadFavorites: (repo: FavoritesRepository) => Promise<void>;
  toggleFavoriteStop: (repo: FavoritesRepository, stopId: string) => Promise<boolean>;
  toggleFavoriteRoute: (repo: FavoritesRepository, routeId: string) => Promise<boolean>;
  reset: () => void;
}

export const useFavoritesStore = create<FavoritesState>((set) => ({
  favoriteStopIds: [],
  favoriteRouteIds: [],
  hydrated: false,

  loadFavorites: async (repo) => {
    await repo.initUserSchema();
    const [favoriteStopIds, favoriteRouteIds] = await Promise.all([
      repo.getFavoriteStopIds(),
      repo.getFavoriteRouteIds(),
    ]);
    set({ favoriteStopIds, favoriteRouteIds, hydrated: true });
  },

  toggleFavoriteStop: async (repo, stopId) => {
    const added = await repo.toggleFavoriteStop(stopId);
    const favoriteStopIds = await repo.getFavoriteStopIds();
    set({ favoriteStopIds });
    return added;
  },

  toggleFavoriteRoute: async (repo, routeId) => {
    const added = await repo.toggleFavoriteRoute(routeId);
    const favoriteRouteIds = await repo.getFavoriteRouteIds();
    set({ favoriteRouteIds });
    return added;
  },

  reset: () => set({ favoriteStopIds: [], favoriteRouteIds: [], hydrated: false }),
}));
