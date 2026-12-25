import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { MainMapScreen } from '@/components/MainMapScreen';
import { WidgetConfigScreen } from '@/components/WidgetConfigScreen';
import { FavoritesRepository } from '@/data/db/favoritesRepository';
import { NodeSqliteExecutor } from '@/data/db/nodeSqliteAdapter';
import { RMR_BBOX } from '@/data/db/schema';
import { TransitRepository } from '@/data/db/transitRepository';
import type { ScooterProvider } from '@/data/micromobility/scooterProvider';
import type { LiveTrackingBridge } from '@/data/tracking/liveTrackingBridge';
import type { FavoritesWidgetBridge } from '@/data/widget/widgetBridge';
import { loadWidgetConfig } from '@/data/widget/widgetConfigRepository';
import { parseWidgetDeepLink } from '@/domain/widget/deepLinks';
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
import { useWidgetConfigStore } from '@/store/widgetConfigStore';

import { ingestGtfsZipToSqlite } from '../../scripts/gtfs-ingest-lib';
import { generateSeedZip } from '../../scripts/gtfs-seed-dev';

const INITIAL_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 24, left: 0, right: 0, bottom: 16 },
};

describe('Widget de tela inicial — UI RNTL e deep links (T13)', () => {
  let tempDir: string;
  let transitExecutor: NodeSqliteExecutor;
  let userExecutor: NodeSqliteExecutor;
  let transitRepo: TransitRepository;
  let favoritesRepo: FavoritesRepository;
  let disabledScooterProvider: ScooterProvider;
  let noopLiveBridge: LiveTrackingBridge;

  const fixedNow = () => new Date('2026-12-07T13:15:00.000Z');

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'busao-rmr-widget-ui-'));
    const zipPath = path.join(tempDir, 'seed.zip');
    const transitDbPath = path.join(tempDir, 'transit.db');
    const userDbPath = path.join(tempDir, 'user.db');

    await generateSeedZip(zipPath, { useOsrm: false });
    await ingestGtfsZipToSqlite(zipPath, transitDbPath, {
      bbox: RMR_BBOX,
      sourceLabel: 'widget-ui-test-seed',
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
    useWidgetConfigStore.getState().reset();
    await userExecutor.execAsync(
      'DELETE FROM user_favorite_stops; DELETE FROM user_favorite_routes; DELETE FROM user_preferences;'
    );
    await favoritesRepo.setPreference(ONBOARDING_COMPLETED_PREF_KEY, ONBOARDING_COMPLETED_VALUE);
  });

  afterAll(async () => {
    await transitExecutor.closeAsync();
    await userExecutor.closeAsync();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('configura paradas favoritas no WidgetConfigScreen, exibe Estimado · Tabela e salva/sincroniza offline', async () => {
    await favoritesRepo.toggleFavoriteStop('TI_RIO_DOCE');
    await favoritesRepo.toggleFavoriteStop('BRT_DERBY');
    await favoritesRepo.toggleFavoriteRoute('R2920');

    const syncPayloadMock = jest.fn(async () => undefined);
    const schedulePeriodicMock = jest.fn(async () => undefined);
    const widgetBridge: FavoritesWidgetBridge = {
      syncPayload: syncPayloadMock,
      requestRefresh: jest.fn(async () => undefined),
      schedulePeriodicUpdates: schedulePeriodicMock,
    };
    const onSaved = jest.fn();

    const screen = await render(
      <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
        <WidgetConfigScreen
          transitRepo={transitRepo}
          favoritesRepo={favoritesRepo}
          widgetBridge={widgetBridge}
          nowProvider={fixedNow}
          onSaved={onSaved}
        />
      </SafeAreaProvider>
    );

    const stop0 = await screen.findByTestId('widget-config-stop-0');
    expect(screen.getByTestId('widget-preview-source-badge')).toHaveTextContent(
      'Estimado · Tabela'
    );

    await fireEvent.press(stop0);
    await waitFor(() => {
      expect(useWidgetConfigStore.getState().config.selectedStopIds).toHaveLength(1);
    });

    await fireEvent.press(screen.getByTestId('widget-config-save'));

    await waitFor(() => {
      expect(screen.getByTestId('widget-config-saved-notice')).toBeTruthy();
    });

    const persisted = await loadWidgetConfig(favoritesRepo);
    expect(persisted.selectedStopIds).toHaveLength(1);
    expect(syncPayloadMock).toHaveBeenCalledTimes(1);
    expect(schedulePeriodicMock).toHaveBeenCalledTimes(1);
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it('abre StopBottomSheet via deep link de parada e Modo Foco via deep link de foco no MainMapScreen', async () => {
    const syncPayloadMock = jest.fn(async () => undefined);
    const widgetBridge: FavoritesWidgetBridge = {
      syncPayload: syncPayloadMock,
      requestRefresh: jest.fn(async () => undefined),
      schedulePeriodicUpdates: jest.fn(async () => undefined),
    };
    const onOpenWidgetConfig = jest.fn();

    const stopTarget = parseWidgetDeepLink('busaormr:///?action=stop&stopId=TI_RIO_DOCE');
    const screen = await render(
      <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
        <MainMapScreen
          transitRepo={transitRepo}
          favoritesRepo={favoritesRepo}
          liveTrackingBridge={noopLiveBridge}
          scooterProvider={disabledScooterProvider}
          widgetBridge={widgetBridge}
          deepLinkTarget={stopTarget}
          onOpenWidgetConfig={onOpenWidgetConfig}
          nowProvider={fixedNow}
        />
      </SafeAreaProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('stop-sheet-title')).toHaveTextContent('TI Rio Doce');
    });

    // Fecha parada, abre Favoritos e confirma acesso à tela de configuração do widget
    await fireEvent.press(screen.getByTestId('stop-sheet-close-button'));
    await fireEvent.press(await screen.findByTestId('quick-favorites-button'));
    await fireEvent.press(await screen.findByTestId('open-widget-config-button'));
    expect(onOpenWidgetConfig).toHaveBeenCalledTimes(1);

    // Simula deep link de foco para a linha 2920
    const focusTarget = parseWidgetDeepLink(
      'busaormr:///?action=focus&stopId=TI_RIO_DOCE&routeId=R2920&directionId=0'
    );
    await screen.rerender(
      <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
        <MainMapScreen
          transitRepo={transitRepo}
          favoritesRepo={favoritesRepo}
          liveTrackingBridge={noopLiveBridge}
          scooterProvider={disabledScooterProvider}
          widgetBridge={widgetBridge}
          deepLinkTarget={focusTarget}
          onOpenWidgetConfig={onOpenWidgetConfig}
          nowProvider={fixedNow}
        />
      </SafeAreaProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('focus-hud')).toBeTruthy();
    });
    expect(screen.getByTestId('focus-hud-line-badge')).toHaveTextContent('2920');
  });
});
