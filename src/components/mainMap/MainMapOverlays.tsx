import React from 'react';

import type { FavoritesRepository } from '@/data/db/favoritesRepository';
import type { Stop } from '@/domain/models/transit';
import { useFavoritesStore } from '@/store/favoritesStore';
import { useMapStore } from '@/store/mapStore';
import { useMicromobilityStore } from '@/store/micromobilityStore';
import { useOnboardingStore } from '@/store/onboardingStore';
import { useRoutePlannerStore } from '@/store/routePlannerStore';
import { spacing } from '@/theme/tokens';

import { AboutLegalModal } from '../AboutLegalModal';
import { BikeStationSheet } from '../BikeStationSheet';
import { FavoritesPanel } from '../FavoritesPanel';
import { FocusHud } from '../FocusHud';
import { MapLayersPanel } from '../MapLayersPanel';
import { OnboardingModal } from '../OnboardingModal';
import { QuickActions } from '../QuickActions';
import { StopBottomSheet } from '../StopBottomSheet';
import { triggerLightHaptic } from './haptics';
import type { useLiveFocusTracking } from './useLiveFocusTracking';
import type { useMainMapActions } from './useMainMapActions';
import type { useStopSheetState } from './useStopSheetState';

export interface MainMapOverlaysProps {
  topInset: number;
  bottomInset: number;
  favoritesRepo: FavoritesRepository;
  isAboutOpen: boolean;
  setAboutOpen: (open: boolean) => void;
  favoriteStopsList: Stop[];
  sheet: ReturnType<typeof useStopSheetState>;
  focus: ReturnType<typeof useLiveFocusTracking>;
  actions: ReturnType<typeof useMainMapActions>;
  onCenterGps: () => void;
}

export function MainMapOverlays({
  topInset,
  bottomInset,
  favoritesRepo,
  isAboutOpen,
  setAboutOpen,
  favoriteStopsList,
  sheet,
  focus,
  actions,
  onCenterGps,
}: MainMapOverlaysProps) {
  const {
    isDbReady,
    isFavoritesOpen,
    selectedStop,
    userLocation,
    setFavoritesOpen,
    setSearchOpen,
    clearSelectedStop,
  } = useMapStore();
  const { favoriteStopIds, favoriteRouteIds } = useFavoritesStore();
  const {
    layers,
    isLayersPanelOpen,
    selectedBikeStation,
    isScooterConfigured,
    setLayersPanelOpen,
    selectBikeStation,
  } = useMicromobilityStore();
  const { isVisible: isOnboardingVisible, currentStep: onboardingStep, nextStep, previousStep, completeOnboarding } =
    useOnboardingStore();
  const isPlannerOpen = useRoutePlannerStore((s) => s.isOpen);

  const quickActionsBottomOffset = focus.activeSelection
    ? Math.max(bottomInset, spacing.md) + 168
    : selectedStop
      ? Math.max(bottomInset, spacing.md) + 188
      : Math.max(bottomInset, spacing.md) + 24;

  const handleCompleteOnboarding = () => {
    void completeOnboarding(favoritesRepo);
  };

  return (
    <>
      <FavoritesPanel
        visible={isFavoritesOpen && !isPlannerOpen}
        favoriteStops={favoriteStopsList}
        favoriteRouteIds={favoriteRouteIds}
        topInset={topInset}
        onSelectStop={actions.handleSelectStop}
        onClose={() => setFavoritesOpen(false)}
      />

      {!selectedStop && !selectedBikeStation && !focus.activeSelection && !isPlannerOpen ? (
        <QuickActions
          bottomOffset={quickActionsBottomOffset}
          hasFavorites={favoriteStopIds.length > 0 || favoriteRouteIds.length > 0}
          hasExtraLayersActive={layers.bikeStations || layers.cyclingNetwork || layers.scooters}
          onCenterGps={onCenterGps}
          onOpenFavorites={() => {
            triggerLightHaptic();
            setLayersPanelOpen(false);
            setFavoritesOpen(!isFavoritesOpen);
          }}
          onOpenLayers={() => {
            triggerLightHaptic();
            setFavoritesOpen(false);
            setLayersPanelOpen(!isLayersPanelOpen);
          }}
          onOpenAbout={() => {
            triggerLightHaptic();
            setSearchOpen(false);
            setFavoritesOpen(false);
            setLayersPanelOpen(false);
            setAboutOpen(true);
          }}
        />
      ) : null}

      <AboutLegalModal visible={isAboutOpen} onClose={() => setAboutOpen(false)} />

      <OnboardingModal
        visible={isDbReady && isOnboardingVisible}
        currentStep={onboardingStep}
        onNext={nextStep}
        onBack={previousStep}
        onSkip={handleCompleteOnboarding}
        onFinish={handleCompleteOnboarding}
      />

      <MapLayersPanel
        visible={isLayersPanelOpen && !isPlannerOpen}
        bottomOffset={Math.max(bottomInset, spacing.md) + 20}
        layers={layers}
        isScooterConfigured={isScooterConfigured}
        onToggleLayer={actions.handleToggleLayer}
        onClose={() => setLayersPanelOpen(false)}
      />

      <BikeStationSheet
        station={selectedBikeStation}
        userLocation={userLocation}
        bottomInset={bottomInset}
        onPlanRouteToStation={actions.handlePlanRouteToBikeStation}
        onClose={() => selectBikeStation(null)}
      />

      <StopBottomSheet
        stop={selectedStop}
        routes={selectedStop ? sheet.stopRoutes : []}
        arrivals={selectedStop ? sheet.arrivals : []}
        fullSchedule={selectedStop && sheet.stopRoutes.length > 0 ? sheet.fullSchedule : []}
        isLoading={sheet.sheetLoading}
        isFocusModeActive={focus.activeSelection !== null}
        isFavoriteStop={selectedStop ? favoriteStopIds.includes(selectedStop.stopId) : false}
        favoriteRouteIds={favoriteRouteIds}
        selectedRouteId={sheet.selectedRouteId}
        onlyFavorites={sheet.onlyFavorites}
        showFullSchedule={sheet.showFullSchedule}
        onSelectRoute={sheet.handleSelectRoute}
        onToggleOnlyFavorites={sheet.handleToggleOnlyFavorites}
        onToggleFullSchedule={sheet.handleToggleFullSchedule}
        onToggleFavoriteStop={actions.handleToggleFavStop}
        onToggleFavoriteRoute={actions.handleToggleFavRoute}
        onTrackBus={(arrival) => void focus.handleTrackBus(arrival)}
        onClose={() => {
          focus.stopTracking();
          clearSelectedStop();
        }}
      />

      <FocusHud
        selection={focus.activeSelection}
        trackedBuses={focus.trackedBuses}
        initialEtaSeconds={focus.initialEtaSeconds}
        initialDistanceMeters={focus.initialDistanceMeters}
        keepWidgetOnExit={focus.keepWidgetOnExit}
        bottomInset={bottomInset}
        onToggleKeepWidgetOnExit={focus.handleToggleKeepWidgetOnExit}
        onExit={focus.handleExitFocus}
      />
    </>
  );
}
