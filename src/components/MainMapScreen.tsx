import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Keyboard, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import * as Location from 'expo-location';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { FavoritesRepository } from '@/data/db/favoritesRepository';
import type { TransitRepository } from '@/data/db/transitRepository';
import { CachedTrafficProvider } from '@/data/traffic/cachedTrafficProvider';
import type { Arrival, Route, ScheduleEntry, SearchResult, Stop } from '@/domain/models/transit';
import { EstimatedTrackingProvider } from '@/domain/tracking/estimatedProvider';
import { GtfsRtTrackingProvider } from '@/domain/tracking/gtfsRtProvider';
import type { BusTrackingProvider } from '@/domain/tracking/types';
import { useFavoritesStore } from '@/store/favoritesStore';
import { useFocusTrackingStore } from '@/store/focusTrackingStore';
import { useMapStore } from '@/store/mapStore';
import { spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

import { FavoritesPanel } from './FavoritesPanel';
import { FocusHud } from './FocusHud';
import { MapCanvas } from './MapCanvas';
import { QuickActions } from './QuickActions';
import { SearchBar } from './SearchBar';
import { StopBottomSheet } from './StopBottomSheet';

export interface MainMapScreenProps {
  transitRepo: TransitRepository;
  favoritesRepo: FavoritesRepository;
  trackingProvider?: BusTrackingProvider;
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

  const {
    stops,
    selectedStop,
    preselectedRouteId,
    cameraTarget,
    searchQuery,
    searchResults,
    isSearchOpen,
    isFavoritesOpen,
    isDbReady,
    dbError,
    loadStops,
    selectStop,
    clearSelectedStop,
    setSearchQuery,
    setSearchOpen,
    runSearch,
    setUserLocation,
    focusCamera,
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
    startTracking,
    refreshTracking,
    stopTracking,
  } = useFocusTrackingStore();

  const [stopRoutes, setStopRoutes] = useState<Route[]>([]);
  const [arrivals, setArrivals] = useState<Arrival[]>([]);
  const [fullSchedule, setFullSchedule] = useState<ScheduleEntry[]>([]);
  const [sheetLoading, setSheetLoading] = useState(false);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [showFullSchedule, setShowFullSchedule] = useState(false);

  // Carrega paradas do SQLite e favoritos locais na montagem
  useEffect(() => {
    let active = true;
    const bootstrap = async () => {
      try {
        await Promise.all([loadStops(transitRepo), loadFavorites(favoritesRepo)]);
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
  }, [favoritesRepo, loadFavorites, loadStops, transitRepo]);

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

  // Carrega linhas e chegadas sempre que uma parada é selecionada
  useEffect(() => {
    if (!selectedStop) {
      return;
    }

    let cancelled = false;
    const loadStopData = async () => {
      setSheetLoading(true);
      setSelectedRouteId(preselectedRouteId);
      setShowFullSchedule(false);
      const now = nowProvider();
      const [routes, nextArrivals] = await Promise.all([
        transitRepo.getRoutesForStop(selectedStop.stopId),
        transitRepo.getUpcomingArrivalsForStop(selectedStop.stopId, now, {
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
  }, [nowProvider, preselectedRouteId, selectedStop, transitRepo]);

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
        nowProvider()
      );
      if (!cancelled) {
        setFullSchedule(entries);
      }
    };
    void loadGrid();
    return () => {
      cancelled = true;
    };
  }, [nowProvider, selectedRouteId, selectedStop, showFullSchedule, stopRoutes, transitRepo]);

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

  const handleSelectStop = useCallback(
    (stop: Stop) => {
      Keyboard.dismiss();
      triggerLightHaptic();
      selectStop(stop);
    },
    [selectStop]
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
    setSearchOpen(false);
  }, [setSearchOpen, setSearchQuery]);

  const handleSelectSearchResult = useCallback(
    (result: SearchResult) => {
      Keyboard.dismiss();
      triggerLightHaptic();
      if (result.kind === 'stop') {
        selectStop(result.stop);
      } else {
        selectStop(result.primaryStop, result.route.routeId);
      }
    },
    [selectStop]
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

  const favoriteStops = useMemo(
    () => stops.filter((s) => favoriteStopIds.includes(s.stopId)),
    [favoriteStopIds, stops]
  );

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

  return (
    <View style={styles.root} testID="main-map-screen">
      <MapCanvas
        stops={stops}
        cameraTarget={cameraTarget}
        activeSelection={activeSelection}
        activeShape={activeShape}
        trackedBuses={trackedBuses}
        onSelectStop={handleSelectStop}
      />

      <SearchBar
        topInset={insets.top}
        query={searchQuery}
        results={searchResults}
        isOpen={isSearchOpen}
        onChangeQuery={handleSearchChange}
        onFocusInput={handleSearchFocus}
        onClear={handleSearchClear}
        onSelectResult={handleSelectSearchResult}
      />

      <FavoritesPanel
        visible={isFavoritesOpen}
        favoriteStops={favoriteStops}
        favoriteRouteIds={favoriteRouteIds}
        topInset={insets.top}
        onSelectStop={handleSelectStop}
        onClose={() => setFavoritesOpen(false)}
      />

      {!selectedStop && !activeSelection ? (
        <QuickActions
          bottomOffset={quickActionsBottomOffset}
          hasFavorites={favoriteStopIds.length > 0 || favoriteRouteIds.length > 0}
          onCenterGps={() => void handleCenterGps()}
          onOpenFavorites={() => {
            triggerLightHaptic();
            setFavoritesOpen(!isFavoritesOpen);
          }}
        />
      ) : null}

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
          setSelectedRouteId(routeId);
          setOnlyFavorites(false);
        }}
        onToggleOnlyFavorites={() => {
          triggerLightHaptic();
          setOnlyFavorites((prev) => !prev);
        }}
        onToggleFullSchedule={() => {
          triggerLightHaptic();
          setShowFullSchedule((prev) => !prev);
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
        bottomInset={insets.bottom}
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
