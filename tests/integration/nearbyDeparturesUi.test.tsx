import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import React from 'react';
import { BackHandler } from 'react-native';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import * as Location from 'expo-location';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { MainMapScreen } from '@/components/MainMapScreen';
import { FavoritesRepository } from '@/data/db/favoritesRepository';
import { NodeSqliteExecutor } from '@/data/db/nodeSqliteAdapter';
import { RMR_BBOX } from '@/data/db/schema';
import { TransitRepository } from '@/data/db/transitRepository';
import type { ScooterProvider } from '@/data/micromobility/scooterProvider';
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

import { ingestGtfsZipToSqlite } from '../../scripts/gtfs-ingest-lib';
import { generateSeedZip } from '../../scripts/gtfs-seed-dev';

const INITIAL_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 24, left: 0, right: 0, bottom: 16 },
};

describe('Painel "Partidas Perto de Mim" (RNTL + Zustand + SQLite Real)', () => {
  let tempDir: string;
  let transitExecutor: NodeSqliteExecutor;
  let userExecutor: NodeSqliteExecutor;
  let transitRepo: TransitRepository;
  let favoritesRepo: FavoritesRepository;
  let disabledScooterProvider: ScooterProvider;
  let noopLiveBridge: LiveTrackingBridge;

  // Segunda-feira 10:15 America/Recife === 13:15Z
  const fixedNow = () => new Date('2026-12-07T13:15:00.000Z');

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'busao-rmr-nearby-ui-'));
    const zipPath = path.join(tempDir, 'seed.zip');
    const transitDbPath = path.join(tempDir, 'transit.db');
    const userDbPath = path.join(tempDir, 'user.db');

    await generateSeedZip(zipPath, { useOsrm: false });
    await ingestGtfsZipToSqlite(zipPath, transitDbPath, {
      bbox: RMR_BBOX,
      sourceLabel: 'nearby-ui-seed',
      enrichSparseShapes: false,
    });

    transitExecutor = new NodeSqliteExecutor(transitDbPath, { readonly: true });
    userExecutor = new NodeSqliteExecutor(userDbPath);
    transitRepo = new TransitRepository(transitExecutor);
    favoritesRepo = new FavoritesRepository(userExecutor);
    disabledScooterProvider = {
      isConfigured: () => false,
      getScooters: async () => [],
    };
    noopLiveBridge = {
      requestNotificationPermission: async () => true,
      start: async () => undefined,
      update: async () => undefined,
      stop: async () => undefined,
      setPipAutoEnter: async () => undefined,
      subscribePipModeChange: () => () => undefined,
      subscribeStopAction: () => () => undefined,
    };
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

    (Location.getCurrentPositionAsync as jest.Mock).mockResolvedValue({
      coords: {
        latitude: -8.0598,
        longitude: -34.8887,
        accuracy: 12,
      },
    });

    await userExecutor.execAsync(
      'DELETE FROM user_favorite_stops; DELETE FROM user_favorite_routes; DELETE FROM user_preferences;'
    );
    await favoritesRepo.setPreference(
      ONBOARDING_COMPLETED_PREF_KEY,
      ONBOARDING_COMPLETED_VALUE
    );
  });

  afterAll(async () => {
    await transitExecutor.closeAsync();
    await userExecutor.closeAsync();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('abre em 1 toque, ordena partidas com "Saia em X min", alterna raio/âncora, fixa favorito no topo e entra direto no Modo Foco', async () => {
    const backHandlers: (() => boolean | null | undefined)[] = [];
    const backSpy = jest.spyOn(BackHandler, 'addEventListener').mockImplementation((event, cb) => {
      if (event === 'hardwareBackPress') {
        backHandlers.push(() => cb({} as never));
      }
      return { remove: jest.fn() };
    });

    try {
      const screen = await render(
        <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
          <MainMapScreen
            transitRepo={transitRepo}
            favoritesRepo={favoritesRepo}
            liveTrackingBridge={noopLiveBridge}
            scooterProvider={disabledScooterProvider}
            nowProvider={fixedNow}
          />
        </SafeAreaProvider>
      );

      await waitFor(() => {
        expect(screen.queryByTestId('db-loading-overlay')).toBeNull();
      });

      // 1. Botão 1 toque abre painel "Partidas perto de mim"
      await fireEvent.press(screen.getByTestId('nearby-departures-button'));

      await waitFor(() => {
        expect(screen.getByTestId('nearby-sheet-title')).toHaveTextContent(
          'Partidas perto de mim'
        );
        expect(screen.getByTestId('nearby-group-card-0')).toBeTruthy();
      });

      expect(screen.getByTestId('nearby-sheet-subtitle')).toHaveTextContent(
        /Sua localização.*400 m/
      );
      expect(screen.getByTestId('nearby-leave-indicator-0')).toHaveTextContent(
        /(Saia em \d+ min|Saia agora) · Dá tempo|Apertado|Não dá tempo/
      );

      // Verifica ordenação por ETA (quando sem favoritos e ambos alcançáveis)
      const initialGroups = useNearbyDeparturesStore.getState().groups;
      expect(initialGroups.length).toBeGreaterThanOrEqual(2);
      for (let i = 1; i < initialGroups.length; i += 1) {
        const prev = initialGroups[i - 1]!;
        const curr = initialGroups[i]!;
        if (prev.primary.slack.canCatch === curr.primary.slack.canCatch) {
          expect(curr.primary.arrival.etaSeconds).toBeGreaterThanOrEqual(
            prev.primary.arrival.etaSeconds
          );
        }
      }

      // 2. Alterna raio 250 m -> 800 m -> 400 m
      await fireEvent.press(screen.getByTestId('nearby-radius-chip-250'));
      await waitFor(() => {
        expect(screen.getByTestId('nearby-sheet-subtitle')).toHaveTextContent(/250 m/);
      });

      await fireEvent.press(screen.getByTestId('nearby-radius-chip-800'));
      await waitFor(() => {
        expect(screen.getByTestId('nearby-sheet-subtitle')).toHaveTextContent(/800 m/);
      });

      await fireEvent.press(screen.getByTestId('nearby-radius-chip-400'));
      await waitFor(() => {
        expect(screen.getByTestId('nearby-sheet-subtitle')).toHaveTextContent(/400 m/);
        expect(screen.getByTestId('nearby-group-card-0')).toBeTruthy();
      });

      // 3. Alterna âncora GPS -> Centro do mapa -> GPS
      await fireEvent.press(screen.getByTestId('nearby-anchor-toggle'));
      await waitFor(() => {
        expect(screen.getByTestId('nearby-sheet-subtitle')).toHaveTextContent(/Centro do mapa/);
      });
      await fireEvent.press(screen.getByTestId('nearby-anchor-toggle'));
      await waitFor(() => {
        expect(screen.getByTestId('nearby-sheet-subtitle')).toHaveTextContent(/Sua localização/);
        expect(useNearbyDeparturesStore.getState().groups.length).toBeGreaterThanOrEqual(2);
      });

      // 4. Favorita uma linha que NÃO está no topo e confirma que sobe imediatamente para index 0
      const currentGroups = useNearbyDeparturesStore.getState().groups;
      const firstRouteId = currentGroups[0]!.routeId;
      const targetGroup = currentGroups.find((g) => g.routeId !== firstRouteId)!;
      expect(targetGroup).toBeDefined();

      const targetFavBtn = screen.getByTestId(
        `nearby-favorite-button-${targetGroup.routeShortName}`
      );
      await fireEvent.press(targetFavBtn);

      await waitFor(async () => {
        expect(await favoritesRepo.getFavoriteRouteIds()).toEqual([targetGroup.routeId]);
        expect(useNearbyDeparturesStore.getState().groups[0]?.routeId).toBe(
          targetGroup.routeId
        );
      });
      expect(screen.getByTestId('nearby-favorite-indicator-0')).toBeTruthy();

      // 5. Botão Voltar nativo fecha o painel
      const latestBack = backHandlers[backHandlers.length - 1]!;
      let handled: boolean | null | undefined = false;
      await act(async () => {
        handled = latestBack();
      });
      expect(handled).toBe(true);
      await waitFor(() => {
        expect(screen.queryByTestId('nearby-sheet-title')).toBeNull();
      });

      // 6. Reabre e entra direto no Modo Foco a partir da linha favorita no topo
      await fireEvent.press(screen.getByTestId('nearby-departures-button'));
      await waitFor(() => {
        expect(screen.getByTestId('nearby-group-card-0')).toBeTruthy();
      });

      const topGroup = useNearbyDeparturesStore.getState().groups[0]!;
      await fireEvent.press(screen.getByTestId(`nearby-track-button-${topGroup.routeShortName}`));

      await waitFor(() => {
        expect(screen.getByTestId('focus-hud')).toBeTruthy();
      });
      expect(screen.queryByTestId('nearby-sheet-title')).toBeNull();
      expect(screen.getByTestId('focus-hud-line-badge')).toHaveTextContent(
        topGroup.routeShortName
      );
      expect(screen.getByTestId('focus-route-source')).toBeTruthy();
      expect(screen.getByTestId('focus-buses-source')).toBeTruthy();

      await fireEvent.press(screen.getByTestId('focus-exit-button'));
      await waitFor(() => {
        expect(screen.queryByTestId('focus-hud')).toBeNull();
      });
    } finally {
      backSpy.mockRestore();
    }
  });
});
