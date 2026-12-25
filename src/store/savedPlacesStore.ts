import { create } from 'zustand';

import type { SavedPlacesRepository } from '@/data/db/savedPlacesRepository';
import {
  type SavedPlace,
  type SavedPlaceInput,
  type SavedPlaceResult,
  sortSavedPlaces,
  validateSavedPlaceInput,
} from '@/domain/savedPlaces/savedPlaces';

export interface SavedPlacesState {
  places: SavedPlace[];
  hydrated: boolean;

  loadPlaces: (repo: SavedPlacesRepository) => Promise<void>;
  addPlace: (repo: SavedPlacesRepository, input: SavedPlaceInput) => Promise<SavedPlaceResult>;
  updatePlace: (
    repo: SavedPlacesRepository,
    id: number,
    input: SavedPlaceInput
  ) => Promise<SavedPlaceResult>;
  removePlace: (repo: SavedPlacesRepository, id: number) => Promise<void>;
  reset: () => void;
}

export const useSavedPlacesStore = create<SavedPlacesState>((set, get) => ({
  places: [],
  hydrated: false,

  loadPlaces: async (repo) => {
    await repo.initUserSchema();
    set({ places: sortSavedPlaces(await repo.listPlaces()), hydrated: true });
  },

  addPlace: async (repo, input) => {
    const error = validateSavedPlaceInput(input, get().places);
    if (error) return { ok: false, error };
    const place = await repo.insertPlace(input);
    set({ places: sortSavedPlaces([...get().places, place]) });
    return { ok: true, place };
  },

  updatePlace: async (repo, id, input) => {
    const error = validateSavedPlaceInput(input, get().places, id);
    if (error) return { ok: false, error };
    const place = await repo.updatePlace(id, input);
    if (!place) return { ok: false, error: 'invalid_name' };
    set({ places: sortSavedPlaces(get().places.map((p) => (p.id === id ? place : p))) });
    return { ok: true, place };
  },

  removePlace: async (repo, id) => {
    await repo.deletePlace(id);
    set({ places: get().places.filter((p) => p.id !== id) });
  },

  reset: () => set({ places: [], hydrated: false }),
}));
