import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { Clock } from 'lucide-react-native';

import type { FavoritesRepository } from '@/data/db/favoritesRepository';
import type { Stop } from '@/domain/models/transit';
import { useAccessibilityStore } from '@/store/accessibilityStore';
import { useFavoritesStore } from '@/store/favoritesStore';
import { useMapStore } from '@/store/mapStore';
import { useMicromobilityStore } from '@/store/micromobilityStore';
import { useOnboardingStore } from '@/store/onboardingStore';
import { useRoutePlannerStore } from '@/store/routePlannerStore';
import { elevation, radii, spacing, touchTargetMin, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

import { AboutLegalModal } from '../AboutLegalModal';
import { AlightAlertStatusCard } from '../AlightAlertStatusCard';
import { AlightStopPickerModal } from '../AlightStopPickerModal';
import { BikeStationSheet } from '../BikeStationSheet';
import { FavoritesPanel } from '../FavoritesPanel';
import { FocusHud } from '../FocusHud';
import { LineDetailsSheet } from '../lineDetails/LineDetailsSheet';
import { MapLayersPanel } from '../MapLayersPanel';
import { NearbyDeparturesSheet } from '../NearbyDeparturesSheet';
import { OnboardingModal } from '../OnboardingModal';
import { QuickActions } from '../QuickActions';
import { StopBottomSheet } from '../StopBottomSheet';
import { triggerLightHaptic } from './haptics';
import type { useAlightAlert } from './useAlightAlert';
import type { useLineDetails } from './useLineDetails';
import type { useLiveFocusTracking } from './useLiveFocusTracking';
import type { useMainMapActions } from './useMainMapActions';
import type { useNearbyDeparturesState } from './useNearbyDeparturesState';
import type { usePassThroughFilter } from './usePassThroughFilter';
import type { useStopSheetState } from './useStopSheetState';

export interface MainMapOverlaysProps {
  topInset: number;
  bottomInset: number;
  favoritesRepo: FavoritesRepository;
  isAboutOpen: boolean;
  setAboutOpen: (open: boolean) => void;
  favoriteStopsList: Stop[];
  sheet: ReturnType<typeof useStopSheetState>;
  passThrough: ReturnType<typeof usePassThroughFilter>;
  lineDetails: ReturnType<typeof useLineDetails>;
  focus: ReturnType<typeof useLiveFocusTracking>;
  alightAlert: ReturnType<typeof useAlightAlert>;
  nearby: ReturnType<typeof useNearbyDeparturesState>;
  actions: ReturnType<typeof useMainMapActions>;
  onOpenWidgetConfig?: () => void;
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
  passThrough,
  lineDetails,
  focus,
  alightAlert,
  nearby,
  actions,
  onOpenWidgetConfig,
  onCenterGps,
}: MainMapOverlaysProps) {
  const theme = useTheme();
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
  const announceArrivals = useAccessibilityStore((s) => s.announceArrivals);
  const setAnnounceArrivals = useAccessibilityStore((s) => s.setAnnounceArrivals);
  const setStopListOpen = useAccessibilityStore((s) => s.setStopListOpen);

  const quickActionsBottomOffset = focus.activeSelection
    ? Math.max(bottomInset, spacing.md) + 168
    : selectedStop
      ? Math.max(bottomInset, spacing.md) + 188
      : Math.max(bottomInset, spacing.md) + 24;

  const nearbyBtnStyles = useMemo(
    () =>
      StyleSheet.create({
        pill: {
          position: 'absolute',
          left: spacing.lg,
          bottom: Math.max(bottomInset, spacing.md) + 24,
          minHeight: touchTargetMin,
          paddingHorizontal: spacing.lg,
          borderRadius: radii.pill,
          backgroundColor: theme.accent.primary,
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.xs,
          zIndex: 15,
          ...elevation.floating,
        },
        text: {
          fontSize: typography.sizes.body,
          fontWeight: '700',
          color: theme.accent.primaryText,
        },
      }),
    [bottomInset, theme]
  );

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
        onOpenWidgetConfig={
          onOpenWidgetConfig
            ? () => {
                triggerLightHaptic();
                setFavoritesOpen(false);
                onOpenWidgetConfig();
              }
            : undefined
        }
        onClose={() => setFavoritesOpen(false)}
      />

      {!selectedStop &&
      !selectedBikeStation &&
      !focus.activeSelection &&
      !isPlannerOpen &&
      !nearby.isOpen ? (
        <Pressable
          testID="nearby-departures-button"
          style={nearbyBtnStyles.pill}
          onPress={() => {
            setSearchOpen(false);
            setFavoritesOpen(false);
            setLayersPanelOpen(false);
            nearby.handleOpenNearby();
          }}
          accessibilityRole="button"
          accessibilityLabel="Abrir partidas perto de mim"
        >
          <Clock size={18} color={theme.accent.primaryText} />
          <Text style={nearbyBtnStyles.text}>Perto de mim</Text>
        </Pressable>
      ) : null}

      {!selectedStop &&
      !selectedBikeStation &&
      !focus.activeSelection &&
      !isPlannerOpen &&
      !nearby.isOpen ? (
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

      <AlightStopPickerModal
        visible={alightAlert.isPickerOpen}
        isLoading={alightAlert.isLoadingSequence}
        error={alightAlert.sequenceError}
        tripSequence={alightAlert.tripSequence}
        selectedTargetStop={alightAlert.selectedTargetStop}
        isAlertActive={alightAlert.isActive}
        onSelectStop={alightAlert.selectTargetStop}
        onConfirm={() => alightAlert.handleConfirmTarget()}
        onCancelActive={alightAlert.handleCancelAlert}
        onClose={alightAlert.closePicker}
      />

      {!focus.activeSelection && alightAlert.isActive && alightAlert.progress && alightAlert.tripSequence ? (
        <AlightAlertStatusCard
          variant="floating"
          routeShortName={alightAlert.tripSequence.routeShortName}
          progress={alightAlert.progress}
          gpsError={alightAlert.gpsError}
          topInset={topInset}
          onChangeStop={alightAlert.handleOpenChangeStop}
          onCancel={alightAlert.handleCancelAlert}
        />
      ) : null}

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
        announceArrivals={announceArrivals}
        onToggleAnnounceArrivals={() => {
          triggerLightHaptic();
          void setAnnounceArrivals(!announceArrivals, favoritesRepo);
        }}
        onOpenAccessibleStopList={() => {
          triggerLightHaptic();
          setLayersPanelOpen(false);
          setStopListOpen(true);
        }}
        onClose={() => setLayersPanelOpen(false)}
      />

      <BikeStationSheet
        station={selectedBikeStation}
        userLocation={userLocation}
        bottomInset={bottomInset}
        onPlanRouteToStation={actions.handlePlanRouteToBikeStation}
        onClose={() => selectBikeStation(null)}
      />

      <NearbyDeparturesSheet
        visible={nearby.isOpen && !isPlannerOpen && !selectedStop && !focus.activeSelection}
        isLoading={nearby.isLoading}
        error={nearby.error}
        anchor={nearby.anchor}
        hasUserLocation={nearby.hasUserLocation}
        radiusMeters={nearby.radiusMeters}
        nearbyStopCount={nearby.nearbyStopCount}
        groups={nearby.groups}
        onChangeRadius={nearby.handleChangeRadius}
        onToggleAnchor={nearby.handleToggleAnchor}
        onRefresh={nearby.handleRefreshNearby}
        onToggleFavoriteRoute={actions.handleToggleFavRoute}
        onTrackGroup={(group) => void focus.handleTrackNearbyDeparture(group)}
        onSelectStop={actions.handleSelectStop}
        onClose={nearby.handleCloseNearby}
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
        scheduleDayType={sheet.scheduleDayType}
        onSelectScheduleDayType={sheet.handleSelectScheduleDayType}
        onSelectRoute={sheet.handleSelectRoute}
        onToggleOnlyFavorites={sheet.handleToggleOnlyFavorites}
        onToggleFullSchedule={sheet.handleToggleFullSchedule}
        onToggleFavoriteStop={actions.handleToggleFavStop}
        onToggleFavoriteRoute={actions.handleToggleFavRoute}
        onTrackBus={(arrival) => void focus.handleTrackBus(arrival)}
        onOpenLineDetails={lineDetails.open}
        passThrough={{
          options: passThrough.options,
          destination: passThrough.destination,
          lines: passThrough.lines,
          isLoading: passThrough.isLoading,
          onSelectDestination: passThrough.select,
          onClear: passThrough.clear,
        }}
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
        alightAlertActive={alightAlert.isActive}
        alightAlertProgress={alightAlert.progress}
        alightAlertGpsError={alightAlert.gpsError}
        onOpenAlightAlert={() => {
          if (focus.activeSelection) {
            alightAlert.handleOpenForFocus(
              focus.activeSelection,
              focus.trackedBuses[0] ?? null
            );
          }
        }}
        onChangeAlightStop={alightAlert.handleOpenChangeStop}
        onCancelAlightAlert={alightAlert.handleCancelAlert}
        onToggleKeepWidgetOnExit={focus.handleToggleKeepWidgetOnExit}
        onOpenLineDetails={(selection) =>
          lineDetails.open(
            {
              routeId: selection.routeId,
              routeShortName: selection.routeShortName,
              routeLongName: selection.routeLongName,
            },
            selection.directionId
          )
        }
        onExit={focus.handleExitFocus}
      />

      <LineDetailsSheet
        key={lineDetails.target?.routeId ?? 'closed'}
        visible={lineDetails.isOpen}
        routeShortName={lineDetails.target?.routeShortName ?? ''}
        routeLongName={lineDetails.target?.routeLongName ?? ''}
        details={lineDetails.details}
        isLoading={lineDetails.isLoading}
        hasError={lineDetails.hasError}
        topInset={topInset}
        onSelectDirection={lineDetails.selectDirection}
        onClose={lineDetails.close}
      />
    </>
  );
}
