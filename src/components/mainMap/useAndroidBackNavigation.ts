import { useEffect } from 'react';
import { BackHandler, Keyboard } from 'react-native';

import type { FavoritesRepository } from '@/data/db/favoritesRepository';
import type { BikeStation } from '@/domain/models/micromobility';
import type { FocusSelection, RoutePreviewState, Stop } from '@/domain/models/transit';
import type { PlannedItinerary } from '@/domain/routing/types';

interface UseAndroidBackNavigationParams {
  isDbReady: boolean;
  isOnboardingVisible: boolean;
  onboardingStep: number;
  previousOnboardingStep: () => void;
  completeOnboarding: (repo: FavoritesRepository) => Promise<void>;
  favoritesRepo: FavoritesRepository;
  isLineDetailsOpen?: boolean;
  closeLineDetails?: () => void;
  isAboutOpen: boolean;
  setAboutOpen: (open: boolean) => void;
  isAlightPickerOpen?: boolean;
  closeAlightPicker?: () => void;
  isSearchOpen: boolean;
  searchQuery: string;
  handleCloseSearch: () => void;
  pickingField: 'origin' | 'destination' | null;
  cancelPickingOnMap: () => void;
  isPlannerOpen: boolean;
  selectedItinerary: PlannedItinerary | null;
  selectItinerary: (itinerary: PlannedItinerary | null) => void;
  closePlanner: () => void;
  activeSelection: FocusSelection | null;
  stopTracking: () => void;
  selectedStop: Stop | null;
  clearSelectedStop: () => void;
  isNearbyOpen?: boolean;
  closeNearby?: () => void;
  isLayersPanelOpen: boolean;
  setLayersPanelOpen: (open: boolean) => void;
  selectedBikeStation: BikeStation | null;
  selectBikeStation: (station: BikeStation | null) => void;
  isFavoritesOpen: boolean;
  setFavoritesOpen: (open: boolean) => void;
  routePreview: RoutePreviewState | null;
  clearRoutePreview: () => void;
}

export function useAndroidBackNavigation({
  isDbReady,
  isOnboardingVisible,
  onboardingStep,
  previousOnboardingStep,
  completeOnboarding,
  favoritesRepo,
  isLineDetailsOpen = false,
  closeLineDetails,
  isAboutOpen,
  setAboutOpen,
  isAlightPickerOpen = false,
  closeAlightPicker,
  isSearchOpen,
  searchQuery,
  handleCloseSearch,
  pickingField,
  cancelPickingOnMap,
  isPlannerOpen,
  selectedItinerary,
  selectItinerary,
  closePlanner,
  activeSelection,
  stopTracking,
  selectedStop,
  clearSelectedStop,
  isNearbyOpen = false,
  closeNearby,
  isLayersPanelOpen,
  setLayersPanelOpen,
  selectedBikeStation,
  selectBikeStation,
  isFavoritesOpen,
  setFavoritesOpen,
  routePreview,
  clearRoutePreview,
}: UseAndroidBackNavigationParams): void {
  // Botão Voltar nativo no Android respeitando pilha de sobreposições
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (isDbReady && isOnboardingVisible) {
        if (onboardingStep === 1) {
          previousOnboardingStep();
        } else {
          void completeOnboarding(favoritesRepo);
        }
        return true;
      }
      if (isLineDetailsOpen) {
        closeLineDetails?.();
        return true;
      }
      if (isAboutOpen) {
        setAboutOpen(false);
        return true;
      }
      if (isAlightPickerOpen) {
        closeAlightPicker?.();
        return true;
      }
      if (isSearchOpen) {
        handleCloseSearch();
        return true;
      }
      if (pickingField !== null) {
        cancelPickingOnMap();
        return true;
      }
      if (isPlannerOpen) {
        if (selectedItinerary !== null) {
          selectItinerary(null);
        } else {
          closePlanner();
        }
        return true;
      }
      if (activeSelection !== null) {
        stopTracking();
        return true;
      }
      if (selectedStop !== null) {
        clearSelectedStop();
        return true;
      }
      if (isNearbyOpen) {
        closeNearby?.();
        return true;
      }
      if (isLayersPanelOpen) {
        setLayersPanelOpen(false);
        return true;
      }
      if (selectedBikeStation !== null) {
        selectBikeStation(null);
        return true;
      }
      if (isFavoritesOpen) {
        setFavoritesOpen(false);
        return true;
      }
      if (routePreview !== null) {
        clearRoutePreview();
        return true;
      }
      return false;
    });
    return () => subscription.remove();
  }, [
    activeSelection,
    cancelPickingOnMap,
    clearRoutePreview,
    clearSelectedStop,
    closeNearby,
    closeLineDetails,
    closeAlightPicker,
    closePlanner,
    completeOnboarding,
    favoritesRepo,
    handleCloseSearch,
    isAboutOpen,
    isAlightPickerOpen,
    isLineDetailsOpen,
    isDbReady,
    isFavoritesOpen,
    isLayersPanelOpen,
    isNearbyOpen,
    isOnboardingVisible,
    isPlannerOpen,
    isSearchOpen,
    onboardingStep,
    pickingField,
    previousOnboardingStep,
    routePreview,
    selectBikeStation,
    selectItinerary,
    selectedBikeStation,
    selectedItinerary,
    selectedStop,
    setAboutOpen,
    setFavoritesOpen,
    setLayersPanelOpen,
    stopTracking,
  ]);

  // Se o primeiro "Voltar" apenas recolheu o teclado com a busca vazia, fecha o painel junto
  useEffect(() => {
    const subscription = Keyboard.addListener('keyboardDidHide', () => {
      if (isSearchOpen && searchQuery.trim().length === 0) {
        handleCloseSearch();
      }
    });
    return () => subscription.remove();
  }, [handleCloseSearch, isSearchOpen, searchQuery]);
}
