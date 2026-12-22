import { create } from 'zustand';

import type { BikePeProvider, PreferenceStore } from '@/data/micromobility/bikePeProvider';
import type { ScooterProvider } from '@/data/micromobility/scooterProvider';
import {
  type BikeStation,
  DEFAULT_MAP_LAYERS,
  type MapLayerVisibility,
  type ScooterVehicle,
} from '@/domain/models/micromobility';

const LAYERS_PREF_KEY = 'map_layers_visibility_v1';

export interface MicromobilityState {
  layers: MapLayerVisibility;
  isLayersPanelOpen: boolean;
  bikeStations: BikeStation[];
  isBikeOffline: boolean;
  bikeLastUpdated: number | null;
  isBikeLoading: boolean;
  selectedBikeStation: BikeStation | null;
  scooters: ScooterVehicle[];
  isScooterConfigured: boolean;

  loadPreferences: (store: PreferenceStore) => Promise<void>;
  toggleLayer: (key: keyof MapLayerVisibility, store?: PreferenceStore) => Promise<void>;
  setLayersPanelOpen: (open: boolean) => void;
  setScooterConfigured: (configured: boolean) => void;
  refreshBikeStations: (provider: BikePeProvider, forceRefresh?: boolean) => Promise<BikeStation[]>;
  refreshScooters: (provider: ScooterProvider) => Promise<void>;
  selectBikeStation: (station: BikeStation | null) => void;
  reset: () => void;
}

export const useMicromobilityStore = create<MicromobilityState>((set, get) => ({
  layers: { ...DEFAULT_MAP_LAYERS },
  isLayersPanelOpen: false,
  bikeStations: [],
  isBikeOffline: false,
  bikeLastUpdated: null,
  isBikeLoading: false,
  selectedBikeStation: null,
  scooters: [],
  isScooterConfigured: false,

  loadPreferences: async (store) => {
    try {
      const raw = await store.getPreference(LAYERS_PREF_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<MapLayerVisibility>;
      const isScooterConfigured = get().isScooterConfigured;
      set({
        layers: {
          stops: parsed.stops ?? DEFAULT_MAP_LAYERS.stops,
          bikeStations: parsed.bikeStations ?? DEFAULT_MAP_LAYERS.bikeStations,
          cyclingNetwork: parsed.cyclingNetwork ?? DEFAULT_MAP_LAYERS.cyclingNetwork,
          scooters: isScooterConfigured
            ? (parsed.scooters ?? DEFAULT_MAP_LAYERS.scooters)
            : false,
        },
      });
    } catch {
      // Mantém padrão limpo se preferência estiver corrompida
    }
  },

  toggleLayer: async (key, store) => {
    if (key === 'scooters' && !get().isScooterConfigured) {
      return;
    }
    const next: MapLayerVisibility = {
      ...get().layers,
      [key]: !get().layers[key],
    };
    set((state) => ({
      layers: next,
      selectedBikeStation:
        key === 'bikeStations' && !next.bikeStations ? null : state.selectedBikeStation,
    }));
    if (store) {
      await store.setPreference(LAYERS_PREF_KEY, JSON.stringify(next)).catch(() => undefined);
    }
  },

  setLayersPanelOpen: (open) => set({ isLayersPanelOpen: open }),

  setScooterConfigured: (configured) =>
    set((state) => ({
      isScooterConfigured: configured,
      layers: configured ? state.layers : { ...state.layers, scooters: false },
    })),

  refreshBikeStations: async (provider, forceRefresh = false) => {
    set({ isBikeLoading: true });
    try {
      const result = await provider.getStations({ forceRefresh });
      set({
        bikeStations: result.stations,
        isBikeOffline: result.isOfflineCache,
        bikeLastUpdated: result.lastUpdated,
        isBikeLoading: false,
      });
      return result.stations;
    } catch {
      set({ isBikeLoading: false });
      return get().bikeStations;
    }
  },

  refreshScooters: async (provider) => {
    const configured = provider.isConfigured();
    if (!configured) {
      set({ isScooterConfigured: false, scooters: [] });
      return;
    }
    const vehicles = await provider.getScooters();
    set({ isScooterConfigured: true, scooters: vehicles });
  },

  selectBikeStation: (station) => set({ selectedBikeStation: station }),

  reset: () =>
    set({
      layers: { ...DEFAULT_MAP_LAYERS },
      isLayersPanelOpen: false,
      bikeStations: [],
      isBikeOffline: false,
      bikeLastUpdated: null,
      isBikeLoading: false,
      selectedBikeStation: null,
      scooters: [],
      isScooterConfigured: false,
    }),
}));
