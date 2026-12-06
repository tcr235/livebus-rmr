import { create } from 'zustand';

import { RMR_DEFAULT_CENTER } from '@/data/db/schema';
import type { TransitRepository } from '@/data/db/transitRepository';
import {
  estimateBoundingBoxFromCenter,
  expandBoundingBox,
  type LoadedViewportState,
  resolveViewportStopCategories,
  shouldReloadViewport,
} from '@/domain/geo/viewport';
import type {
  BoundingBox,
  RoutePreviewState,
  SearchResult,
  Stop,
} from '@/domain/models/transit';

export interface CameraTarget {
  lon: number;
  lat: number;
  zoom: number;
  bounds?: [number, number, number, number];
  seq: number;
}

export interface MapState {
  stops: Stop[];
  viewportZoom: number;
  loadedViewport: LoadedViewportState | null;
  selectedStop: Stop | null;
  preselectedRouteId: string | null;
  preselectedDirectionId: number | null;
  routePreview: RoutePreviewState | null;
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
  loadStopsForViewport: (
    repo: TransitRepository,
    bbox: BoundingBox,
    zoom: number,
    options?: { force?: boolean }
  ) => Promise<boolean>;
  selectStop: (
    stop: Stop,
    preselectedRouteId?: string | null,
    preselectedDirectionId?: number | null
  ) => void;
  clearSelectedStop: () => void;
  setRoutePreview: (preview: RoutePreviewState | null) => void;
  clearRoutePreview: () => void;
  setSearchQuery: (query: string) => void;
  setSearchOpen: (open: boolean) => void;
  runSearch: (repo: TransitRepository, query: string) => Promise<void>;
  setUserLocation: (loc: { lat: number; lon: number } | null) => void;
  focusCamera: (lon: number, lat: number, zoom?: number) => void;
  focusBounds: (bounds: [number, number, number, number]) => void;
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
  viewportZoom: RMR_DEFAULT_CENTER.zoom,
  loadedViewport: null,
  selectedStop: null,
  preselectedRouteId: null,
  preselectedDirectionId: null,
  routePreview: null,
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
    const initialBbox = estimateBoundingBoxFromCenter(
      RMR_DEFAULT_CENTER.lat,
      RMR_DEFAULT_CENTER.lon,
      RMR_DEFAULT_CENTER.zoom
    );
    await get().loadStopsForViewport(repo, initialBbox, RMR_DEFAULT_CENTER.zoom, {
      force: true,
    });
  },

  loadStopsForViewport: async (repo, bbox, zoom, options) => {
    const prev = get().loadedViewport;
    if (!options?.force && !shouldReloadViewport(prev, bbox, zoom)) {
      if (get().viewportZoom !== zoom) {
        set({ viewportZoom: zoom });
      }
      return false;
    }

    const categories = resolveViewportStopCategories(zoom);
    const expandedBbox = expandBoundingBox(bbox);
    const nextLoaded: LoadedViewportState = {
      loadedBbox: expandedBbox,
      zoom,
      categories,
    };

    if (categories.length === 0) {
      set({
        stops: [],
        viewportZoom: zoom,
        loadedViewport: nextLoaded,
        isDbReady: true,
        dbError: null,
      });
      return true;
    }

    const stops = await repo.getStopsInBoundingBox(expandedBbox, { categories });
    set({
      stops,
      viewportZoom: zoom,
      loadedViewport: nextLoaded,
      isDbReady: true,
      dbError: null,
    });
    return true;
  },

  selectStop: (stop, preselectedRouteId = null, preselectedDirectionId = null) => {
    const nextSeq = get().cameraTarget.seq + 1;
    set({
      selectedStop: stop,
      preselectedRouteId,
      preselectedDirectionId,
      searchQuery: '',
      searchResults: [],
      isSearchOpen: false,
      isFavoritesOpen: false,
      cameraTarget: {
        lon: stop.stopLon,
        lat: stop.stopLat,
        zoom: 15.5,
        seq: nextSeq,
      },
    });
  },

  clearSelectedStop: () =>
    set({ selectedStop: null, preselectedRouteId: null, preselectedDirectionId: null }),

  setRoutePreview: (preview) =>
    set({
      routePreview: preview,
      searchQuery: '',
      searchResults: [],
      isSearchOpen: false,
      isFavoritesOpen: false,
    }),

  clearRoutePreview: () => set({ routePreview: null }),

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

  focusBounds: (bounds) => {
    const nextSeq = get().cameraTarget.seq + 1;
    const centerLon = (bounds[0] + bounds[2]) / 2;
    const centerLat = (bounds[1] + bounds[3]) / 2;
    set({
      cameraTarget: {
        lon: centerLon,
        lat: centerLat,
        zoom: 13,
        bounds,
        seq: nextSeq,
      },
    });
  },

  setFavoritesOpen: (open) => set({ isFavoritesOpen: open }),

  reset: () =>
    set({
      stops: [],
      viewportZoom: RMR_DEFAULT_CENTER.zoom,
      loadedViewport: null,
      selectedStop: null,
      preselectedRouteId: null,
      preselectedDirectionId: null,
      routePreview: null,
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
