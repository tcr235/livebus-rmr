import { type RefObject, useCallback } from 'react';
import { Keyboard } from 'react-native';

import type { FavoritesRepository } from '@/data/db/favoritesRepository';
import type { TransitRepository } from '@/data/db/transitRepository';
import type { BikePeProvider } from '@/data/micromobility/bikePeProvider';
import type { ScooterProvider } from '@/data/micromobility/scooterProvider';
import {
  type FavoritesWidgetBridge,
  syncFavoritesWidgetSilently,
} from '@/data/widget/widgetBridge';
import { computeBoundsFromPoints } from '@/domain/geo/routeGeoJson';
import type { BikeStation, MapLayerVisibility } from '@/domain/models/micromobility';
import type { BoundingBox, SearchResult, Stop } from '@/domain/models/transit';
import type { RouteEndpoint } from '@/domain/routing/types';
import { useFavoritesStore } from '@/store/favoritesStore';
import { useMapStore } from '@/store/mapStore';
import { useMicromobilityStore } from '@/store/micromobilityStore';
import { useNearbyDeparturesStore } from '@/store/nearbyDeparturesStore';
import { useRoutePlannerStore } from '@/store/routePlannerStore';

import type { SearchBarHandle } from '../SearchBar';
import { triggerLightHaptic } from './haptics';

interface UseMainMapActionsParams {
  transitRepo: TransitRepository;
  favoritesRepo: FavoritesRepository;
  bikePeProvider: BikePeProvider;
  scooterProvider: ScooterProvider;
  widgetBridge?: FavoritesWidgetBridge;
  nowProvider?: () => Date;
  searchBarRef: RefObject<SearchBarHandle | null>;
  defaultPlannerOrigin: RouteEndpoint;
  stopTracking: () => void;
}

export function useMainMapActions({
  transitRepo,
  favoritesRepo,
  bikePeProvider,
  scooterProvider,
  widgetBridge,
  nowProvider,
  searchBarRef,
  defaultPlannerOrigin,
  stopTracking,
}: UseMainMapActionsParams) {
  const {
    searchQuery,
    routePreview,
    loadStopsForViewport,
    selectStop,
    clearSelectedStop,
    setRoutePreview,
    clearRoutePreview,
    setSearchQuery,
    setSearchOpen,
    runSearch,
    focusCamera,
    focusBounds,
    setFavoritesOpen,
  } = useMapStore();
  const { toggleFavoriteStop, toggleFavoriteRoute } = useFavoritesStore();
  const {
    bikeStations,
    layers,
    toggleLayer,
    setLayersPanelOpen,
    refreshBikeStations,
    refreshScooters,
    selectBikeStation,
  } = useMicromobilityStore();
  const {
    isOpen: isPlannerOpen,
    pickingField,
    openPlanner,
    closePlanner,
    setDestination,
  } = useRoutePlannerStore();

  const handleOpenRoutePlanner = useCallback(() => {
    Keyboard.dismiss();
    triggerLightHaptic();
    clearRoutePreview();
    clearSelectedStop();
    selectBikeStation(null);
    setLayersPanelOpen(false);
    useNearbyDeparturesStore.getState().closePanel();
    stopTracking();
    setSearchOpen(false);
    setFavoritesOpen(false);
    openPlanner(defaultPlannerOrigin);
    if (bikeStations.length === 0) void refreshBikeStations(bikePeProvider);
  }, [
    bikePeProvider,
    bikeStations.length,
    clearRoutePreview,
    clearSelectedStop,
    defaultPlannerOrigin,
    openPlanner,
    refreshBikeStations,
    selectBikeStation,
    setFavoritesOpen,
    setLayersPanelOpen,
    setSearchOpen,
    stopTracking,
  ]);

  const handleSelectBikeStation = useCallback(
    (station: BikeStation) => {
      if (pickingField !== null) return;
      Keyboard.dismiss();
      triggerLightHaptic();
      clearSelectedStop();
      setLayersPanelOpen(false);
      useNearbyDeparturesStore.getState().closePanel();
      selectBikeStation(station);
    },
    [clearSelectedStop, pickingField, selectBikeStation, setLayersPanelOpen]
  );

  const handlePlanRouteToBikeStation = useCallback(
    (station: BikeStation) => {
      triggerLightHaptic();
      selectBikeStation(null);
      setLayersPanelOpen(false);
      openPlanner(defaultPlannerOrigin);
      setDestination({ label: station.name, subtitle: station.address, lat: station.lat, lon: station.lon });
      if (bikeStations.length === 0) void refreshBikeStations(bikePeProvider);
    },
    [bikePeProvider, bikeStations.length, defaultPlannerOrigin, openPlanner, refreshBikeStations, selectBikeStation, setDestination, setLayersPanelOpen]
  );

  const handleSelectStop = useCallback(
    (stop: Stop) => {
      if (pickingField !== null) return;
      Keyboard.dismiss();
      triggerLightHaptic();
      selectBikeStation(null);
      setLayersPanelOpen(false);
      useNearbyDeparturesStore.getState().closePanel();
      if (isPlannerOpen) closePlanner();
      selectStop(stop);
    },
    [closePlanner, isPlannerOpen, pickingField, selectBikeStation, selectStop, setLayersPanelOpen]
  );

  const handleSearchChange = useCallback(
    (text: string) => void runSearch(transitRepo, text),
    [runSearch, transitRepo]
  );

  const handleSearchFocus = useCallback(
    () => void runSearch(transitRepo, searchQuery),
    [runSearch, searchQuery, transitRepo]
  );

  const handleSearchClear = useCallback(() => {
    setSearchQuery('');
    void runSearch(transitRepo, '');
  }, [runSearch, setSearchQuery, transitRepo]);

  const handleCloseSearch = useCallback(() => {
    searchBarRef.current?.blur();
    Keyboard.dismiss();
    setSearchOpen(false);
  }, [searchBarRef, setSearchOpen]);

  const handleSelectSearchResult = useCallback(
    async (result: SearchResult) => {
      Keyboard.dismiss();
      triggerLightHaptic();
      if (result.kind === 'stop') {
        useNearbyDeparturesStore.getState().closePanel();
        clearRoutePreview();
        selectStop(result.stop);
        return;
      }
      useNearbyDeparturesStore.getState().closePanel();
      clearSelectedStop();
      stopTracking();
      const geometry = await transitRepo.getRouteDirectionGeometry(result.route.routeId, result.directionId, result.shapeId);
      setRoutePreview({ direction: result, shape: geometry.shape, stops: geometry.stops });
      const boundsPts = geometry.shape.length > 0 ? geometry.shape : geometry.stops.map((s) => ({ lat: s.stopLat, lon: s.stopLon }));
      const bounds = computeBoundsFromPoints(boundsPts);
      if (bounds) focusBounds(bounds);
      else focusCamera(result.primaryStop.stopLon, result.primaryStop.stopLat, 13.5);
    },
    [clearRoutePreview, clearSelectedStop, focusBounds, focusCamera, selectStop, setRoutePreview, stopTracking, transitRepo]
  );

  const handleSelectRoutePreviewStop = useCallback(
    (stop: Stop) => {
      Keyboard.dismiss();
      triggerLightHaptic();
      if (routePreview) selectStop(stop, routePreview.direction.route.routeId, routePreview.direction.directionId);
      else selectStop(stop);
    },
    [routePreview, selectStop]
  );

  const handleToggleLayer = useCallback(
    (key: keyof MapLayerVisibility) => {
      triggerLightHaptic();
      const willEnable = !layers[key];
      void toggleLayer(key, favoritesRepo);
      if (key === 'bikeStations' && willEnable) void refreshBikeStations(bikePeProvider);
      if (key === 'scooters' && willEnable) void refreshScooters(scooterProvider);
    },
    [bikePeProvider, favoritesRepo, layers, refreshBikeStations, refreshScooters, scooterProvider, toggleLayer]
  );

  const handleToggleFavStop = useCallback(
    (stopId: string) => {
      triggerLightHaptic();
      void toggleFavoriteStop(favoritesRepo, stopId).then(() => {
        if (widgetBridge) {
          void syncFavoritesWidgetSilently(
            transitRepo,
            favoritesRepo,
            widgetBridge,
            nowProvider ? nowProvider() : new Date()
          );
        }
      });
    },
    [favoritesRepo, nowProvider, toggleFavoriteStop, transitRepo, widgetBridge]
  );

  const handleToggleFavRoute = useCallback(
    (routeId: string) => {
      triggerLightHaptic();
      void toggleFavoriteRoute(favoritesRepo, routeId).then(() => {
        if (widgetBridge) {
          void syncFavoritesWidgetSilently(
            transitRepo,
            favoritesRepo,
            widgetBridge,
            nowProvider ? nowProvider() : new Date()
          );
        }
      });
    },
    [favoritesRepo, nowProvider, toggleFavoriteRoute, transitRepo, widgetBridge]
  );

  const handleViewportChange = useCallback(
    (bbox: BoundingBox, zoom: number) => void loadStopsForViewport(transitRepo, bbox, zoom),
    [loadStopsForViewport, transitRepo]
  );

  return {
    handleOpenRoutePlanner,
    handleSelectBikeStation,
    handlePlanRouteToBikeStation,
    handleSelectStop,
    handleSearchChange,
    handleSearchFocus,
    handleSearchClear,
    handleCloseSearch,
    handleSelectSearchResult,
    handleSelectRoutePreviewStop,
    handleToggleLayer,
    handleToggleFavStop,
    handleToggleFavRoute,
    handleViewportChange,
  };
}
