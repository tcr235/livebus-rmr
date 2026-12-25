import { useCallback, useEffect, useMemo, useRef } from 'react';

import type { TransitRepository } from '@/data/db/transitRepository';
import type { NearbyAnchor } from '@/domain/nearby/nearbyDepartures';
import { useNearbyDeparturesStore } from '@/store/nearbyDeparturesStore';

import { triggerLightHaptic } from './haptics';

interface UseNearbyDeparturesStateParams {
  transitRepo: TransitRepository;
  userLocation: { lat: number; lon: number } | null;
  mapCenter: { lat: number; lon: number };
  favoriteRouteIds: readonly string[];
  nowProvider: () => Date;
}

const REFRESH_INTERVAL_MS = 30_000;

export function useNearbyDeparturesState({
  transitRepo,
  userLocation,
  mapCenter,
  favoriteRouteIds,
  nowProvider,
}: UseNearbyDeparturesStateParams) {
  const {
    isOpen,
    radiusMeters,
    anchorPreference,
    anchor,
    isLoading,
    error,
    nearbyStopCount,
    groups,
    openPanel,
    closePanel,
    setRadiusMeters,
    setAnchorPreference,
    refresh,
    regroup,
  } = useNearbyDeparturesStore();

  const favoriteRouteIdsRef = useRef(favoriteRouteIds);
  useEffect(() => {
    favoriteRouteIdsRef.current = favoriteRouteIds;
  }, [favoriteRouteIds]);

  const effectiveAnchor = useMemo<NearbyAnchor>(
    () =>
      anchorPreference === 'auto' && userLocation
        ? { lat: userLocation.lat, lon: userLocation.lon, source: 'gps' }
        : { lat: mapCenter.lat, lon: mapCenter.lon, source: 'map_center' },
    [anchorPreference, mapCenter.lat, mapCenter.lon, userLocation]
  );

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const runRefresh = () => {
      void refresh({
        transitRepo,
        anchor: effectiveAnchor,
        favoriteRouteIds: favoriteRouteIdsRef.current,
        now: nowProvider(),
        radiusMeters,
      });
    };

    runRefresh();
    const interval = setInterval(runRefresh, REFRESH_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [
    effectiveAnchor,
    isOpen,
    nowProvider,
    radiusMeters,
    refresh,
    transitRepo,
  ]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    regroup(favoriteRouteIds);
  }, [favoriteRouteIds, isOpen, regroup]);

  const handleOpenNearby = useCallback(() => {
    triggerLightHaptic();
    openPanel();
  }, [openPanel]);

  const handleCloseNearby = useCallback(() => {
    closePanel();
  }, [closePanel]);

  const handleChangeRadius = useCallback(
    (nextRadius: number) => {
      triggerLightHaptic();
      setRadiusMeters(nextRadius);
    },
    [setRadiusMeters]
  );

  const handleToggleAnchor = useCallback(() => {
    if (!userLocation) {
      return;
    }
    triggerLightHaptic();
    setAnchorPreference(anchorPreference === 'auto' ? 'map_center' : 'auto');
  }, [anchorPreference, setAnchorPreference, userLocation]);

  const handleRefreshNearby = useCallback(() => {
    triggerLightHaptic();
    void refresh({
      transitRepo,
      anchor: effectiveAnchor,
      favoriteRouteIds: favoriteRouteIdsRef.current,
      now: nowProvider(),
      radiusMeters,
    });
  }, [effectiveAnchor, nowProvider, radiusMeters, refresh, transitRepo]);

  return {
    isOpen,
    radiusMeters,
    anchor: anchor ?? effectiveAnchor,
    isLoading,
    error,
    nearbyStopCount,
    groups,
    hasUserLocation: userLocation !== null,
    handleOpenNearby,
    handleCloseNearby,
    handleChangeRadius,
    handleToggleAnchor,
    handleRefreshNearby,
  };
}
