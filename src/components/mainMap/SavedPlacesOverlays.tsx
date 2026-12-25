import React from 'react';

import type { GeocodingProvider } from '@/data/geocoding/types';
import type { RouteEndpoint } from '@/domain/routing/types';
import { useMapStore } from '@/store/mapStore';
import { useMicromobilityStore } from '@/store/micromobilityStore';
import { useRoutePlannerStore } from '@/store/routePlannerStore';
import { spacing } from '@/theme/tokens';

import { GoHomeButton } from '../GoHomeButton';
import { SavedPlaceEditorModal } from '../SavedPlaceEditorModal';
import type { useSavedPlaces } from './useSavedPlaces';

interface SavedPlacesOverlaysProps {
  bottomInset: number;
  /** Modo Foco ou painel "Perto de mim" abertos. */
  hidden: boolean;
  savedPlaces: ReturnType<typeof useSavedPlaces>;
  geocodingProvider: GeocodingProvider;
  mapCenter: { lat: number; lon: number };
  requestCurrentLocation: () => Promise<RouteEndpoint>;
}

/** Botão "Me leve pra casa" (zona do polegar) e editor de lugares salvos. */
export function SavedPlacesOverlays({
  bottomInset,
  hidden,
  savedPlaces,
  geocodingProvider,
  mapCenter,
  requestCurrentLocation,
}: SavedPlacesOverlaysProps) {
  const selectedStop = useMapStore((s) => s.selectedStop);
  const selectedBikeStation = useMicromobilityStore((s) => s.selectedBikeStation);
  const isPlannerOpen = useRoutePlannerStore((s) => s.isOpen);

  if (!savedPlaces.isEnabled) return null;

  const showButton = !hidden && !selectedStop && !selectedBikeStation && !isPlannerOpen;
  // Acima do botão "Perto de mim" (48dp + espaçamento).
  const bottomOffset = Math.max(bottomInset, spacing.md) + 24 + 48 + spacing.sm;

  return (
    <>
      {showButton ? (
        <GoHomeButton bottomOffset={bottomOffset} onPress={() => void savedPlaces.goToKind('home')} />
      ) : null}
      <SavedPlaceEditorModal
        visible={savedPlaces.editor.visible}
        editing={savedPlaces.editor.editing}
        presetKind={savedPlaces.editor.presetKind}
        mapCenter={mapCenter}
        geocodingProvider={geocodingProvider}
        requestCurrentLocation={requestCurrentLocation}
        onSubmit={savedPlaces.submit}
        onDelete={savedPlaces.remove}
        onDone={savedPlaces.closeEditor}
      />
    </>
  );
}
