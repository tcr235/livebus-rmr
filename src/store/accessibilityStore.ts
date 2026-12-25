import { create } from 'zustand';

export const ANNOUNCE_ARRIVALS_PREF_KEY = 'a11y_announce_arrivals_v1';

export interface AccessibilityPreferenceStore {
  getPreference(key: string): Promise<string | null>;
  setPreference(key: string, value: string): Promise<void>;
}

export interface AccessibilityState {
  hydrated: boolean;
  announceArrivals: boolean;
  isStopListOpen: boolean;

  loadAccessibilityPreferences: (store: AccessibilityPreferenceStore) => Promise<void>;
  setAnnounceArrivals: (value: boolean, store?: AccessibilityPreferenceStore) => Promise<void>;
  setStopListOpen: (open: boolean) => void;
  reset: () => void;
}

export const useAccessibilityStore = create<AccessibilityState>((set) => ({
  hydrated: false,
  announceArrivals: false,
  isStopListOpen: false,

  loadAccessibilityPreferences: async (store) => {
    try {
      const value = await store.getPreference(ANNOUNCE_ARRIVALS_PREF_KEY);
      set({ hydrated: true, announceArrivals: value === 'true' });
    } catch {
      set({ hydrated: true, announceArrivals: false });
    }
  },

  setAnnounceArrivals: async (value, store) => {
    set({ announceArrivals: value });
    if (store) {
      await store
        .setPreference(ANNOUNCE_ARRIVALS_PREF_KEY, value ? 'true' : 'false')
        .catch(() => undefined);
    }
  },

  setStopListOpen: (open) => set({ isStopListOpen: open }),

  reset: () => set({ hydrated: false, announceArrivals: false, isStopListOpen: false }),
}));
