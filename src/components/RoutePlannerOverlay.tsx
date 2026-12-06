import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as Haptics from 'expo-haptics';

import type { GeocodingPlace, GeocodingProvider } from '@/data/geocoding/types';
import { computeItineraryBounds } from '@/domain/geo/routeGeoJson';
import type { PlannedItinerary, RouteEndpoint, RoutingDataSource } from '@/domain/routing/types';
import { useRoutePlannerStore } from '@/store/routePlannerStore';

import { RoutePlannerPanel } from './RoutePlannerPanel';
import { RouteResultsSheet } from './RouteResultsSheet';

interface RoutePlannerOverlayProps {
  topInset: number;
  dataSource: RoutingDataSource;
  geocodingProvider: GeocodingProvider;
  defaultOrigin: RouteEndpoint;
  nowProvider: () => Date;
  onFocusBounds: (bounds: [number, number, number, number]) => void;
}

function triggerHaptic(): void {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
}

function RoutePlannerOverlayContent({
  topInset,
  dataSource,
  geocodingProvider,
  defaultOrigin,
  nowProvider,
  onFocusBounds,
}: RoutePlannerOverlayProps) {
  const {
    origin,
    destination,
    maxWalkKm,
    onlySingleFare,
    itineraries,
    selectedItinerary,
    isPlanning,
    hasSearched,
    error,
    setOrigin,
    setDestination,
    setMaxWalkKm,
    toggleOnlySingleFare,
    selectItinerary,
    calculateRoutes,
    closePlanner,
  } = useRoutePlannerStore();

  const resolvedOriginLabel = origin?.label ?? defaultOrigin.label;
  const [originDraft, setOriginDraft] = useState<{ baseLabel: string; text: string } | null>(null);
  const originText =
    originDraft && originDraft.baseLabel === resolvedOriginLabel
      ? originDraft.text
      : resolvedOriginLabel;

  const [destinationText, setDestinationText] = useState('');
  const [activeField, setActiveField] = useState<'origin' | 'destination' | null>(null);
  const [suggestions, setSuggestions] = useState<GeocodingPlace[]>([]);
  const geoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (geoTimerRef.current) {
        clearTimeout(geoTimerRef.current);
      }
    };
  }, []);

  // Recalcula automaticamente quando origem, destino, maxWalkKm ou onlySingleFare mudarem
  useEffect(() => {
    if (!origin || !destination) {
      return;
    }
    void calculateRoutes(dataSource, nowProvider());
  }, [calculateRoutes, dataSource, destination, maxWalkKm, nowProvider, onlySingleFare, origin]);

  const scheduleGeocode = useCallback(
    (query: string) => {
      if (geoTimerRef.current) {
        clearTimeout(geoTimerRef.current);
      }
      geoTimerRef.current = setTimeout(() => {
        void geocodingProvider
          .search(query, 8)
          .then((res) => setSuggestions(res))
          .catch(() => setSuggestions([]));
      }, 400);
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
        setDestinationText(place.label);
        setDestination(endpoint);
      }
      setActiveField(null);
      setSuggestions([]);
    },
    [activeField, setDestination, setOrigin]
  );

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
          onChangeOriginText={(txt) => {
            setOriginDraft({ baseLabel: resolvedOriginLabel, text: txt });
            setActiveField('origin');
            scheduleGeocode(txt);
          }}
          onChangeDestinationText={(txt) => {
            setDestinationText(txt);
            setActiveField('destination');
            scheduleGeocode(txt);
          }}
          onFocusField={(field) => {
            setActiveField(field);
            scheduleGeocode(field === 'origin' ? '' : destinationText);
          }}
          onSelectSuggestion={handleSelectSuggestion}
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
