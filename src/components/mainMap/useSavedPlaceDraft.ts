import { useCallback, useEffect, useRef, useState } from 'react';

import type { GeocodingPlace, GeocodingProvider } from '@/data/geocoding/types';
import {
  SAVED_PLACE_ERROR_MESSAGES,
  SAVED_PLACE_KIND_LABELS,
  type SavedPlace,
  type SavedPlaceInput,
  type SavedPlaceKind,
  type SavedPlaceResult,
} from '@/domain/savedPlaces/savedPlaces';
import type { RouteEndpoint } from '@/domain/routing/types';

export interface SavedPlaceDraftParams {
  editing: SavedPlace | null;
  presetKind: SavedPlaceKind;
  mapCenter: { lat: number; lon: number };
  geocodingProvider: GeocodingProvider;
  requestCurrentLocation: () => Promise<RouteEndpoint>;
  onSubmit: (input: SavedPlaceInput, editingId: number | null) => Promise<SavedPlaceResult>;
  onDone: () => void;
}

interface DraftLocation {
  lat: number;
  lon: number;
  address: string | null;
}

function defaultNameFor(kind: SavedPlaceKind): string {
  return kind === 'other' ? '' : SAVED_PLACE_KIND_LABELS[kind];
}

/** Estado do formulário de lugar salvo: nome, tipo, local (busca híbrida, GPS ou centro do mapa). */
export function useSavedPlaceDraft({
  editing,
  presetKind,
  mapCenter,
  geocodingProvider,
  requestCurrentLocation,
  onSubmit,
  onDone,
}: SavedPlaceDraftParams) {
  const initialKind = editing?.kind ?? presetKind;
  const [kind, setKindState] = useState<SavedPlaceKind>(initialKind);
  const [name, setName] = useState(editing?.name ?? defaultNameFor(initialKind));
  const [nameTouched, setNameTouched] = useState(Boolean(editing));
  const [location, setLocation] = useState<DraftLocation | null>(
    editing ? { lat: editing.lat, lon: editing.lon, address: editing.address } : null
  );
  const [query, setQueryState] = useState('');
  const [suggestions, setSuggestions] = useState<GeocodingPlace[]>([]);
  const [error, setError] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      abortRef.current?.abort();
    },
    []
  );

  const setKind = useCallback(
    (next: SavedPlaceKind) => {
      setKindState(next);
      if (!nameTouched) setName(defaultNameFor(next));
    },
    [nameTouched]
  );

  const changeName = useCallback((text: string) => {
    setNameTouched(true);
    setName(text);
  }, []);

  const changeQuery = useCallback(
    (text: string) => {
      setQueryState(text);
      if (timerRef.current) clearTimeout(timerRef.current);
      abortRef.current?.abort();
      if (text.trim().length < 3) {
        setSuggestions([]);
        return;
      }
      timerRef.current = setTimeout(() => {
        const controller = new AbortController();
        abortRef.current = controller;
        void geocodingProvider
          .search(text, 5, { signal: controller.signal })
          .then((res) => {
            if (!controller.signal.aborted) setSuggestions(res);
          })
          .catch(() => {
            if (!controller.signal.aborted) setSuggestions([]);
          });
      }, 320);
    },
    [geocodingProvider]
  );

  const pickSuggestion = useCallback((place: GeocodingPlace) => {
    setLocation({ lat: place.lat, lon: place.lon, address: place.label });
    setQueryState(place.label);
    setSuggestions([]);
    setError(null);
  }, []);

  const useMapCenter = useCallback(async () => {
    setError(null);
    setSuggestions([]);
    const fallback = `Ponto no mapa (${mapCenter.lat.toFixed(4)}, ${mapCenter.lon.toFixed(4)})`;
    setLocation({ ...mapCenter, address: fallback });
    try {
      const place = await geocodingProvider.reverseGeocode(mapCenter.lat, mapCenter.lon);
      setLocation({ ...mapCenter, address: place.label });
    } catch {
      // mantém o rótulo com coordenadas
    }
  }, [geocodingProvider, mapCenter]);

  const useGps = useCallback(async () => {
    setError(null);
    setSuggestions([]);
    const here = await requestCurrentLocation();
    setLocation({ lat: here.lat, lon: here.lon, address: 'Minha localização atual' });
    try {
      const place = await geocodingProvider.reverseGeocode(here.lat, here.lon);
      setLocation({ lat: here.lat, lon: here.lon, address: place.label });
    } catch {
      // mantém rótulo genérico
    }
  }, [geocodingProvider, requestCurrentLocation]);

  const submit = useCallback(async () => {
    if (!location) {
      setError(SAVED_PLACE_ERROR_MESSAGES.invalid_coords);
      return;
    }
    const result = await onSubmit(
      { name, kind, address: location.address, lat: location.lat, lon: location.lon },
      editing?.id ?? null
    );
    if (result.ok) onDone();
    else setError(SAVED_PLACE_ERROR_MESSAGES[result.error]);
  }, [editing?.id, kind, location, name, onDone, onSubmit]);

  return {
    kind,
    name,
    location,
    query,
    suggestions,
    error,
    setKind,
    changeName,
    changeQuery,
    pickSuggestion,
    useMapCenter,
    useGps,
    submit,
  };
}
