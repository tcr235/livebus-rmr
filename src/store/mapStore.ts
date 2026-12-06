import { create } from 'zustand';

import { RMR_BBOX, RMR_DEFAULT_CENTER } from '@/data/db/schema';
import type { TransitRepository } from '@/data/db/transitRepository';
import type { SearchResult, Stop } from '@/domain/models/transit';

export interface CameraTarget {
  lon: number;
  lat: number;
  zoom: number;
  seq: number;
}

export interface MapState {
  stops: Stop[];
  selectedStop: Stop | null;
  preselectedRouteId: string | null;
  cameraTarget: CameraTarget;
  userLocation: { lat: number; lon: number } | null;
  searchQuery: string;
  searchResults: SearchResult[];
  isSearchOpen: boolean;
  isFavoritesOpen: boolean;
  isDbReady: boolean;
  dbError: string | null;

  setDbReady: (ready: boolean, error?: string | null) => void;
  loadStops: (repo: TransitRepository) => Promise<void>;
  selectStop: (stop: Stop, preselectedRouteId?: string | null) => void;
  clearSelectedStop: () => void;
  setSearchQuery: (query: string) => void;
  setSearchOpen: (open: boolean) => void;
  runSearch: (repo: TransitRepository, query: string) => Promise<void>;
  setUserLocation: (loc: { lat: number; lon: number } | null) => void;
  focusCamera: (lon: number, lat: number, zoom?: number) => void;
  setFavoritesOpen: (open: boolean) => void;
  reset: () => void;
}

const initialCameraTarget: CameraTarget = {
  lon: RMR_DEFAULT_CENTER.lon,
  lat: RMR_DEFAULT_CENTER.lat,
  zoom: RMR_DEFAULT_CENTER.zoom,
  seq: 0,
};

export const useMapStore = create<MapState>((set, get) => ({
  stops: [],
  selectedStop: null,
  preselectedRouteId: null,
  cameraTarget: initialCameraTarget,
  userLocation: null,
  searchQuery: '',
  searchResults: [],
  isSearchOpen: false,
  isFavoritesOpen: false,
  isDbReady: false,
  dbError: null,

  setDbReady: (ready, error = null) => set({ isDbReady: ready, dbError: error }),

  loadStops: async (repo) => {
    const stops = await repo.getStopsInBoundingBox(RMR_BBOX);
    set({ stops, isDbReady: true, dbError: null });
  },

  selectStop: (stop, preselectedRouteId = null) => {
    const nextSeq = get().cameraTarget.seq + 1;
    set({
      selectedStop: stop,
      preselectedRouteId,
      searchQuery: '',
      searchResults: [],
      isSearchOpen: false,
      isFavoritesOpen: false,
      cameraTarget: {
        lon: stop.stopLon,
        lat: stop.stopLat,
        zoom: 15,
        seq: nextSeq,
      },
    });
  },

  clearSelectedStop: () => set({ selectedStop: null, preselectedRouteId: null }),

  setSearchQuery: (query) => set({ searchQuery: query }),

  setSearchOpen: (open) => set({ isSearchOpen: open }),

  runSearch: async (repo, query) => {
    set({ searchQuery: query });
    const searchResults = await repo.searchStopsAndRoutes(query, 15);
    set({ searchResults, isSearchOpen: true });
  },

  setUserLocation: (loc) => set({ userLocation: loc }),

  focusCamera: (lon, lat, zoom = 15) => {
    const nextSeq = get().cameraTarget.seq + 1;
    set({ cameraTarget: { lon, lat, zoom, seq: nextSeq } });
  },

  setFavoritesOpen: (open) => set({ isFavoritesOpen: open }),

  reset: () =>
    set({
      stops: [],
      selectedStop: null,
      preselectedRouteId: null,
      cameraTarget: initialCameraTarget,
      userLocation: null,
      searchQuery: '',
      searchResults: [],
      isSearchOpen: false,
      isFavoritesOpen: false,
      isDbReady: false,
      dbError: null,
    }),
}));
