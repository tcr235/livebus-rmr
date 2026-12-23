import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Keyboard, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import * as Location from 'expo-location';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { FavoritesRepository } from '@/data/db/favoritesRepository';
import { RMR_DEFAULT_CENTER } from '@/data/db/schema';
import type { TransitRepository } from '@/data/db/transitRepository';
import { HybridGeocodingProvider } from '@/data/geocoding/hybridGeocodingProvider';
import type { GeocodingProvider } from '@/data/geocoding/types';
import {
  type BikePeProvider,
  CityBikesBikePeProvider,
} from '@/data/micromobility/bikePeProvider';
import {
  GbfsScooterProvider,
  type ScooterProvider,
} from '@/data/micromobility/scooterProvider';
import {
  type BikeRouteProvider,
  OsrmBikeRouteProvider,
} from '@/data/routing/bikeRouteProvider';
import { SqliteRoutingDataSource } from '@/data/routing/sqliteRoutingDataSource';
import {
  OsrmFootWalkingRouteProvider,
  type WalkingRouteProvider,
} from '@/data/routing/walkingRouteProvider';
import { CachedTrafficProvider } from '@/data/traffic/cachedTrafficProvider';
import {
  defaultLiveTrackingBridge,
  type LiveTrackingBridge,
} from '@/data/tracking/liveTrackingBridge';
import { computeBoundsFromPoints } from '@/domain/geo/routeGeoJson';
import type { BikeStation } from '@/domain/models/micromobility';
import type { Arrival, BoundingBox, Route, ScheduleEntry, SearchResult, Stop } from '@/domain/models/transit';
import type { BusLeg, PlannedItinerary, RouteEndpoint } from '@/domain/routing/types';
import { computeApproachProgress } from '@/domain/tracking/computeApproachProgress';
import { EstimatedTrackingProvider } from '@/domain/tracking/estimatedProvider';
import { GtfsRtTrackingProvider } from '@/domain/tracking/gtfsRtProvider';
import type { BusTrackingProvider } from '@/domain/tracking/types';
import { useFavoritesStore } from '@/store/favoritesStore';
import { useFocusTrackingStore } from '@/store/focusTrackingStore';
import { useMapStore } from '@/store/mapStore';
import { useMicromobilityStore } from '@/store/micromobilityStore';
import { useOnboardingStore } from '@/store/onboardingStore';
import { useRoutePlannerStore } from '@/store/routePlannerStore';
import { spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

import { AboutLegalModal } from './AboutLegalModal';
import { BikeStationSheet } from './BikeStationSheet';
import { FavoritesPanel } from './FavoritesPanel';
import { FocusHud } from './FocusHud';
import { LiveTrackingPipView } from './LiveTrackingPipView';
import { MapCanvas } from './MapCanvas';
import { MapLayersPanel } from './MapLayersPanel';
import { OnboardingModal } from './OnboardingModal';
import { QuickActions } from './QuickActions';
import { RouteDirectionBanner } from './RouteDirectionBanner';
import { RoutePlannerOverlay } from './RoutePlannerOverlay';
import { SearchBar, type SearchBarHandle } from './SearchBar';
import { StopBottomSheet } from './StopBottomSheet';

export interface MainMapScreenProps {
  transitRepo: TransitRepository;
  favoritesRepo: FavoritesRepository;
  trackingProvider?: BusTrackingProvider;
  geocodingProvider?: GeocodingProvider;
  walkingRouteProvider?: WalkingRouteProvider;
  bikeRouteProvider?: BikeRouteProvider;
  bikePeProvider?: BikePeProvider;
  scooterProvider?: ScooterProvider;
  liveTrackingBridge?: LiveTrackingBridge;
  nowProvider?: () => Date;
}

const DEFAULT_NOW_PROVIDER = () => new Date();

function triggerLightHaptic(): void {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
}

export function MainMapScreen({
  transitRepo,
  favoritesRepo,
  trackingProvider: injectedProvider,
  geocodingProvider: injectedGeocodingProvider,
  walkingRouteProvider: injectedWalkingRouteProvider,
  bikeRouteProvider: injectedBikeRouteProvider,
  bikePeProvider: injectedBikePeProvider,
  scooterProvider: injectedScooterProvider,
  liveTrackingBridge: injectedLiveTrackingBridge,
  nowProvider = DEFAULT_NOW_PROVIDER,
}: MainMapScreenProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();

  const trackingProvider = useMemo<BusTrackingProvider>(() => {
    if (injectedProvider) return injectedProvider;
    const traffic = new CachedTrafficProvider();
    const estimated = new EstimatedTrackingProvider(transitRepo, traffic);
    return new GtfsRtTrackingProvider({ fallbackProvider: estimated });
  }, [injectedProvider, transitRepo]);

  const routingDataSource = useMemo(
    () => new SqliteRoutingDataSource(transitRepo.executor, transitRepo),
    [transitRepo]
  );

  const geocodingProvider = useMemo<GeocodingProvider>(
    () => injectedGeocodingProvider ?? new HybridGeocodingProvider(transitRepo),
    [injectedGeocodingProvider, transitRepo]
  );

  const walkingRouteProvider = useMemo<WalkingRouteProvider>(
    () => injectedWalkingRouteProvider ?? new OsrmFootWalkingRouteProvider(),
    [injectedWalkingRouteProvider]
  );

  const bikeRouteProvider = useMemo<BikeRouteProvider>(
    () => injectedBikeRouteProvider ?? new OsrmBikeRouteProvider(),
    [injectedBikeRouteProvider]
  );

  const bikePeProvider = useMemo<BikePeProvider>(
    () => injectedBikePeProvider ?? new CityBikesBikePeProvider({ preferenceStore: favoritesRepo }),
    [favoritesRepo, injectedBikePeProvider]
  );

  const scooterProvider = useMemo<ScooterProvider>(
    () => injectedScooterProvider ?? new GbfsScooterProvider(),
    [injectedScooterProvider]
  );

  const liveTrackingBridge = useMemo<LiveTrackingBridge>(
    () => injectedLiveTrackingBridge ?? defaultLiveTrackingBridge,
    [injectedLiveTrackingBridge]
  );

  const searchBarRef = useRef<SearchBarHandle>(null);
  const requestedNotifPermRef = useRef(false);
  const activeNotifRef = useRef(false);

  const {
    stops,
    viewportZoom,
    loadedViewport,
    selectedStop,
    preselectedRouteId,
    preselectedDirectionId,
    routePreview,
    cameraTarget,
    searchQuery,
    searchResults,
    isSearchOpen,
    isFavoritesOpen,
    isDbReady,
    dbError,
    userLocation,
    loadStops,
    loadStopsForViewport,
    selectStop,
    clearSelectedStop,
    setRoutePreview,
    clearRoutePreview,
    setSearchQuery,
    setSearchOpen,
    runSearch,
    setUserLocation,
    focusCamera,
    focusBounds,
    setFavoritesOpen,
  } = useMapStore();

  const {
    favoriteStopIds,
    favoriteRouteIds,
    loadFavorites,
    toggleFavoriteStop,
    toggleFavoriteRoute,
  } = useFavoritesStore();

  const {
    activeSelection,
    trackedBuses,
    activeShape,
    initialEtaSeconds,
    initialDistanceMeters,
    keepWidgetOnExit,
    isInPipMode,
    startTracking,
    refreshTracking,
    toggleKeepWidgetOnExit,
    setIsInPipMode,
    stopTracking,
  } = useFocusTrackingStore();

  const {
    layers,
    isLayersPanelOpen,
    bikeStations,
    selectedBikeStation,
    scooters,
    isScooterConfigured,
    loadPreferences: loadLayerPreferences,
    toggleLayer,
    setLayersPanelOpen,
    setScooterConfigured,
    refreshBikeStations,
    refreshScooters,
    selectBikeStation,
  } = useMicromobilityStore();

  const {
    isVisible: isOnboardingVisible,
    currentStep: onboardingStep,
    loadOnboardingStatus,
    nextStep: nextOnboardingStep,
    previousStep: previousOnboardingStep,
    completeOnboarding,
  } = useOnboardingStore();

  const {
    isOpen: isPlannerOpen,
    pickingField,
    selectedItinerary,
    openPlanner,
    closePlanner,
    setDestination,
    cancelPickingOnMap,
    selectItinerary,
  } = useRoutePlannerStore();

  const [stopRoutes, setStopRoutes] = useState<Route[]>([]);
  const [arrivals, setArrivals] = useState<Arrival[]>([]);
  const [fullSchedule, setFullSchedule] = useState<ScheduleEntry[]>([]);
  const [favoriteStopsList, setFavoriteStopsList] = useState<Stop[]>([]);
  const [sheetLoading, setSheetLoading] = useState(false);
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [isAboutOpen, setAboutOpen] = useState(false);
  const [mapCenter, setMapCenter] = useState<{ lat: number; lon: number }>({
    lat: RMR_DEFAULT_CENTER.lat,
    lon: RMR_DEFAULT_CENTER.lon,
  });
  const [isMapDragging, setIsMapDragging] = useState(false);

  const stopSelectionKey = `${selectedStop?.stopId ?? ''}|${preselectedRouteId ?? ''}|${preselectedDirectionId ?? ''}`;
  const [sheetFilters, setSheetFilters] = useState<{
    key: string;
    routeId: string | null;
    directionId: number | null;
    showFullSchedule: boolean;
  }>({
    key: '',
    routeId: null,
    directionId: null,
    showFullSchedule: false,
  });

  const selectedRouteId =
    sheetFilters.key === stopSelectionKey ? sheetFilters.routeId : preselectedRouteId;
  const selectedDirectionId =
    sheetFilters.key === stopSelectionKey ? sheetFilters.directionId : preselectedDirectionId;
  const showFullSchedule =
    sheetFilters.key === stopSelectionKey ? sheetFilters.showFullSchedule : false;

  // Carrega paradas do SQLite, favoritos e camadas de micromobilidade na montagem
  useEffect(() => {
    let active = true;
    const bootstrap = async () => {
      try {
        setScooterConfigured(scooterProvider.isConfigured());
        await favoritesRepo.initUserSchema();
        await Promise.all([
          loadStops(transitRepo),
          loadFavorites(favoritesRepo),
          loadLayerPreferences(favoritesRepo),
          loadOnboardingStatus(favoritesRepo),
        ]);
        if (!active) return;
        const currentLayers = useMicromobilityStore.getState().layers;
        if (currentLayers.bikeStations) {
          void refreshBikeStations(bikePeProvider);
        }
        if (currentLayers.scooters && scooterProvider.isConfigured()) {
          void refreshScooters(scooterProvider);
        }
      } catch (err) {
        if (!active) return;
        const msg = err instanceof Error ? err.message : 'Erro ao abrir banco de trânsito';
        useMapStore.getState().setDbReady(false, msg);
      }
    };
    void bootstrap();
    return () => {
      active = false;
    };
  }, [
    bikePeProvider,
    favoritesRepo,
    loadFavorites,
    loadLayerPreferences,
    loadOnboardingStatus,
    loadStops,
    refreshBikeStations,
    refreshScooters,
    scooterProvider,
    setScooterConfigured,
    transitRepo,
  ]);

  // Solicita localização apenas em uso (nunca em segundo plano)
  useEffect(() => {
    let mounted = true;
    const locate = async () => {
      try {
        const perm = await Location.requestForegroundPermissionsAsync();
        if (perm.status !== 'granted' || !mounted) return;
        const pos = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
        if (!mounted) return;
        setUserLocation({ lat: pos.coords.latitude, lon: pos.coords.longitude });
      } catch {
        // Mapa continua funcionando normalmente no centro da RMR
      }
    };
    void locate();
    return () => {
      mounted = false;
    };
  }, [setUserLocation]);

  // Carrega linhas e chegadas da parada selecionada (respeitando filtro opcional de sentido)
  useEffect(() => {
    if (!selectedStop) {
      return;
    }

    let cancelled = false;
    const loadStopData = async () => {
      setSheetLoading(true);
      const now = nowProvider();
      const [routes, nextArrivals] = await Promise.all([
        transitRepo.getRoutesForStop(selectedStop.stopId),
        transitRepo.getUpcomingArrivalsForStop(selectedStop.stopId, now, {
          directionId: typeof selectedDirectionId === 'number' ? selectedDirectionId : undefined,
          windowMinutes: 90,
          limit: 30,
        }),
      ]);
      if (cancelled) return;
      setStopRoutes(routes);
      setArrivals(nextArrivals);
      setSheetLoading(false);
    };

    void loadStopData();
    return () => {
      cancelled = true;
    };
  }, [nowProvider, selectedDirectionId, selectedStop, transitRepo]);

  // Carrega grade completa do dia quando o toggle está ativo
  useEffect(() => {
    if (!selectedStop || !showFullSchedule) {
      return;
    }
    const targetRoute = stopRoutes.find((r) => r.routeId === selectedRouteId) ?? stopRoutes[0];
    if (!targetRoute) {
      return;
    }

    let cancelled = false;
    const loadGrid = async () => {
      const entries = await transitRepo.getFullDayScheduleForStopLine(
        selectedStop.stopId,
        targetRoute.routeId,
        nowProvider(),
        typeof selectedDirectionId === 'number' ? selectedDirectionId : undefined
      );
      if (!cancelled) {
        setFullSchedule(entries);
      }
    };
    void loadGrid();
    return () => {
      cancelled = true;
    };
  }, [
    nowProvider,
    selectedDirectionId,
    selectedRouteId,
    selectedStop,
    showFullSchedule,
    stopRoutes,
    transitRepo,
  ]);

  // Loop leve de atualização (2s) exclusivamente no Modo Foco
  useEffect(() => {
    if (!activeSelection) {
      return;
    }
    const interval = setInterval(() => {
      void refreshTracking(trackingProvider, nowProvider());
    }, 2000);
    return () => clearInterval(interval);
  }, [activeSelection, nowProvider, refreshTracking, trackingProvider]);

  // Assina eventos nativos de PiP e ação "Encerrar" na notificação do Live Tracking
  useEffect(() => {
    const unsubPip = liveTrackingBridge.subscribePipModeChange((inPip) => {
      setIsInPipMode(inPip);
    });
    const unsubStop = liveTrackingBridge.subscribeStopAction(() => {
      stopTracking();
    });
    return () => {
      unsubPip();
      unsubStop();
    };
  }, [liveTrackingBridge, setIsInPipMode, stopTracking]);

  // Atualiza Foreground Service (notificação ao vivo) e entrada automática em PiP
  useEffect(() => {
    if (!activeSelection) {
      if (activeNotifRef.current) {
        activeNotifRef.current = false;
        void liveTrackingBridge.setPipAutoEnter(false);
        void liveTrackingBridge.stop();
      }
      return;
    }

    const primaryBus = trackedBuses[0] ?? null;
    const progress = computeApproachProgress({
      routeShortName: activeSelection.routeShortName,
      stopName: activeSelection.stop.stopName,
      etaSeconds: primaryBus?.etaSeconds ?? 0,
      distanceMeters: primaryBus?.distanceToTargetMeters ?? 0,
      initialEtaSeconds,
      initialDistanceMeters,
      source: primaryBus?.source ?? 'estimated_schedule',
      trafficLabel: primaryBus?.trafficLabel,
    });

    const payload = {
      routeShortName: activeSelection.routeShortName,
      stopName: activeSelection.stop.stopName,
      etaLabel: primaryBus ? progress.etaLabel : 'Aguardando',
      distanceLabel: primaryBus ? progress.distanceLabel : '--',
      statusText: progress.statusText,
      sourceLabel: primaryBus?.sourceLabel ?? 'Estimado · Tabela',
      progressPercent: progress.progressPercent,
    };

    void liveTrackingBridge.setPipAutoEnter(keepWidgetOnExit);

    if (!activeNotifRef.current) {
      activeNotifRef.current = true;
      if (keepWidgetOnExit) {
        const startWidget = async () => {
          if (!requestedNotifPermRef.current) {
            requestedNotifPermRef.current = true;
            await liveTrackingBridge.requestNotificationPermission();
          }
          await liveTrackingBridge.start(payload);
        };
        void startWidget();
      }
    } else if (keepWidgetOnExit) {
      void liveTrackingBridge.update(payload);
    } else {
      activeNotifRef.current = false;
      void liveTrackingBridge.stop();
    }
  }, [
    activeSelection,
    initialDistanceMeters,
    initialEtaSeconds,
    keepWidgetOnExit,
    liveTrackingBridge,
    trackedBuses,
  ]);

  const defaultPlannerOrigin = useMemo<RouteEndpoint>(
    () =>
      userLocation
        ? {
            label: 'Sua localização',
            lat: userLocation.lat,
            lon: userLocation.lon,
            isCurrentLocation: true,
          }
        : {
            label: 'Centro do mapa',
            lat: RMR_DEFAULT_CENTER.lat,
            lon: RMR_DEFAULT_CENTER.lon,
            isCurrentLocation: true,
          },
    [userLocation]
  );

  const handleOpenRoutePlanner = useCallback(() => {
    Keyboard.dismiss();
    triggerLightHaptic();
    clearRoutePreview();
    clearSelectedStop();
    selectBikeStation(null);
    setLayersPanelOpen(false);
    stopTracking();
    setSearchOpen(false);
    setFavoritesOpen(false);
    openPlanner(defaultPlannerOrigin);
    if (bikeStations.length === 0) {
      void refreshBikeStations(bikePeProvider);
    }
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
      if (pickingField !== null) {
        return;
      }
      Keyboard.dismiss();
      triggerLightHaptic();
      clearSelectedStop();
      setLayersPanelOpen(false);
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
      setDestination({
        label: station.name,
        subtitle: station.address,
        lat: station.lat,
        lon: station.lon,
      });
      if (bikeStations.length === 0) {
        void refreshBikeStations(bikePeProvider);
      }
    },
    [
      bikePeProvider,
      bikeStations.length,
      defaultPlannerOrigin,
      openPlanner,
      refreshBikeStations,
      selectBikeStation,
      setDestination,
      setLayersPanelOpen,
    ]
  );

  const handleSelectStop = useCallback(
    (stop: Stop) => {
      if (pickingField !== null) {
        return;
      }
      Keyboard.dismiss();
      triggerLightHaptic();
      selectBikeStation(null);
      setLayersPanelOpen(false);
      if (isPlannerOpen) {
        closePlanner();
      }
      selectStop(stop);
    },
    [closePlanner, isPlannerOpen, pickingField, selectBikeStation, selectStop, setLayersPanelOpen]
  );

  const handleSearchChange = useCallback(
    (text: string) => {
      void runSearch(transitRepo, text);
    },
    [runSearch, transitRepo]
  );

  const handleSearchFocus = useCallback(() => {
    void runSearch(transitRepo, searchQuery);
  }, [runSearch, searchQuery, transitRepo]);

  const handleSearchClear = useCallback(() => {
    setSearchQuery('');
    void runSearch(transitRepo, '');
  }, [runSearch, setSearchQuery, transitRepo]);

  const handleCloseSearch = useCallback(() => {
    searchBarRef.current?.blur();
    Keyboard.dismiss();
    setSearchOpen(false);
  }, [setSearchOpen]);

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
      if (isAboutOpen) {
        setAboutOpen(false);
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
    closePlanner,
    completeOnboarding,
    favoritesRepo,
    handleCloseSearch,
    isAboutOpen,
    isDbReady,
    isFavoritesOpen,
    isLayersPanelOpen,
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

  const handleSelectSearchResult = useCallback(
    async (result: SearchResult) => {
      Keyboard.dismiss();
      triggerLightHaptic();
      if (result.kind === 'stop') {
        clearRoutePreview();
        selectStop(result.stop);
        return;
      }

      clearSelectedStop();
      stopTracking();
      const geometry = await transitRepo.getRouteDirectionGeometry(
        result.route.routeId,
        result.directionId,
        result.shapeId
      );
      setRoutePreview({
        direction: result,
        shape: geometry.shape,
        stops: geometry.stops,
      });

      const boundsPts =
        geometry.shape.length > 0
          ? geometry.shape
          : geometry.stops.map((s) => ({ lat: s.stopLat, lon: s.stopLon }));
      const bounds = computeBoundsFromPoints(boundsPts);
      if (bounds) {
        focusBounds(bounds);
      } else {
        focusCamera(result.primaryStop.stopLon, result.primaryStop.stopLat, 13.5);
      }
    },
    [
      clearRoutePreview,
      clearSelectedStop,
      focusBounds,
      focusCamera,
      selectStop,
      setRoutePreview,
      stopTracking,
      transitRepo,
    ]
  );

  const handleSelectRoutePreviewStop = useCallback(
    (stop: Stop) => {
      Keyboard.dismiss();
      triggerLightHaptic();
      if (routePreview) {
        selectStop(stop, routePreview.direction.route.routeId, routePreview.direction.directionId);
      } else {
        selectStop(stop);
      }
    },
    [routePreview, selectStop]
  );

  const handleCenterGps = useCallback(async () => {
    triggerLightHaptic();
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') return;
      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      setUserLocation({ lat: pos.coords.latitude, lon: pos.coords.longitude });
      focusCamera(pos.coords.longitude, pos.coords.latitude, 15);
    } catch {
      // Sem GPS disponível no ambiente
    }
  }, [focusCamera, setUserLocation]);

  const handleRequestCurrentLocationEndpoint = useCallback(async (): Promise<RouteEndpoint> => {
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status === 'granted') {
        const pos = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
        const coords = { lat: pos.coords.latitude, lon: pos.coords.longitude };
        setUserLocation(coords);
        return {
          label: 'Sua localização',
          lat: coords.lat,
          lon: coords.lon,
          isCurrentLocation: true,
        };
      }
    } catch {
      // Usa localização já conhecida ou centro padrão
    }
    return defaultPlannerOrigin;
  }, [defaultPlannerOrigin, setUserLocation]);

  const handleTrackBus = useCallback(
    async (arrival: Arrival) => {
      if (!selectedStop) return;
      triggerLightHaptic();
      await startTracking(
        {
          stop: selectedStop,
          routeId: arrival.routeId,
          routeShortName: arrival.routeShortName,
          routeLongName: arrival.routeLongName,
          tripHeadsign: arrival.tripHeadsign,
          shapeId: arrival.shapeId,
          directionId: arrival.directionId,
          preferredTripId: arrival.tripId,
        },
        trackingProvider,
        transitRepo,
        nowProvider()
      );
    },
    [nowProvider, selectedStop, startTracking, trackingProvider, transitRepo]
  );

  const handleExitFocus = useCallback(() => {
    triggerLightHaptic();
    stopTracking();
  }, [stopTracking]);

  const handleTrackItineraryBus = useCallback(
    async (itinerary: PlannedItinerary) => {
      const busLeg = itinerary.legs.find((l): l is BusLeg => l.kind === 'bus');
      if (!busLeg) return;
      triggerLightHaptic();
      closePlanner();
      selectStop(busLeg.boardStop, busLeg.routeId, busLeg.directionId);
      await startTracking(
        {
          stop: busLeg.boardStop,
          routeId: busLeg.routeId,
          routeShortName: busLeg.routeShortName,
          routeLongName: busLeg.routeLongName,
          tripHeadsign: busLeg.tripHeadsign,
          shapeId: busLeg.shapeId,
          directionId: busLeg.directionId,
          preferredTripId: busLeg.tripId,
        },
        trackingProvider,
        transitRepo,
        nowProvider()
      );
    },
    [closePlanner, nowProvider, selectStop, startTracking, trackingProvider, transitRepo]
  );

  const handleToggleLayer = useCallback(
    (key: keyof typeof layers) => {
      triggerLightHaptic();
      const willEnable = !layers[key];
      void toggleLayer(key, favoritesRepo);
      if (key === 'bikeStations' && willEnable) {
        void refreshBikeStations(bikePeProvider);
      }
      if (key === 'scooters' && willEnable) {
        void refreshScooters(scooterProvider);
      }
    },
    [bikePeProvider, favoritesRepo, layers, refreshBikeStations, refreshScooters, scooterProvider, toggleLayer]
  );

  const handleToggleFavStop = useCallback(
    (stopId: string) => {
      triggerLightHaptic();
      void toggleFavoriteStop(favoritesRepo, stopId);
    },
    [favoritesRepo, toggleFavoriteStop]
  );

  const handleToggleFavRoute = useCallback(
    (routeId: string) => {
      triggerLightHaptic();
      void toggleFavoriteRoute(favoritesRepo, routeId);
    },
    [favoritesRepo, toggleFavoriteRoute]
  );

  const handleViewportChange = useCallback(
    (bbox: BoundingBox, zoom: number) => {
      void loadStopsForViewport(transitRepo, bbox, zoom);
    },
    [loadStopsForViewport, transitRepo]
  );

  useEffect(() => {
    let active = true;
    const loadFavStops = async () => {
      if (favoriteStopIds.length === 0) {
        setFavoriteStopsList([]);
        return;
      }
      const rows = await transitRepo.getStopsByIds(favoriteStopIds);
      if (active) {
        setFavoriteStopsList(rows);
      }
    };
    void loadFavStops();
    return () => {
      active = false;
    };
  }, [favoriteStopIds, transitRepo]);

  const quickActionsBottomOffset = activeSelection
    ? Math.max(insets.bottom, spacing.md) + 168
    : selectedStop
      ? Math.max(insets.bottom, spacing.md) + 188
      : Math.max(insets.bottom, spacing.md) + 24;

  const styles = useMemo(
    () =>
      StyleSheet.create({
        root: {
          flex: 1,
          backgroundColor: theme.surface.background,
        },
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
        loadingText: {
          fontSize: typography.sizes.body,
          color: theme.surface.textSecondary,
          fontWeight: '600',
        },
      }),
    [theme]
  );

  if (dbError) {
    return (
      <View style={styles.loadingOverlay}>
        <Text style={styles.loadingText}>{dbError}</Text>
      </View>
    );
  }

  if (isInPipMode && activeSelection) {
    return (
      <LiveTrackingPipView
        selection={activeSelection}
        trackedBuses={trackedBuses}
        initialEtaSeconds={initialEtaSeconds}
        initialDistanceMeters={initialDistanceMeters}
      />
    );
  }

  return (
    <View style={styles.root} testID="main-map-screen">
      <MapCanvas
        stops={stops}
        viewportZoom={viewportZoom}
        viewportBbox={loadedViewport?.loadedBbox ?? null}
        cameraTarget={cameraTarget}
        activeSelection={activeSelection}
        activeShape={activeShape}
        trackedBuses={trackedBuses}
        routePreview={routePreview}
        selectedItinerary={selectedItinerary}
        bikeStations={bikeStations}
        scooters={scooters}
        showBaseStops={layers.stops}
        showBikeStations={layers.bikeStations}
        showCyclingNetwork={layers.cyclingNetwork}
        showScooters={layers.scooters}
        showZoomHint={!selectedStop && !isPlannerOpen}
        bottomHintOffset={Math.max(insets.bottom, spacing.md) + 24}
        onSelectStop={handleSelectStop}
        onSelectBikeStation={handleSelectBikeStation}
        onSelectRoutePreviewStop={handleSelectRoutePreviewStop}
        onViewportChange={handleViewportChange}
        onMapDragStart={() => setIsMapDragging(true)}
        onRegionCenterChange={(center) => {
          setIsMapDragging(false);
          setMapCenter(center);
        }}
      />

      {!isPlannerOpen ? (
        <SearchBar
          ref={searchBarRef}
          topInset={insets.top}
          query={searchQuery}
          results={searchResults}
          isOpen={isSearchOpen}
          onChangeQuery={handleSearchChange}
          onFocusInput={handleSearchFocus}
          onClear={handleSearchClear}
          onCloseSearch={handleCloseSearch}
          onSelectResult={(res) => void handleSelectSearchResult(res)}
          onOpenRoutePlanner={handleOpenRoutePlanner}
        />
      ) : null}

      <RoutePlannerOverlay
        topInset={insets.top}
        bottomInset={insets.bottom}
        dataSource={routingDataSource}
        geocodingProvider={geocodingProvider}
        walkingRouteProvider={walkingRouteProvider}
        bikeRouteProvider={bikeRouteProvider}
        bikeStations={bikeStations}
        defaultOrigin={defaultPlannerOrigin}
        mapCenter={mapCenter}
        isMapDragging={isMapDragging}
        nowProvider={nowProvider}
        onFocusBounds={focusBounds}
        onFocusCamera={focusCamera}
        onRequestCurrentLocation={handleRequestCurrentLocationEndpoint}
        onTrackItineraryBus={(itinerary) => void handleTrackItineraryBus(itinerary)}
      />

      {!activeSelection && !isPlannerOpen ? (
        <RouteDirectionBanner
          preview={routePreview}
          topInset={insets.top}
          onClose={() => {
            triggerLightHaptic();
            clearRoutePreview();
          }}
        />
      ) : null}

      <FavoritesPanel
        visible={isFavoritesOpen && !isPlannerOpen}
        favoriteStops={favoriteStopsList}
        favoriteRouteIds={favoriteRouteIds}
        topInset={insets.top}
        onSelectStop={handleSelectStop}
        onClose={() => setFavoritesOpen(false)}
      />

      {!selectedStop && !selectedBikeStation && !activeSelection && !isPlannerOpen ? (
        <QuickActions
          bottomOffset={quickActionsBottomOffset}
          hasFavorites={favoriteStopIds.length > 0 || favoriteRouteIds.length > 0}
          hasExtraLayersActive={
            layers.bikeStations || layers.cyclingNetwork || layers.scooters
          }
          onCenterGps={() => void handleCenterGps()}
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

      <AboutLegalModal
        visible={isAboutOpen}
        onClose={() => setAboutOpen(false)}
      />

      <OnboardingModal
        visible={isDbReady && isOnboardingVisible}
        currentStep={onboardingStep}
        onNext={nextOnboardingStep}
        onBack={previousOnboardingStep}
        onSkip={() => void completeOnboarding(favoritesRepo)}
        onFinish={() => void completeOnboarding(favoritesRepo)}
      />

      <MapLayersPanel
        visible={isLayersPanelOpen && !isPlannerOpen}
        bottomOffset={Math.max(insets.bottom, spacing.md) + 20}
        layers={layers}
        isScooterConfigured={isScooterConfigured}
        onToggleLayer={handleToggleLayer}
        onClose={() => setLayersPanelOpen(false)}
      />

      <BikeStationSheet
        station={selectedBikeStation}
        userLocation={userLocation}
        bottomInset={insets.bottom}
        onPlanRouteToStation={handlePlanRouteToBikeStation}
        onClose={() => selectBikeStation(null)}
      />

      <StopBottomSheet
        stop={selectedStop}
        routes={selectedStop ? stopRoutes : []}
        arrivals={selectedStop ? arrivals : []}
        fullSchedule={selectedStop && stopRoutes.length > 0 ? fullSchedule : []}
        isLoading={sheetLoading}
        isFocusModeActive={activeSelection !== null}
        isFavoriteStop={selectedStop ? favoriteStopIds.includes(selectedStop.stopId) : false}
        favoriteRouteIds={favoriteRouteIds}
        selectedRouteId={selectedRouteId}
        onlyFavorites={onlyFavorites}
        showFullSchedule={showFullSchedule}
        onSelectRoute={(routeId) => {
          triggerLightHaptic();
          setSheetFilters({
            key: stopSelectionKey,
            routeId,
            directionId:
              routeId === null || routeId !== preselectedRouteId ? null : selectedDirectionId,
            showFullSchedule,
          });
          setOnlyFavorites(false);
        }}
        onToggleOnlyFavorites={() => {
          triggerLightHaptic();
          setOnlyFavorites((prev) => !prev);
        }}
        onToggleFullSchedule={() => {
          triggerLightHaptic();
          setSheetFilters({
            key: stopSelectionKey,
            routeId: selectedRouteId,
            directionId: selectedDirectionId,
            showFullSchedule: !showFullSchedule,
          });
        }}
        onToggleFavoriteStop={handleToggleFavStop}
        onToggleFavoriteRoute={handleToggleFavRoute}
        onTrackBus={(arrival) => void handleTrackBus(arrival)}
        onClose={() => {
          stopTracking();
          clearSelectedStop();
        }}
      />

      <FocusHud
        selection={activeSelection}
        trackedBuses={trackedBuses}
        initialEtaSeconds={initialEtaSeconds}
        initialDistanceMeters={initialDistanceMeters}
        keepWidgetOnExit={keepWidgetOnExit}
        bottomInset={insets.bottom}
        onToggleKeepWidgetOnExit={() => {
          triggerLightHaptic();
          toggleKeepWidgetOnExit();
        }}
        onExit={handleExitFocus}
      />

      {!isDbReady ? (
        <View style={styles.loadingOverlay} testID="db-loading-overlay">
          <ActivityIndicator size="large" color={theme.accent.primary} />
          <Text style={styles.loadingText}>Carregando paradas de Recife e Olinda...</Text>
        </View>
      ) : null}
    </View>
  );
}
