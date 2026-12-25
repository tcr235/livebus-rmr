import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard } from 'react-native';
import * as Haptics from 'expo-haptics';

import type { GeocodingPlace, GeocodingProvider } from '@/data/geocoding/types';
import {
  type BikeRouteProvider,
  enrichItineraryBikeLegs,
} from '@/data/routing/bikeRouteProvider';
import {
  enrichItineraryWalkLegs,
  type WalkingRouteProvider,
} from '@/data/routing/walkingRouteProvider';
import { computeItineraryBounds } from '@/domain/geo/routeGeoJson';
import { getRecifeDateTimeParts } from '@/domain/gtfs/time';
import type { BikeStation } from '@/domain/models/micromobility';
import type { BusLeg, PlannedItinerary, RouteEndpoint, RoutingDataSource } from '@/domain/routing/types';
import { type RoutePickerField, useRoutePlannerStore } from '@/store/routePlannerStore';

import { MapPinPickerOverlay } from './MapPinPickerOverlay';
import { RoutePlannerPanel } from './RoutePlannerPanel';
import { RouteResultsSheet } from './RouteResultsSheet';

interface RoutePlannerOverlayProps {
  topInset: number;
  bottomInset: number;
  dataSource: RoutingDataSource;
  geocodingProvider: GeocodingProvider;
  walkingRouteProvider: WalkingRouteProvider;
  bikeRouteProvider: BikeRouteProvider;
  bikeStations: readonly BikeStation[];
  defaultOrigin: RouteEndpoint;
  mapCenter: { lat: number; lon: number };
  isMapDragging: boolean;
  nowProvider: () => Date;
  onFocusBounds: (bounds: [number, number, number, number]) => void;
  onFocusCamera: (lon: number, lat: number, zoom?: number) => void;
  onRequestCurrentLocation?: () => Promise<RouteEndpoint>;
  onTrackItineraryBus?: (itinerary: PlannedItinerary) => void;
  onOpenLegAlightAlert?: (leg: BusLeg, itinerary: PlannedItinerary) => void;
}

function triggerHaptic(): void {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
}

function RoutePlannerOverlayContent({
  topInset,
  bottomInset,
  dataSource,
  geocodingProvider,
  walkingRouteProvider,
  bikeRouteProvider,
  bikeStations,
  defaultOrigin,
  mapCenter,
  isMapDragging,
  nowProvider,
  onFocusBounds,
  onFocusCamera,
  onRequestCurrentLocation,
  onTrackItineraryBus,
  onOpenLegAlightAlert,
}: RoutePlannerOverlayProps) {
  const {
    origin,
    destination,
    pickingField,
    maxWalkKm,
    onlySingleFare,
    timeSpec,
    itineraries,
    selectedItinerary,
    isPlanning,
    hasSearched,
    error,
    setOrigin,
    setDestination,
    startPickingOnMap,
    cancelPickingOnMap,
    confirmPickedPoint,
    setMaxWalkKm,
    toggleOnlySingleFare,
    setTimeMode,
    setDayType,
    stepTime,
    selectItinerary,
    updateSelectedItinerary,
    calculateRoutes,
    closePlanner,
  } = useRoutePlannerStore();

  const resolvedOriginLabel = origin?.label ?? defaultOrigin.label;
  const [originDraft, setOriginDraft] = useState<{ baseLabel: string; text: string } | null>(null);
  const originText =
    originDraft && originDraft.baseLabel === resolvedOriginLabel
      ? originDraft.text
      : resolvedOriginLabel;

  const resolvedDestLabel = destination?.label ?? '';
  const [destinationDraft, setDestinationDraft] = useState<{ baseLabel: string; text: string } | null>(
    null
  );
  const destinationText =
    destinationDraft && destinationDraft.baseLabel === resolvedDestLabel
      ? destinationDraft.text
      : resolvedDestLabel;

  const [activeField, setActiveField] = useState<'origin' | 'destination' | null>(null);
  const [suggestions, setSuggestions] = useState<GeocodingPlace[]>([]);
  const geoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);

  const [pickContext, setPickContext] = useState<{
    field: RoutePickerField;
    initialCoords: { lat: number; lon: number };
    baseMapCenter: { lat: number; lon: number };
  } | null>(null);

  const [resolvedPinState, setResolvedPinState] = useState<{
    key: string;
    place: GeocodingPlace;
  } | null>(null);

  useEffect(() => {
    return () => {
      if (geoTimerRef.current) {
        clearTimeout(geoTimerRef.current);
      }
      searchAbortRef.current?.abort();
    };
  }, []);

  // Recalcula automaticamente quando origem, destino, maxWalkKm ou onlySingleFare mudarem
  useEffect(() => {
    if (!origin || !destination) {
      return;
    }
    void calculateRoutes(dataSource, nowProvider(), bikeStations);
  }, [
    bikeStations,
    calculateRoutes,
    dataSource,
    destination,
    maxWalkKm,
    nowProvider,
    onlySingleFare,
    origin,
    timeSpec,
  ]);

  // Coordenadas ativas do pino no mapa (derivadas do centro atual após qualquer movimento)
  const activePinCoords = useMemo<{ lat: number; lon: number } | null>(() => {
    if (!pickingField) {
      return null;
    }
    if (pickContext && pickContext.field === pickingField) {
      const moved =
        Math.abs(mapCenter.lat - pickContext.baseMapCenter.lat) > 1e-6 ||
        Math.abs(mapCenter.lon - pickContext.baseMapCenter.lon) > 1e-6;
      return moved ? mapCenter : pickContext.initialCoords;
    }
    return mapCenter;
  }, [mapCenter, pickContext, pickingField]);

  const activePinKey = activePinCoords
    ? `${pickingField}:${activePinCoords.lat.toFixed(5)},${activePinCoords.lon.toFixed(5)}`
    : null;

  // Geocodificação reversa com debounce (~350ms) e cancelamento ao mover o pino
  useEffect(() => {
    if (!pickingField || !activePinCoords || !activePinKey || isMapDragging) {
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void geocodingProvider
        .reverseGeocode(activePinCoords.lat, activePinCoords.lon, { signal: controller.signal })
        .then((place) => {
          if (!cancelled) {
            setResolvedPinState({ key: activePinKey, place });
          }
        })
        .catch(() => {
          if (!cancelled) {
            setResolvedPinState({
              key: activePinKey,
              place: {
                id: `pin-fallback-${activePinKey}`,
                label: `Ponto no mapa (${activePinCoords.lat.toFixed(4)}, ${activePinCoords.lon.toFixed(4)})`,
                subtitle: 'Localização selecionada no mapa',
                lat: activePinCoords.lat,
                lon: activePinCoords.lon,
                source: 'map_pin',
              },
            });
          }
        });
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [activePinCoords, activePinKey, geocodingProvider, isMapDragging, pickingField]);

  // Enriquece trechos a pé (routed-foot) e de bike (routed-bike) da rota aberta
  const selectedItineraryId = selectedItinerary?.id ?? null;
  const needsFootEnrichment = Boolean(
    selectedItinerary?.legs.some(
      (l) =>
        l.kind === 'walk' &&
        !l.isInsideTi &&
        l.isExactFootRoute === undefined &&
        (l.fromLat !== l.toLat || l.fromLon !== l.toLon)
    )
  );
  const needsBikeEnrichment = Boolean(
    selectedItinerary?.legs.some(
      (l) => l.kind === 'bike' && l.isExactBikeRoute === false
    )
  );
  useEffect(() => {
    if (!selectedItinerary || !selectedItineraryId || (!needsFootEnrichment && !needsBikeEnrichment)) {
      return;
    }
    const controller = new AbortController();
    const runEnrich = async () => {
      let current = selectedItinerary;
      if (needsFootEnrichment) {
        current = await enrichItineraryWalkLegs(current, walkingRouteProvider, {
          signal: controller.signal,
        });
      }
      if (needsBikeEnrichment && !controller.signal.aborted) {
        current = await enrichItineraryBikeLegs(current, bikeRouteProvider, {
          signal: controller.signal,
        });
      }
      if (!controller.signal.aborted) {
        updateSelectedItinerary(current);
      }
    };
    void runEnrich();
    return () => controller.abort();
  }, [
    bikeRouteProvider,
    needsBikeEnrichment,
    needsFootEnrichment,
    selectedItinerary,
    selectedItineraryId,
    updateSelectedItinerary,
    walkingRouteProvider,
  ]);

  const scheduleGeocode = useCallback(
    (query: string) => {
      if (geoTimerRef.current) {
        clearTimeout(geoTimerRef.current);
      }
      searchAbortRef.current?.abort();

      geoTimerRef.current = setTimeout(() => {
        const controller = new AbortController();
        searchAbortRef.current = controller;
        void geocodingProvider
          .search(query, 8, { signal: controller.signal })
          .then((res) => {
            if (!controller.signal.aborted) {
              setSuggestions(res);
            }
          })
          .catch(() => {
            if (!controller.signal.aborted) {
              setSuggestions([]);
            }
          });
      }, 320);
    },
    [geocodingProvider]
  );

  const handleSelectSuggestion = useCallback(
    (place: GeocodingPlace) => {
      triggerHaptic();
      const endpoint: RouteEndpoint = {
        label: place.label,
        subtitle: place.subtitle,
        lat: place.lat,
        lon: place.lon,
        stopId: place.stopId,
      };
      if (activeField === 'origin') {
        setOriginDraft(null);
        setOrigin(endpoint);
      } else {
        setDestinationDraft(null);
        setDestination(endpoint);
      }
      setActiveField(null);
      setSuggestions([]);
    },
    [activeField, setDestination, setOrigin]
  );

  const handleStartPickingOnMap = useCallback(
    (field: RoutePickerField) => {
      Keyboard.dismiss();
      triggerHaptic();
      searchAbortRef.current?.abort();
      setActiveField(null);
      setSuggestions([]);

      const existing = field === 'origin' ? origin : destination;
      const initialCoords = existing
        ? { lat: existing.lat, lon: existing.lon }
        : mapCenter;

      setPickContext({
        field,
        initialCoords,
        baseMapCenter: mapCenter,
      });
      startPickingOnMap(field);
      onFocusCamera(initialCoords.lon, initialCoords.lat, 15.8);
    },
    [destination, mapCenter, onFocusCamera, origin, startPickingOnMap]
  );

  const handleConfirmPin = useCallback(() => {
    if (!pickingField || !activePinCoords || !activePinKey) {
      return;
    }
    triggerHaptic();
    const resolved = resolvedPinState?.key === activePinKey ? resolvedPinState.place : null;
    const endpoint: RouteEndpoint = resolved
      ? {
          label: resolved.label,
          subtitle: resolved.subtitle,
          lat: activePinCoords.lat,
          lon: activePinCoords.lon,
          stopId: resolved.stopId,
        }
      : {
          label: `Ponto no mapa (${activePinCoords.lat.toFixed(4)}, ${activePinCoords.lon.toFixed(4)})`,
          subtitle: 'Localização escolhida no mapa',
          lat: activePinCoords.lat,
          lon: activePinCoords.lon,
        };

    if (pickingField === 'origin') {
      setOriginDraft(null);
    } else {
      setDestinationDraft(null);
    }
    setPickContext(null);
    confirmPickedPoint(endpoint);
  }, [activePinCoords, activePinKey, confirmPickedPoint, pickingField, resolvedPinState]);

  const handleUsePinGps = useCallback(async () => {
    triggerHaptic();
    const gpsEndpoint = onRequestCurrentLocation
      ? await onRequestCurrentLocation()
      : defaultOrigin;
    setOriginDraft(null);
    setPickContext(null);
    confirmPickedPoint(gpsEndpoint);
    onFocusCamera(gpsEndpoint.lon, gpsEndpoint.lat, 15.5);
  }, [confirmPickedPoint, defaultOrigin, onFocusCamera, onRequestCurrentLocation]);

  const handleSelectItinerary = useCallback(
    (itinerary: PlannedItinerary) => {
      triggerHaptic();
      selectItinerary(itinerary);
      const bounds = computeItineraryBounds(itinerary);
      if (bounds) {
        onFocusBounds(bounds);
      }
    },
    [onFocusBounds, selectItinerary]
  );

  const handleIncreaseWalkLimit = useCallback(() => {
    triggerHaptic();
    setMaxWalkKm(null);
  }, [setMaxWalkKm]);

  if (pickingField && activePinCoords && activePinKey) {
    const currentResolved =
      resolvedPinState?.key === activePinKey ? resolvedPinState.place : null;
    const isResolving = !isMapDragging && currentResolved === null;

    return (
      <MapPinPickerOverlay
        field={pickingField}
        topInset={topInset}
        bottomInset={bottomInset}
        isDragging={isMapDragging}
        isResolving={isResolving}
        resolvedPlace={currentResolved}
        coords={activePinCoords}
        onUseCurrentLocation={pickingField === 'origin' ? () => void handleUsePinGps() : undefined}
        onConfirm={handleConfirmPin}
        onCancel={() => {
          triggerHaptic();
          setPickContext(null);
          cancelPickingOnMap();
        }}
      />
    );
  }

  return (
    <>
      {!selectedItinerary ? (
        <RoutePlannerPanel
          topInset={topInset}
          origin={origin}
          destination={destination}
          originText={originText}
          destinationText={destinationText}
          activeField={activeField}
          suggestions={suggestions}
          maxWalkKm={maxWalkKm}
          onlySingleFare={onlySingleFare}
          timeSpec={timeSpec}
          onSelectTimeMode={(mode) => {
            triggerHaptic();
            const parts = getRecifeDateTimeParts(nowProvider());
            setTimeMode(mode, parts.secondsSinceMidnight);
          }}
          onSelectDayType={(dayType) => {
            triggerHaptic();
            setDayType(dayType);
          }}
          onStepTime={(delta) => {
            triggerHaptic();
            stepTime(delta);
          }}
          onChangeOriginText={(txt) => {
            setOriginDraft({ baseLabel: resolvedOriginLabel, text: txt });
            setActiveField('origin');
            scheduleGeocode(txt);
          }}
          onChangeDestinationText={(txt) => {
            setDestinationDraft({ baseLabel: resolvedDestLabel, text: txt });
            setActiveField('destination');
            scheduleGeocode(txt);
          }}
          onFocusField={(field) => {
            setActiveField(field);
            scheduleGeocode(field === 'origin' ? '' : destinationText);
          }}
          onSelectSuggestion={handleSelectSuggestion}
          onPickOnMap={handleStartPickingOnMap}
          onUseCurrentLocation={() => {
            triggerHaptic();
            setOriginDraft(null);
            setOrigin(defaultOrigin);
            setActiveField(null);
          }}
          onSelectMaxWalkKm={(km) => {
            triggerHaptic();
            setMaxWalkKm(km);
          }}
          onToggleOnlySingleFare={() => {
            triggerHaptic();
            toggleOnlySingleFare();
          }}
          onClose={() => {
            triggerHaptic();
            closePlanner();
          }}
        />
      ) : null}

      <RouteResultsSheet
        visible
        isPlanning={isPlanning}
        hasSearched={hasSearched}
        maxWalkKm={maxWalkKm}
        itineraries={itineraries}
        selectedItinerary={selectedItinerary}
        error={error}
        onSelectItinerary={handleSelectItinerary}
        onTrackItineraryBus={onTrackItineraryBus}
        onOpenLegAlightAlert={onOpenLegAlightAlert}
        onBackToList={() => {
          triggerHaptic();
          selectItinerary(null);
        }}
        onIncreaseWalkLimit={handleIncreaseWalkLimit}
        onCloseRoute={() => {
          triggerHaptic();
          closePlanner();
        }}
      />
    </>
  );
}

export function RoutePlannerOverlay(props: RoutePlannerOverlayProps) {
  const isOpen = useRoutePlannerStore((s) => s.isOpen);
  if (!isOpen) {
    return null;
  }
  return <RoutePlannerOverlayContent {...props} />;
}
