import { create } from 'zustand';

import type { OnboardingStepIndex } from '@/components/onboarding/onboardingSteps';

export const ONBOARDING_COMPLETED_PREF_KEY = 'onboarding_completed_v1';
export const ONBOARDING_COMPLETED_VALUE = 'true';

export interface OnboardingPreferenceStore {
  getPreference(key: string): Promise<string | null>;
  setPreference(key: string, value: string): Promise<void>;
}

export interface OnboardingState {
  hydrated: boolean;
  isCompleted: boolean;
  isVisible: boolean;
  currentStep: OnboardingStepIndex;

  loadOnboardingStatus: (store: OnboardingPreferenceStore) => Promise<void>;
  nextStep: () => void;
  previousStep: () => void;
  completeOnboarding: (store?: OnboardingPreferenceStore) => Promise<void>;
  reopenOnboarding: () => void;
  reset: () => void;
}

export const useOnboardingStore = create<OnboardingState>((set, get) => ({
  hydrated: false,
  isCompleted: false,
  isVisible: false,
  currentStep: 0,

  loadOnboardingStatus: async (store) => {
    try {
      const value = await store.getPreference(ONBOARDING_COMPLETED_PREF_KEY);
      if (value === ONBOARDING_COMPLETED_VALUE) {
        set({
          hydrated: true,
          isCompleted: true,
          isVisible: false,
          currentStep: 0,
        });
        return;
      }
      set({
        hydrated: true,
        isCompleted: false,
        isVisible: true,
        currentStep: 0,
      });
    } catch {
      set({
        hydrated: true,
        isCompleted: false,
        isVisible: false,
        currentStep: 0,
      });
    }
  },

  nextStep: () => {
    if (get().currentStep === 0) {
      set({ currentStep: 1 });
    }
  },

  previousStep: () => {
    if (get().currentStep === 1) {
      set({ currentStep: 0 });
    }
  },

  completeOnboarding: async (store) => {
    set({
      hydrated: true,
      isCompleted: true,
      isVisible: false,
      currentStep: 0,
    });
    if (store) {
      await store
        .setPreference(ONBOARDING_COMPLETED_PREF_KEY, ONBOARDING_COMPLETED_VALUE)
        .catch(() => undefined);
    }
  },

  reopenOnboarding: () => {
    set({ isVisible: true, currentStep: 0 });
  },

  reset: () => {
    set({
      hydrated: false,
      isCompleted: false,
      isVisible: false,
      currentStep: 0,
    });
  },
}));
