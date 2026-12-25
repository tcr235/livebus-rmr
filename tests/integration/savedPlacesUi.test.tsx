import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import * as Location from 'expo-location';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { MainMapScreen, type MainMapScreenProps } from '@/components/MainMapScreen';
import { FavoritesRepository } from '@/data/db/favoritesRepository';
import { NodeSqliteExecutor } from '@/data/db/nodeSqliteAdapter';
import { SavedPlacesRepository } from '@/data/db/savedPlacesRepository';
import { RMR_BBOX } from '@/data/db/schema';
import { TransitRepository } from '@/data/db/transitRepository';
import type { GeocodingProvider } from '@/data/geocoding/types';
import type { LiveTrackingBridge } from '@/data/tracking/liveTrackingBridge';
import { useFavoritesStore } from '@/store/favoritesStore';
import { useFocusTrackingStore } from '@/store/focusTrackingStore';
import { useMapStore } from '@/store/mapStore';
import { useMicromobilityStore } from '@/store/micromobilityStore';
import { useNearbyDeparturesStore } from '@/store/nearbyDeparturesStore';
import {
  ONBOARDING_COMPLETED_PREF_KEY,
  ONBOARDING_COMPLETED_VALUE,
  useOnboardingStore,
} from '@/store/onboardingStore';
import { useRoutePlannerStore } from '@/store/routePlannerStore';
import { useSavedPlacesStore } from '@/store/savedPlacesStore';

import { ingestGtfsZipToSqlite } from '../../scripts/gtfs-ingest-lib';
import { generateSeedZip } from '../../scripts/gtfs-seed-dev';

const INITIAL_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 24, left: 0, right: 0, bottom: 16 },
};

const HOME = { name: 'Casa', kind: 'home' as const, address: 'Casa Caiada, Olinda', lat: -7.9792, lon: -34.8386 };

describe('Lugares salvos e "Me leve pra casa" (RNTL + SQLite real)', () => {
  let tempDir: string;
  let transitExecutor: NodeSqliteExecutor;
  let userExecutor: NodeSqliteExecutor;
  let transitRepo: TransitRepository;
  let favoritesRepo: FavoritesRepository;
  let savedPlacesRepo: SavedPlacesRepository;

  const fixedNow = () => new Date('2026-12-07T13:15:00.000Z');
  const liveBridge: LiveTrackingBridge = {
    requestNotificationPermission: async () => true,
    start: async () => undefined,
    update: async () => undefined,
    stop: async () => undefined,
    setPipAutoEnter: async () => undefined,
    subscribePipModeChange: () => () => undefined,
    subscribeStopAction: () => () => undefined,
  };
  const geocodingProvider: GeocodingProvider = {
    search: async () => [
      { id: 'g1', label: 'Rua do Sol, 100', subtitle: 'Recife', lat: -8.06, lon: -34.87, source: 'photon' },
    ],
    reverseGeocode: async (lat, lon) => ({
      id: 'rev', label: 'Endereço reverso', subtitle: 'Recife', lat, lon, source: 'photon',
    }),
  };

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'busao-rmr-saved-ui-'));
    const zipPath = path.join(tempDir, 'seed.zip');
    const transitDbPath = path.join(tempDir, 'transit.db');
    await generateSeedZip(zipPath, { useOsrm: false });
    await ingestGtfsZipToSqlite(zipPath, transitDbPath, {
      bbox: RMR_BBOX,
      sourceLabel: 'saved-ui-seed',
      enrichSparseShapes: false,
    });
    transitExecutor = new NodeSqliteExecutor(transitDbPath, { readonly: true });
    userExecutor = new NodeSqliteExecutor(path.join(tempDir, 'user.db'));
    transitRepo = new TransitRepository(transitExecutor);
    favoritesRepo = new FavoritesRepository(userExecutor);
    savedPlacesRepo = new SavedPlacesRepository(userExecutor);
    await favoritesRepo.initUserSchema();
  });

  beforeEach(async () => {
    useMapStore.getState().reset();
    useFavoritesStore.getState().reset();
    useFocusTrackingStore.getState().stopTracking();
    useRoutePlannerStore.getState().reset();
    useMicromobilityStore.getState().reset();
    useOnboardingStore.getState().reset();
    useNearbyDeparturesStore.getState().reset();
    useSavedPlacesStore.getState().reset();
    (Location.getCurrentPositionAsync as jest.Mock).mockResolvedValue({
      coords: { latitude: -8.0598, longitude: -34.8887, accuracy: 12 },
    });
    await userExecutor.execAsync('DELETE FROM user_saved_places; DELETE FROM user_preferences;');
    await favoritesRepo.setPreference(ONBOARDING_COMPLETED_PREF_KEY, ONBOARDING_COMPLETED_VALUE);
  });

  afterAll(async () => {
    await transitExecutor.closeAsync();
    await userExecutor.closeAsync();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  async function renderScreen(extra: Partial<MainMapScreenProps> = {}) {
    const screen = await render(
      <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
        <MainMapScreen
          transitRepo={transitRepo}
          favoritesRepo={favoritesRepo}
          savedPlacesRepo={savedPlacesRepo}
          liveTrackingBridge={liveBridge}
          geocodingProvider={geocodingProvider}
          nowProvider={fixedNow}
          {...extra}
        />
      </SafeAreaProvider>
    );
    await waitFor(() => expect(screen.queryByTestId('db-loading-overlay')).toBeNull());
    return screen;
  }

  it('"Me leve pra casa" abre o planejador com origem GPS e destino Casa, calculando rotas locais', async () => {
    await savedPlacesRepo.insertPlace(HOME);
    const screen = await renderScreen();

    await fireEvent.press(screen.getByTestId('go-home-button'));

    await waitFor(() => {
      const planner = useRoutePlannerStore.getState();
      expect(planner.isOpen).toBe(true);
      expect(planner.destination).toMatchObject({ label: 'Casa', lat: HOME.lat, lon: HOME.lon });
      expect(planner.origin).toMatchObject({ isCurrentLocation: true, lat: -8.0598, lon: -34.8887 });
    });
    await waitFor(() => expect(useRoutePlannerStore.getState().hasSearched).toBe(true));
  });

  it('lista lugares no topo da busca, abre o editor, renomeia e persiste', async () => {
    await savedPlacesRepo.insertPlace(HOME);
    const screen = await renderScreen();

    await fireEvent(screen.getByTestId('search-input'), 'focus');
    expect(await screen.findByTestId('saved-place-home')).toBeTruthy();
    expect(screen.getByTestId('saved-place-add-work')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('saved-place-edit-0'));
    const nameInput = await screen.findByTestId('saved-place-name-input');
    expect(nameInput.props.value).toBe('Casa');

    await fireEvent.changeText(nameInput, 'Minha casa');
    await fireEvent.press(screen.getByTestId('saved-place-save-button'));

    await waitFor(() => expect(screen.queryByTestId('saved-place-editor')).toBeNull());
    expect((await savedPlacesRepo.listPlaces())[0]!.name).toBe('Minha casa');
    expect(useSavedPlacesStore.getState().places[0]!.name).toBe('Minha casa');
  });

  it('cria Trabalho pela busca híbrida e mostra erro ao duplicar o nome', async () => {
    await savedPlacesRepo.insertPlace(HOME);
    const screen = await renderScreen();

    await fireEvent(screen.getByTestId('search-input'), 'focus');
    await fireEvent.press(await screen.findByTestId('saved-place-add-work'));
    expect((await screen.findByTestId('saved-place-name-input')).props.value).toBe('Trabalho');

    await fireEvent.press(screen.getByTestId('saved-place-save-button'));
    expect(await screen.findByTestId('saved-place-error')).toHaveTextContent(/endereço/i);

    await fireEvent.changeText(screen.getByTestId('saved-place-address-input'), 'Rua do Sol');
    await fireEvent.press(await screen.findByTestId('saved-place-suggestion-0', {}, { timeout: 3000 }));
    await fireEvent.changeText(screen.getByTestId('saved-place-name-input'), 'casa');
    await fireEvent.press(screen.getByTestId('saved-place-save-button'));
    expect(await screen.findByTestId('saved-place-error')).toHaveTextContent(/com esse nome/);

    await fireEvent.changeText(screen.getByTestId('saved-place-name-input'), 'Trabalho');
    await fireEvent.press(screen.getByTestId('saved-place-save-button'));
    await waitFor(() => expect(screen.queryByTestId('saved-place-editor')).toBeNull());
    expect((await savedPlacesRepo.getPlaceByKind('work'))?.address).toBe('Rua do Sol, 100');
  });

  it('sem Casa salva, "Me leve pra casa" abre o editor; deep link do atalho também leva à rota', async () => {
    const screen = await renderScreen();
    await fireEvent.press(screen.getByTestId('go-home-button'));
    expect((await screen.findByTestId('saved-place-name-input')).props.value).toBe('Casa');
    expect(useRoutePlannerStore.getState().isOpen).toBe(false);
    screen.unmount();

    useSavedPlacesStore.getState().reset();
    await savedPlacesRepo.insertPlace(HOME);
    await renderScreen({ deepLinkTarget: { kind: 'saved-place', placeKind: 'home' } });
    await waitFor(() => {
      expect(useRoutePlannerStore.getState().destination?.label).toBe('Casa');
    });
  });
  it('falha ao ler lugares no atalho abre o editor em vez de rejeição não tratada', async () => {
    const failing = Object.create(savedPlacesRepo) as SavedPlacesRepository;
    failing.listPlaces = jest.fn().mockRejectedValue(new Error('db locked'));
    const screen = await renderScreen({
      savedPlacesRepo: failing,
      deepLinkTarget: { kind: 'saved-place', placeKind: 'home' },
    });
    expect((await screen.findByTestId('saved-place-name-input')).props.value).toBe('Casa');
    expect(useRoutePlannerStore.getState().isOpen).toBe(false);
  });
});
