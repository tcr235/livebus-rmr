import React, { useCallback, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { SavedPlacesRepository } from '@/data/db/savedPlacesRepository';
import { RMR_DEFAULT_CENTER } from '@/data/db/schema';
import type { WidgetDeepLinkTarget } from '@/domain/widget/types';
import { useAccessibilityStore } from '@/store/accessibilityStore';
import { useFavoritesStore } from '@/store/favoritesStore';
import { useMapStore } from '@/store/mapStore';
import { useMicromobilityStore } from '@/store/micromobilityStore';
import { useNearbyDeparturesStore } from '@/store/nearbyDeparturesStore';
import { useOnboardingStore } from '@/store/onboardingStore';
import { useRoutePlannerStore } from '@/store/routePlannerStore';
import { spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

import { A11yStopList } from './a11y/A11yStopList';
import { useArrivalAnnouncer } from './a11y/useArrivalAnnouncer';
import { LiveTrackingPipView } from './LiveTrackingPipView';
import { triggerLightHaptic } from './mainMap/haptics';
import { MainMapOverlays } from './mainMap/MainMapOverlays';
import { SavedPlacesOverlays } from './mainMap/SavedPlacesOverlays';
import { useAlightAlert } from './mainMap/useAlightAlert';
import { useAndroidBackNavigation } from './mainMap/useAndroidBackNavigation';
import { useLineDetails } from './mainMap/useLineDetails';
import { useLiveFocusTracking } from './mainMap/useLiveFocusTracking';
import { useMainMapActions } from './mainMap/useMainMapActions';
import { useMainMapBootstrap } from './mainMap/useMainMapBootstrap';
import { useMainMapProviders, type MainMapProviderProps } from './mainMap/useMainMapProviders';
import { useNearbyDeparturesState } from './mainMap/useNearbyDeparturesState';
import { usePassThroughFilter } from './mainMap/usePassThroughFilter';
import { useSavedPlaces } from './mainMap/useSavedPlaces';
import { useStopSheetState } from './mainMap/useStopSheetState';
import { useWidgetDeepLink } from './mainMap/useWidgetDeepLink';
import { MapCanvas } from './MapCanvas';
import { RouteDirectionBanner } from './RouteDirectionBanner';
import { RoutePlannerOverlay } from './RoutePlannerOverlay';
import { SearchBar, type SearchBarHandle } from './SearchBar';

export interface MainMapScreenProps extends MainMapProviderProps {
  /** Habilita lugares salvos ('Casa', 'Trabalho'…) e o botão 'Me leve pra casa'. */
  savedPlacesRepo?: SavedPlacesRepository;
  nowProvider?: () => Date;
  deepLinkTarget?: WidgetDeepLinkTarget | null;
  onDeepLinkHandled?: () => void;
  onOpenWidgetConfig?: () => void;
}

const DEFAULT_NOW_PROVIDER = () => new Date();

export function MainMapScreen(props: MainMapScreenProps) {
  const {
    transitRepo,
    favoritesRepo,
    savedPlacesRepo,
    nowProvider = DEFAULT_NOW_PROVIDER,
    deepLinkTarget = null,
    onDeepLinkHandled,
    onOpenWidgetConfig,
  } = props;
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const providers = useMainMapProviders(props);

  const searchBarRef = useRef<SearchBarHandle>(null);
  const [isAboutOpen, setAboutOpen] = useState(false);
  const [mapCenter, setMapCenter] = useState({ lat: RMR_DEFAULT_CENTER.lat, lon: RMR_DEFAULT_CENTER.lon });
  const [isMapDragging, setIsMapDragging] = useState(false);

  const mapState = useMapStore();
  const favState = useFavoritesStore();
  const microState = useMicromobilityStore();
  const onboarding = useOnboardingStore();
  const planner = useRoutePlannerStore();

  const bootstrap = useMainMapBootstrap({
    transitRepo,
    favoritesRepo,
    bikePeProvider: providers.bikePeProvider,
    scooterProvider: providers.scooterProvider,
    widgetBridge: providers.widgetBridge,
    favoriteStopIds: favState.favoriteStopIds,
    userLocation: mapState.userLocation,
    nowProvider,
  });

  const sheet = useStopSheetState({
    transitRepo,
    selectedStop: mapState.selectedStop,
    preselectedRouteId: mapState.preselectedRouteId,
    preselectedDirectionId: mapState.preselectedDirectionId,
    nowProvider,
  });

  const passThrough = usePassThroughFilter({
    transitRepo,
    selectedStop: mapState.selectedStop,
    nowProvider,
  });

  const lineDetails = useLineDetails({ transitRepo, nowProvider });

  const nearby = useNearbyDeparturesState({
    transitRepo,
    userLocation: mapState.userLocation,
    mapCenter,
    favoriteRouteIds: favState.favoriteRouteIds,
    nowProvider,
  });

  const focus = useLiveFocusTracking({
    transitRepo,
    trackingProvider: providers.trackingProvider,
    liveTrackingBridge: providers.liveTrackingBridge,
    selectedStop: mapState.selectedStop,
    selectStop: mapState.selectStop,
    closePlanner: planner.closePlanner,
    closeNearby: nearby.handleCloseNearby,
    nowProvider,
  });

  const alightAlert = useAlightAlert({
    transitRepo,
    liveTrackingBridge: providers.liveTrackingBridge,
    locationWatchProvider: providers.locationWatchProvider,
    isFocusModeActive: focus.activeSelection !== null,
  });

  useArrivalAnnouncer({
    selection: focus.activeSelection,
    trackedBuses: focus.trackedBuses,
    alightProgress: alightAlert.isActive ? alightAlert.progress : null,
  });
  const isStopListOpen = useAccessibilityStore((s) => s.isStopListOpen);
  const setStopListOpen = useAccessibilityStore((s) => s.setStopListOpen);

  const actions = useMainMapActions({
    transitRepo,
    favoritesRepo,
    bikePeProvider: providers.bikePeProvider,
    scooterProvider: providers.scooterProvider,
    widgetBridge: providers.widgetBridge,
    nowProvider,
    searchBarRef,
    defaultPlannerOrigin: bootstrap.defaultPlannerOrigin,
    stopTracking: focus.stopTracking,
  });

  const closeCompetingOverlaysForDeepLink = useCallback(() => {
    mapState.setSearchOpen(false);
    mapState.setFavoritesOpen(false);
    microState.setLayersPanelOpen(false);
    microState.selectBikeStation(null);
    if (planner.isOpen) planner.closePlanner();
    if (nearby.isOpen) nearby.handleCloseNearby();
  }, [mapState, microState, nearby, planner]);

  const stopFocusTracking = focus.stopTracking;
  const prepareForPlanner = useCallback(() => {
    const map = useMapStore.getState();
    const micro = useMicromobilityStore.getState();
    map.setSearchOpen(false);
    map.setFavoritesOpen(false);
    map.clearRoutePreview();
    map.clearSelectedStop();
    micro.setLayersPanelOpen(false);
    micro.selectBikeStation(null);
    useNearbyDeparturesStore.getState().closePanel();
    stopFocusTracking();
  }, [stopFocusTracking]);

  const savedPlaces = useSavedPlaces({
    savedPlacesRepo,
    requestCurrentLocation: bootstrap.handleRequestCurrentLocationEndpoint,
    prepareForPlanner,
  });

  const goToSavedKind = savedPlaces.goToKind;
  const handleGoToSavedPlace = useCallback(
    (kind: 'home' | 'work') => void goToSavedKind(kind),
    [goToSavedKind]
  );

  useWidgetDeepLink({
    isDbReady: mapState.isDbReady,
    deepLinkTarget,
    transitRepo,
    favoritesRepo,
    widgetBridge: providers.widgetBridge,
    nowProvider,
    selectStop: mapState.selectStop,
    closeCompetingOverlays: closeCompetingOverlaysForDeepLink,
    trackArrivalAtStop: focus.handleTrackArrivalAtStop,
    onOpenWidgetConfig,
    onGoToSavedPlace: handleGoToSavedPlace,
    onDeepLinkHandled,
  });

  useAndroidBackNavigation({
    isDbReady: mapState.isDbReady,
    isOnboardingVisible: onboarding.isVisible,
    onboardingStep: onboarding.currentStep,
    previousOnboardingStep: onboarding.previousStep,
    completeOnboarding: onboarding.completeOnboarding,
    favoritesRepo,
    isLineDetailsOpen: lineDetails.isOpen,
    closeLineDetails: lineDetails.close,
    isAboutOpen,
    setAboutOpen,
    isAlightPickerOpen: alightAlert.isPickerOpen,
    closeAlightPicker: alightAlert.closePicker,
    isSearchOpen: mapState.isSearchOpen,
    searchQuery: mapState.searchQuery,
    handleCloseSearch: actions.handleCloseSearch,
    pickingField: planner.pickingField,
    cancelPickingOnMap: planner.cancelPickingOnMap,
    isPlannerOpen: planner.isOpen,
    selectedItinerary: planner.selectedItinerary,
    selectItinerary: planner.selectItinerary,
    closePlanner: planner.closePlanner,
    activeSelection: focus.activeSelection,
    stopTracking: focus.stopTracking,
    selectedStop: mapState.selectedStop,
    clearSelectedStop: mapState.clearSelectedStop,
    isNearbyOpen: nearby.isOpen,
    closeNearby: nearby.handleCloseNearby,
    isLayersPanelOpen: microState.isLayersPanelOpen,
    setLayersPanelOpen: microState.setLayersPanelOpen,
    selectedBikeStation: microState.selectedBikeStation,
    selectBikeStation: microState.selectBikeStation,
    isFavoritesOpen: mapState.isFavoritesOpen,
    setFavoritesOpen: mapState.setFavoritesOpen,
    routePreview: mapState.routePreview,
    clearRoutePreview: mapState.clearRoutePreview,
  });

  const styles = useMemo(
    () =>
      StyleSheet.create({
        root: { flex: 1, backgroundColor: theme.surface.background },
        loadingOverlay: {
          position: 'absolute',
          top: 0,
          right: 0,
          bottom: 0,
          left: 0,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: theme.surface.background,
          gap: spacing.sm,
        },
        loadingText: { fontSize: typography.sizes.body, color: theme.surface.textSecondary, fontWeight: '600' },
      }),
    [theme]
  );

  if (mapState.dbError) {
    return (
      <View style={styles.loadingOverlay}>
        <Text style={styles.loadingText}>{mapState.dbError}</Text>
      </View>
    );
  }

  if (focus.isInPipMode && focus.activeSelection) {
    return (
      <LiveTrackingPipView
        selection={focus.activeSelection}
        trackedBuses={focus.trackedBuses}
        initialEtaSeconds={focus.initialEtaSeconds}
        initialDistanceMeters={focus.initialDistanceMeters}
      />
    );
  }

  return (
    <View style={styles.root} testID="main-map-screen">
      <MapCanvas
        stops={mapState.stops}
        viewportZoom={mapState.viewportZoom}
        viewportBbox={mapState.loadedViewport?.loadedBbox ?? null}
        cameraTarget={mapState.cameraTarget}
        activeSelection={focus.activeSelection}
        activeShape={focus.activeShape}
        trackedBuses={focus.trackedBuses}
        alightTargetStop={alightAlert.isActive ? alightAlert.progress?.targetStop ?? null : null}
        routePreview={mapState.routePreview}
        selectedItinerary={planner.selectedItinerary}
        bikeStations={microState.bikeStations}
        scooters={microState.scooters}
        showBaseStops={microState.layers.stops}
        showBikeStations={microState.layers.bikeStations}
        showCyclingNetwork={microState.layers.cyclingNetwork}
        showScooters={microState.layers.scooters}
        showZoomHint={
          !mapState.selectedStop && !planner.isOpen && !nearby.isOpen && !focus.activeSelection
        }
        bottomHintOffset={Math.max(insets.bottom, spacing.md) + 84}
        onSelectStop={actions.handleSelectStop}
        onSelectBikeStation={actions.handleSelectBikeStation}
        onSelectRoutePreviewStop={actions.handleSelectRoutePreviewStop}
        onViewportChange={actions.handleViewportChange}
        onMapDragStart={() => setIsMapDragging(true)}
        onRegionCenterChange={(center) => {
          setIsMapDragging(false);
          setMapCenter(center);
        }}
      />
      {!planner.isOpen ? (
        <SearchBar
          ref={searchBarRef}
          topInset={insets.top}
          query={mapState.searchQuery}
          results={mapState.searchResults}
          isOpen={mapState.isSearchOpen}
          onChangeQuery={actions.handleSearchChange}
          onFocusInput={actions.handleSearchFocus}
          onClear={actions.handleSearchClear}
          onCloseSearch={actions.handleCloseSearch}
          onSelectResult={(res) => void actions.handleSelectSearchResult(res)}
          onOpenRoutePlanner={actions.handleOpenRoutePlanner}
          onOpenLineDetails={(route, directionId) => lineDetails.open(route, directionId)}
          savedPlaces={savedPlaces.isEnabled ? savedPlaces.places : undefined}
          onSelectSavedPlace={(place) => void savedPlaces.goToPlace(place)}
          onEditSavedPlace={savedPlaces.openEditorForEdit}
          onAddSavedPlace={savedPlaces.openEditorForNew}
        />
      ) : null}
      <RoutePlannerOverlay
        topInset={insets.top}
        bottomInset={insets.bottom}
        dataSource={providers.routingDataSource}
        geocodingProvider={providers.geocodingProvider}
        walkingRouteProvider={providers.walkingRouteProvider}
        bikeRouteProvider={providers.bikeRouteProvider}
        bikeStations={microState.bikeStations}
        defaultOrigin={bootstrap.defaultPlannerOrigin}
        mapCenter={mapCenter}
        isMapDragging={isMapDragging}
        nowProvider={nowProvider}
        onFocusBounds={mapState.focusBounds}
        onFocusCamera={mapState.focusCamera}
        onRequestCurrentLocation={bootstrap.handleRequestCurrentLocationEndpoint}
        onTrackItineraryBus={(it) => void focus.handleTrackItineraryBus(it)}
        onOpenLegAlightAlert={(leg) => alightAlert.handleOpenForBusLeg(leg)}
      />
      {!focus.activeSelection && !planner.isOpen ? (
        <RouteDirectionBanner preview={mapState.routePreview} topInset={insets.top} onClose={() => { triggerLightHaptic(); mapState.clearRoutePreview(); }} />
      ) : null}
      <MainMapOverlays
        topInset={insets.top}
        bottomInset={insets.bottom}
        favoritesRepo={favoritesRepo}
        isAboutOpen={isAboutOpen}
        setAboutOpen={setAboutOpen}
        favoriteStopsList={bootstrap.favoriteStopsList}
        sheet={sheet}
        passThrough={passThrough}
        lineDetails={lineDetails}
        focus={focus}
        alightAlert={alightAlert}
        nearby={nearby}
        actions={actions}
        onOpenWidgetConfig={onOpenWidgetConfig}
        onCenterGps={() => void bootstrap.handleCenterGps()}
      />
      <A11yStopList
        visible={isStopListOpen}
        stops={mapState.stops}
        center={mapCenter}
        topInset={insets.top}
        onSelectStop={(stop) => {
          setStopListOpen(false);
          actions.handleSelectStop(stop);
        }}
        onClose={() => setStopListOpen(false)}
      />
      <SavedPlacesOverlays
        bottomInset={insets.bottom}
        hidden={focus.activeSelection !== null || nearby.isOpen}
        savedPlaces={savedPlaces}
        geocodingProvider={providers.geocodingProvider}
        mapCenter={mapCenter}
        requestCurrentLocation={bootstrap.handleRequestCurrentLocationEndpoint}
      />
      {!mapState.isDbReady ? (
        <View style={styles.loadingOverlay} testID="db-loading-overlay">
          <ActivityIndicator size="large" color={theme.accent.primary} />
          <Text style={styles.loadingText}>Carregando paradas de Recife e Olinda...</Text>
        </View>
      ) : null}
    </View>
  );
}
