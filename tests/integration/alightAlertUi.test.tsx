import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { MainMapScreen } from '@/components/MainMapScreen';
import { FavoritesRepository } from '@/data/db/favoritesRepository';
import { NodeSqliteExecutor } from '@/data/db/nodeSqliteAdapter';
import { RMR_BBOX } from '@/data/db/schema';
import { TransitRepository } from '@/data/db/transitRepository';
import { HybridGeocodingProvider } from '@/data/geocoding/hybridGeocodingProvider';
import type { BikePeProvider } from '@/data/micromobility/bikePeProvider';
import type { ScooterProvider } from '@/data/micromobility/scooterProvider';
import { OsrmBikeRouteProvider } from '@/data/routing/bikeRouteProvider';
import { OsrmFootWalkingRouteProvider } from '@/data/routing/walkingRouteProvider';
import type { LiveTrackingBridge } from '@/data/tracking/liveTrackingBridge';
import type { LocationWatchProvider } from '@/data/tracking/locationWatchProvider';
import type { GpsFix } from '@/domain/alightAlert/types';
import { useAlightAlertStore } from '@/store/alightAlertStore';
import { useFavoritesStore } from '@/store/favoritesStore';
import { useFocusTrackingStore } from '@/store/focusTrackingStore';
import { useMapStore } from '@/store/mapStore';
import { useMicromobilityStore } from '@/store/micromobilityStore';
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

describe('Fluxo Integrado RNTL — Alerta de Desembarque (T11)', () => {
  let tempDir: string;
  let transitExecutor: NodeSqliteExecutor;
  let userExecutor: NodeSqliteExecutor;
  let transitRepo: TransitRepository;
  let favoritesRepo: FavoritesRepository;
  let offlineGeocoder: HybridGeocodingProvider;
  let offlineWalkProvider: OsrmFootWalkingRouteProvider;
  let offlineBikeRouteProvider: OsrmBikeRouteProvider;
  let emptyBikePeProvider: BikePeProvider;
  let disabledScooterProvider: ScooterProvider;

  const fixedNow = () => new Date('2026-12-07T13:15:00.000Z');

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'busao-rmr-alight-ui-'));
    const zipPath = path.join(tempDir, 'seed.zip');
    const transitDbPath = path.join(tempDir, 'transit.db');
    const userDbPath = path.join(tempDir, 'user.db');

    await generateSeedZip(zipPath, { useOsrm: false });
    await ingestGtfsZipToSqlite(zipPath, transitDbPath, {
      bbox: RMR_BBOX,
      sourceLabel: 'alight-ui-test-seed',
      enrichSparseShapes: false,
    });

    transitExecutor = new NodeSqliteExecutor(transitDbPath, { readonly: true });
    userExecutor = new NodeSqliteExecutor(userDbPath);
    transitRepo = new TransitRepository(transitExecutor);
    favoritesRepo = new FavoritesRepository(userExecutor);
    offlineGeocoder = new HybridGeocodingProvider(transitRepo, {
      fetchFn: (async () => {
        throw new Error('offline');
      }) as unknown as typeof fetch,
    });
    offlineWalkProvider = new OsrmFootWalkingRouteProvider({
      fetchFn: (async () => {
        throw new Error('offline');
      }) as unknown as typeof fetch,
    });
    offlineBikeRouteProvider = new OsrmBikeRouteProvider({
      fetchFn: (async () => {
        throw new Error('offline');
      }) as unknown as typeof fetch,
    });
    emptyBikePeProvider = {
      getStations: async () => ({
        isOfflineCache: false,
        lastUpdated: 1_700_000_000_000,
        stations: [],
      }),
    };
    disabledScooterProvider = {
      isConfigured: () => false,
      getScooters: async () => [],
    };
    await favoritesRepo.initUserSchema();
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    useMapStore.getState().reset();
    useFavoritesStore.getState().reset();
    useFocusTrackingStore.getState().stopTracking();
    useRoutePlannerStore.getState().reset();
    useMicromobilityStore.getState().reset();
    useOnboardingStore.getState().reset();
    useAlightAlertStore.getState().reset();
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

  function createControllableGps() {
    let emitFix: ((fix: GpsFix) => void) | null = null;
    const removeMock = jest.fn();
    const provider: LocationWatchProvider = {
      requestPermission: jest.fn(async () => true),
      watchPosition: jest.fn(async (onFix) => {
        emitFix = onFix;
        return removeMock;
      }),
    };
    return {
      provider,
      removeMock,
      sendFix: (fix: GpsFix) => emitFix?.(fix),
    };
  }

  function createSpyBridge() {
    const bridge: LiveTrackingBridge = {
      requestNotificationPermission: jest.fn(async () => true),
      start: jest.fn(async () => undefined),
      update: jest.fn(async () => undefined),
      stop: jest.fn(async () => undefined),
      setPipAutoEnter: jest.fn(async () => undefined),
      subscribePipModeChange: () => () => undefined,
      subscribeStopAction: () => () => undefined,
      notifyAlightAlert: jest.fn(async () => undefined),
      cancelAlightAlert: jest.fn(async () => undefined),
      subscribeAlightAlertDismissed: () => () => undefined,
    };
    return bridge;
  }

  it('ativa alerta de desembarque no Modo Foco, dispara haptics/notificação sem duplicar e cancela', async () => {
    const gps = createControllableGps();
    const bridge = createSpyBridge();

    const screen = await render(
      <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
        <MainMapScreen
          transitRepo={transitRepo}
          favoritesRepo={favoritesRepo}
          geocodingProvider={offlineGeocoder}
          walkingRouteProvider={offlineWalkProvider}
          bikeRouteProvider={offlineBikeRouteProvider}
          bikePeProvider={emptyBikePeProvider}
          scooterProvider={disabledScooterProvider}
          liveTrackingBridge={bridge}
          locationWatchProvider={gps.provider}
          nowProvider={fixedNow}
        />
      </SafeAreaProvider>
    );

    await waitFor(() => expect(screen.queryByTestId('db-loading-overlay')).toBeNull());

    // Busca TI Rio Doce e entra no Modo Foco na linha 2920
    await fireEvent.changeText(screen.getByTestId('search-input'), 'TI Rio Doce');
    await fireEvent.press(await screen.findByTestId('search-result-0'));
    await fireEvent.press(await screen.findByTestId('track-bus-button-2920'));

    const alightBtn = await screen.findByTestId('focus-alight-alert-button');
    await fireEvent.press(alightBtn);

    expect(await screen.findByTestId('alight-picker-modal')).toBeTruthy();
    const option2 = await screen.findByTestId('alight-stop-option-2');
    await fireEvent.press(option2);

    const sequence = useAlightAlertStore.getState().tripSequence!;
    const targetStop = useAlightAlertStore.getState().selectedTargetStop!;
    expect(targetStop).toBeTruthy();
    const twoStopsBefore = sequence.allTripStops[1]!;

    await fireEvent.press(screen.getByTestId('alight-picker-confirm-button'));

    await waitFor(() => {
      expect(screen.getByTestId('alight-alert-active-card')).toBeTruthy();
      expect(gps.provider.watchPosition).toHaveBeenCalledTimes(1);
    });

    expect(screen.getByTestId('alight-alert-target-stop')).toHaveTextContent(
      `Descer em ${targetStop.stopName}`
    );

    // Simula fix na parada a 2 paradas de distância -> dispara alerta de aproximação (1ª notificação)
    await act(async () => {
      gps.sendFix({
        lat: twoStopsBefore.stopLat,
        lon: twoStopsBefore.stopLon,
        accuracyMeters: 10,
        timestampMs: 1000,
      });
    });

    await waitFor(() => {
      expect(bridge.notifyAlightAlert).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('alight-alert-stage-badge')).toHaveTextContent('Aproximando');
    });
    expect(Haptics.notificationAsync).toHaveBeenCalled();

    // Oscilação leve no mesmo ponto não duplica alerta
    await act(async () => {
      gps.sendFix({
        lat: twoStopsBefore.stopLat + 0.0002,
        lon: twoStopsBefore.stopLon,
        accuracyMeters: 10,
        timestampMs: 2000,
      });
    });
    expect(bridge.notifyAlightAlert).toHaveBeenCalledTimes(1);

    // Aproxima para ~100 m antes do ponto alvo -> dispara alerta iminente (2ª notificação)
    await act(async () => {
      gps.sendFix({
        lat: targetStop.stopLat + 0.0009,
        lon: targetStop.stopLon,
        accuracyMeters: 8,
        timestampMs: 3000,
      });
    });
    await waitFor(() => {
      expect(bridge.notifyAlightAlert).toHaveBeenCalledTimes(2);
      expect(screen.getByTestId('alight-alert-stage-badge')).toHaveTextContent('Desça agora');
    });

    // Cancela alerta e limpa watcher + notificação
    await fireEvent.press(screen.getByTestId('alight-alert-cancel-button'));
    await waitFor(() => {
      expect(screen.queryByTestId('alight-alert-active-card')).toBeNull();
      expect(bridge.cancelAlightAlert).toHaveBeenCalled();
      expect(gps.removeMock).toHaveBeenCalled();
    });
  });

  it('ativa alerta de desembarque em um trecho do Planejador Multimodal e exibe banner flutuante', async () => {
    const gps = createControllableGps();
    const bridge = createSpyBridge();

    const screen = await render(
      <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
        <MainMapScreen
          transitRepo={transitRepo}
          favoritesRepo={favoritesRepo}
          geocodingProvider={offlineGeocoder}
          walkingRouteProvider={offlineWalkProvider}
          bikeRouteProvider={offlineBikeRouteProvider}
          bikePeProvider={emptyBikePeProvider}
          scooterProvider={disabledScooterProvider}
          liveTrackingBridge={bridge}
          locationWatchProvider={gps.provider}
          nowProvider={fixedNow}
        />
      </SafeAreaProvider>
    );

    await waitFor(() => expect(screen.queryByTestId('db-loading-overlay')).toBeNull());

    await fireEvent.press(screen.getByTestId('open-route-planner-button'));
    await fireEvent.changeText(await screen.findByTestId('planner-origin-input'), 'TI Rio Doce');
    await fireEvent.press(await screen.findByTestId('planner-suggestion-0', {}, { timeout: 2500 }));

    await fireEvent.changeText(screen.getByTestId('planner-destination-input'), 'Boa Viagem');
    await fireEvent.press(await screen.findByTestId('planner-suggestion-0', {}, { timeout: 2500 }));

    await fireEvent.press(await screen.findByTestId('itinerary-card-0', {}, { timeout: 4000 }));
    const legAlightBtn = await screen.findByTestId('itinerary-bus-leg-alight-button-0');
    await fireEvent.press(legAlightBtn);

    expect(await screen.findByTestId('alight-picker-modal')).toBeTruthy();
    await waitFor(() => {
      expect(useAlightAlertStore.getState().selectedTargetStop).not.toBeNull();
    });

    await fireEvent.press(screen.getByTestId('alight-picker-confirm-button'));

    await waitFor(() => {
      expect(screen.getByTestId('alight-alert-banner')).toBeTruthy();
      expect(bridge.start).toHaveBeenCalled();
    });

    await fireEvent.press(screen.getByTestId('alight-alert-cancel-button'));
    await waitFor(() => {
      expect(screen.queryByTestId('alight-alert-banner')).toBeNull();
      expect(bridge.stop).toHaveBeenCalled();
    });
  });
});
