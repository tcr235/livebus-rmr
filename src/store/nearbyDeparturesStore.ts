import { create } from 'zustand';

import type { NearbyDeparturesQueryResult } from '@/data/db/nearbyDeparturesQuery';
import type { TransitRepository } from '@/data/db/transitRepository';
import {
  DEFAULT_NEARBY_RADIUS_METERS,
  groupNearbyDepartures,
  type NearbyAnchor,
  type NearbyDepartureGroup,
} from '@/domain/nearby/nearbyDepartures';

export type NearbyAnchorPreference = 'auto' | 'map_center';

export interface NearbyDeparturesState {
  isOpen: boolean;
  radiusMeters: number;
  anchorPreference: NearbyAnchorPreference;
  anchor: NearbyAnchor | null;
  isLoading: boolean;
  error: string | null;
  nearbyStopCount: number;
  groups: NearbyDepartureGroup[];
  rawResult: NearbyDeparturesQueryResult | null;
  requestSeq: number;

  openPanel: () => void;
  closePanel: () => void;
  setRadiusMeters: (radiusMeters: number) => void;
  setAnchorPreference: (preference: NearbyAnchorPreference) => void;
  refresh: (params: {
    transitRepo: TransitRepository;
    anchor: NearbyAnchor;
    favoriteRouteIds: readonly string[];
    now: Date;
    radiusMeters?: number;
  }) => Promise<void>;
  regroup: (favoriteRouteIds: readonly string[]) => void;
  reset: () => void;
}

const INITIAL_STATE = {
  isOpen: false,
  radiusMeters: DEFAULT_NEARBY_RADIUS_METERS,
  anchorPreference: 'auto' as NearbyAnchorPreference,
  anchor: null as NearbyAnchor | null,
  isLoading: false,
  error: null as string | null,
  nearbyStopCount: 0,
  groups: [] as NearbyDepartureGroup[],
  rawResult: null as NearbyDeparturesQueryResult | null,
  requestSeq: 0,
};

export const useNearbyDeparturesStore = create<NearbyDeparturesState>((set, get) => ({
  ...INITIAL_STATE,

  openPanel: () => set({ isOpen: true, error: null }),

  closePanel: () => set({ isOpen: false }),

  setRadiusMeters: (radiusMeters) => set({ radiusMeters }),

  setAnchorPreference: (anchorPreference) => set({ anchorPreference }),

  refresh: async ({ transitRepo, anchor, favoriteRouteIds, now, radiusMeters }) => {
    const effectiveRadius = radiusMeters ?? get().radiusMeters;
    const seq = get().requestSeq + 1;
    set({
      isLoading: true,
      error: null,
      anchor,
      radiusMeters: effectiveRadius,
      requestSeq: seq,
    });

    try {
      const result = await transitRepo.getNearbyDepartures(anchor.lat, anchor.lon, now, {
        radiusMeters: effectiveRadius,
      });

      if (get().requestSeq !== seq) {
        return;
      }

      const groups = groupNearbyDepartures({
        stops: result.stops,
        arrivals: result.arrivals,
        favoriteRouteIds,
        stopIdAliasMap: result.stopIdAliasMap,
      });

      set({
        isLoading: false,
        error: null,
        nearbyStopCount: result.stops.length,
        rawResult: result,
        groups,
      });
    } catch (err) {
      if (get().requestSeq !== seq) {
        return;
      }
      const message =
        err instanceof Error ? err.message : 'Erro ao consultar partidas próximas.';
      set({
        isLoading: false,
        error: message,
      });
    }
  },

  regroup: (favoriteRouteIds) => {
    const raw = get().rawResult;
    if (!raw) {
      return;
    }
    set({
      groups: groupNearbyDepartures({
        stops: raw.stops,
        arrivals: raw.arrivals,
        favoriteRouteIds,
        stopIdAliasMap: raw.stopIdAliasMap,
      }),
    });
  },

  reset: () => set({ ...INITIAL_STATE }),
}));
