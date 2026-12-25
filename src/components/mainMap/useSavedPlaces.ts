import { useCallback, useEffect, useState } from 'react';

import type { SavedPlacesRepository } from '@/data/db/savedPlacesRepository';
import type { RouteEndpoint } from '@/domain/routing/types';
import {
  findSavedPlaceByKind,
  type SavedPlace,
  type SavedPlaceInput,
  type SavedPlaceKind,
  type SavedPlaceResult,
  savedPlaceToEndpoint,
  type ShortcutPlaceKind,
} from '@/domain/savedPlaces/savedPlaces';
import { useRoutePlannerStore } from '@/store/routePlannerStore';
import { useSavedPlacesStore } from '@/store/savedPlacesStore';

import { triggerLightHaptic } from './haptics';

interface UseSavedPlacesParams {
  savedPlacesRepo?: SavedPlacesRepository;
  requestCurrentLocation: () => Promise<RouteEndpoint>;
  /** Fecha busca/sheets/Modo Foco concorrentes antes de abrir o planejador. */
  prepareForPlanner: () => void;
}

interface EditorState {
  visible: boolean;
  editing: SavedPlace | null;
  presetKind: SavedPlaceKind;
}

const CLOSED_EDITOR: EditorState = { visible: false, editing: null, presetKind: 'other' };

/**
 * Orquestra lugares salvos: carga do `rmr-user.db`, editor e "Me leve pra casa"
 * (RAPTOR local a partir da localização atual, via planejador existente).
 */
export function useSavedPlaces({
  savedPlacesRepo,
  requestCurrentLocation,
  prepareForPlanner,
}: UseSavedPlacesParams) {
  const places = useSavedPlacesStore((s) => s.places);
  const [editor, setEditor] = useState<EditorState>(CLOSED_EDITOR);

  useEffect(() => {
    if (!savedPlacesRepo) return;
    useSavedPlacesStore
      .getState()
      .loadPlaces(savedPlacesRepo)
      .catch(() => undefined); // lista vazia; o app segue utilizável sem lugares salvos
  }, [savedPlacesRepo]);

  const openEditorForNew = useCallback((kind: SavedPlaceKind) => {
    triggerLightHaptic();
    setEditor({ visible: true, editing: null, presetKind: kind });
  }, []);

  const openEditorForEdit = useCallback((place: SavedPlace) => {
    triggerLightHaptic();
    setEditor({ visible: true, editing: place, presetKind: place.kind });
  }, []);

  const closeEditor = useCallback(() => setEditor(CLOSED_EDITOR), []);

  const submit = useCallback(
    async (input: SavedPlaceInput, editingId: number | null): Promise<SavedPlaceResult> => {
      if (!savedPlacesRepo) return { ok: false, error: 'invalid_name' };
      const store = useSavedPlacesStore.getState();
      return editingId === null
        ? store.addPlace(savedPlacesRepo, input)
        : store.updatePlace(savedPlacesRepo, editingId, input);
    },
    [savedPlacesRepo]
  );

  const remove = useCallback(
    (place: SavedPlace) => {
      if (!savedPlacesRepo) return;
      void useSavedPlacesStore
        .getState()
        .removePlace(savedPlacesRepo, place.id)
        .then(() => setEditor(CLOSED_EDITOR));
    },
    [savedPlacesRepo]
  );

  const goToPlace = useCallback(
    async (place: SavedPlace) => {
      triggerLightHaptic();
      prepareForPlanner();
      const origin = await requestCurrentLocation();
      const planner = useRoutePlannerStore.getState();
      planner.closePlanner();
      planner.openPlanner(origin);
      // Origem explícita: o plano parte sempre da posição atual, não de um origin antigo.
      planner.setOrigin(origin);
      planner.setDestination(savedPlaceToEndpoint(place));
    },
    [prepareForPlanner, requestCurrentLocation]
  );

  /** Botão "Me leve pra casa" e atalhos Android; sem lugar salvo, abre o editor. */
  const goToKind = useCallback(
    async (kind: ShortcutPlaceKind) => {
      if (!savedPlacesRepo) return;
      let saved: SavedPlace | null = null;
      try {
        saved = findSavedPlaceByKind(await savedPlacesRepo.listPlaces(), kind);
      } catch {
        // Falha de leitura do rmr-user.db: cai no editor em vez de rejeição não tratada.
      }
      if (saved) {
        await goToPlace(saved);
      } else {
        prepareForPlanner();
        openEditorForNew(kind);
      }
    },
    [goToPlace, openEditorForNew, prepareForPlanner, savedPlacesRepo]
  );

  return {
    isEnabled: Boolean(savedPlacesRepo),
    places,
    editor,
    openEditorForNew,
    openEditorForEdit,
    closeEditor,
    submit,
    remove,
    goToPlace,
    goToKind,
  };
}
