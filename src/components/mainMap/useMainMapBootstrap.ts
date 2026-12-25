import { useCallback, useEffect, useMemo, useState } from 'react';
import * as Location from 'expo-location';

import type { FavoritesRepository } from '@/data/db/favoritesRepository';
import { RMR_DEFAULT_CENTER } from '@/data/db/schema';
import type { TransitRepository } from '@/data/db/transitRepository';
import type { BikePeProvider } from '@/data/micromobility/bikePeProvider';
import type { ScooterProvider } from '@/data/micromobility/scooterProvider';
import {
  type FavoritesWidgetBridge,
  syncFavoritesWidgetSilently,
} from '@/data/widget/widgetBridge';
import type { Stop } from '@/domain/models/transit';
import type { RouteEndpoint } from '@/domain/routing/types';
import { useFavoritesStore } from '@/store/favoritesStore';
import { useMapStore } from '@/store/mapStore';
import { useMicromobilityStore } from '@/store/micromobilityStore';
import { useAccessibilityStore } from '@/store/accessibilityStore';
import { useOnboardingStore } from '@/store/onboardingStore';

import { triggerLightHaptic } from './haptics';

interface UseMainMapBootstrapParams {
  transitRepo: TransitRepository;
  favoritesRepo: FavoritesRepository;
  bikePeProvider: BikePeProvider;
  scooterProvider: ScooterProvider;
  widgetBridge?: FavoritesWidgetBridge;
  favoriteStopIds: string[];
  userLocation: { lat: number; lon: number } | null;
  nowProvider?: () => Date;
}

export function useMainMapBootstrap({
  transitRepo,
  favoritesRepo,
  bikePeProvider,
  scooterProvider,
  widgetBridge,
  favoriteStopIds,
  userLocation,
  nowProvider,
}: UseMainMapBootstrapParams) {
  const [favoriteStopsList, setFavoriteStopsList] = useState<Stop[]>([]);

  const loadStops = useMapStore((s) => s.loadStops);
  const setUserLocation = useMapStore((s) => s.setUserLocation);
  const focusCamera = useMapStore((s) => s.focusCamera);
  const loadFavorites = useFavoritesStore((s) => s.loadFavorites);
  const loadLayerPreferences = useMicromobilityStore((s) => s.loadPreferences);
  const setScooterConfigured = useMicromobilityStore((s) => s.setScooterConfigured);
  const refreshBikeStations = useMicromobilityStore((s) => s.refreshBikeStations);
  const refreshScooters = useMicromobilityStore((s) => s.refreshScooters);
  const loadOnboardingStatus = useOnboardingStore((s) => s.loadOnboardingStatus);
  const loadAccessibilityPreferences = useAccessibilityStore((s) => s.loadAccessibilityPreferences);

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
          loadAccessibilityPreferences(favoritesRepo),
        ]);
        if (!active) return;
        if (widgetBridge) {
          void syncFavoritesWidgetSilently(
            transitRepo,
            favoritesRepo,
            widgetBridge,
            nowProvider ? nowProvider() : new Date()
          );
        }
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
    loadAccessibilityPreferences,
    loadLayerPreferences,
    loadOnboardingStatus,
    loadStops,
    nowProvider,
    refreshBikeStations,
    refreshScooters,
    scooterProvider,
    setScooterConfigured,
    transitRepo,
    widgetBridge,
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

  return {
    favoriteStopsList,
    defaultPlannerOrigin,
    handleCenterGps,
    handleRequestCurrentLocationEndpoint,
  };
}
