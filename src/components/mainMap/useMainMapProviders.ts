import { useMemo } from 'react';

import type { FavoritesRepository } from '@/data/db/favoritesRepository';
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
import {
  defaultLocationWatchProvider,
  type LocationWatchProvider,
} from '@/data/tracking/locationWatchProvider';
import {
  defaultFavoritesWidgetBridge,
  type FavoritesWidgetBridge,
} from '@/data/widget/widgetBridge';
import { EstimatedTrackingProvider } from '@/domain/tracking/estimatedProvider';
import { GtfsRtTrackingProvider } from '@/domain/tracking/gtfsRtProvider';
import type { BusTrackingProvider } from '@/domain/tracking/types';

export interface MainMapProviderProps {
  transitRepo: TransitRepository;
  favoritesRepo: FavoritesRepository;
  trackingProvider?: BusTrackingProvider;
  geocodingProvider?: GeocodingProvider;
  walkingRouteProvider?: WalkingRouteProvider;
  bikeRouteProvider?: BikeRouteProvider;
  bikePeProvider?: BikePeProvider;
  scooterProvider?: ScooterProvider;
  liveTrackingBridge?: LiveTrackingBridge;
  locationWatchProvider?: LocationWatchProvider;
  widgetBridge?: FavoritesWidgetBridge;
}

export interface ResolvedMainMapProviders {
  trackingProvider: BusTrackingProvider;
  routingDataSource: SqliteRoutingDataSource;
  geocodingProvider: GeocodingProvider;
  walkingRouteProvider: WalkingRouteProvider;
  bikeRouteProvider: BikeRouteProvider;
  bikePeProvider: BikePeProvider;
  scooterProvider: ScooterProvider;
  liveTrackingBridge: LiveTrackingBridge;
  locationWatchProvider: LocationWatchProvider;
  widgetBridge: FavoritesWidgetBridge;
}

export function useMainMapProviders({
  transitRepo,
  favoritesRepo,
  trackingProvider: injectedProvider,
  geocodingProvider: injectedGeocodingProvider,
  walkingRouteProvider: injectedWalkingRouteProvider,
  bikeRouteProvider: injectedBikeRouteProvider,
  bikePeProvider: injectedBikePeProvider,
  scooterProvider: injectedScooterProvider,
  liveTrackingBridge: injectedLiveTrackingBridge,
  locationWatchProvider: injectedLocationWatchProvider,
  widgetBridge: injectedWidgetBridge,
}: MainMapProviderProps): ResolvedMainMapProviders {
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

  const locationWatchProvider = useMemo<LocationWatchProvider>(
    () => injectedLocationWatchProvider ?? defaultLocationWatchProvider,
    [injectedLocationWatchProvider]
  );

  const widgetBridge = useMemo<FavoritesWidgetBridge>(
    () => injectedWidgetBridge ?? defaultFavoritesWidgetBridge,
    [injectedWidgetBridge]
  );

  return {
    trackingProvider,
    routingDataSource,
    geocodingProvider,
    walkingRouteProvider,
    bikeRouteProvider,
    bikePeProvider,
    scooterProvider,
    liveTrackingBridge,
    locationWatchProvider,
    widgetBridge,
  };
}
