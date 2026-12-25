import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { MainMapScreen } from '@/components/MainMapScreen';
import { FavoritesRepository } from '@/data/db/favoritesRepository';
import { NodeSqliteExecutor } from '@/data/db/nodeSqliteAdapter';
import { RMR_BBOX } from '@/data/db/schema';
import { TransitRepository } from '@/data/db/transitRepository';
import type { LiveTrackingBridge } from '@/data/tracking/liveTrackingBridge';
import type { ScooterProvider } from '@/data/micromobility/scooterProvider';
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

describe('Ficha da Linha e filtro Passa por (RNTL + SQLite real)', () => {
  let tempDir: string;
  let transitExecutor: NodeSqliteExecutor;
  let userExecutor: NodeSqliteExecutor;
  let transitRepo: TransitRepository;
  let favoritesRepo: FavoritesRepository;
  let scooterProvider: ScooterProvider;
  let liveBridge: LiveTrackingBridge;

  const fixedNow = () => new Date('2026-12-07T13:15:00.000Z');

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'busao-rmr-line-ui-'));
    const zipPath = path.join(tempDir, 'seed.zip');
    const transitDbPath = path.join(tempDir, 'transit.db');
    await generateSeedZip(zipPath, { useOsrm: false });
    await ingestGtfsZipToSqlite(zipPath, transitDbPath, {
      bbox: RMR_BBOX,
      sourceLabel: 'line-ui-seed',
      enrichSparseShapes: false,
    });
    transitExecutor = new NodeSqliteExecutor(transitDbPath, { readonly: true });
    userExecutor = new NodeSqliteExecutor(path.join(tempDir, 'user.db'));
    transitRepo = new TransitRepository(transitExecutor);
    favoritesRepo = new FavoritesRepository(userExecutor);
    scooterProvider = { isConfigured: () => false, getScooters: async () => [] };
    liveBridge = {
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
    await favoritesRepo.setPreference(ONBOARDING_COMPLETED_PREF_KEY, ONBOARDING_COMPLETED_VALUE);
  });

  afterAll(async () => {
    await transitExecutor.closeAsync();
    await userExecutor.closeAsync();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  async function renderAndOpenRioDoce() {
    const screen = await render(
      <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
        <MainMapScreen
          transitRepo={transitRepo}
          favoritesRepo={favoritesRepo}
          liveTrackingBridge={liveBridge}
          scooterProvider={scooterProvider}
          nowProvider={fixedNow}
        />
      </SafeAreaProvider>
    );
    await waitFor(() => expect(screen.queryByTestId('db-loading-overlay')).toBeNull());
    await fireEvent.changeText(screen.getByTestId('search-input'), 'TI Rio Doce');
    await fireEvent.press(await screen.findByTestId('search-result-0'));
    await waitFor(() =>
      expect(screen.getByTestId('stop-sheet-title')).toHaveTextContent('TI Rio Doce')
    );
    return screen;
  }

  it('abre a ficha pelo código da linha, alterna Ida/Volta e tipo de dia', async () => {
    const screen = await renderAndOpenRioDoce();

    expect(screen.queryByTestId('line-details-sheet')).toBeNull();
    await fireEvent.press(await screen.findByTestId('line-details-open-2920'));

    expect(await screen.findByTestId('line-details-sheet')).toBeTruthy();
    expect(screen.getByTestId('line-details-badge')).toHaveTextContent('2920');
    await waitFor(() => expect(screen.getByTestId('line-headway-summary')).toBeTruthy());

    // Ida (padrão): começa no TI Rio Doce e destaca TI/BRT
    expect(screen.getByTestId('line-stop-item-0')).toHaveTextContent(/TI Rio Doce/);
    expect(screen.getByTestId('line-stop-item-7')).toHaveTextContent(/TI CDU/);
    expect(screen.getByTestId('line-stop-item-1')).toHaveTextContent(/TI/);
    expect(screen.getByTestId('line-stop-item-4')).toHaveTextContent(/Praça do Derby/);
    expect(screen.getByTestId('line-stop-item-4')).toHaveTextContent(/\+6 min · 30 min/);

    // Dia útil: a cada 12 min; último ônibus após 00:00 (>= 24h)
    expect(screen.getByTestId('line-headway-value-offPeak')).toHaveTextContent('a cada 12 min');
    expect(screen.getByTestId('line-first-bus')).toHaveTextContent('04:30');
    expect(screen.getByTestId('line-last-bus')).toHaveTextContent(/^(0[0-5]):\d\d$/);

    // Sábado: a cada 16 min
    await fireEvent.press(screen.getByTestId('line-details-day-chip-saturday'));
    expect(screen.getByTestId('line-headway-value-offPeak')).toHaveTextContent('a cada 16 min');
    expect(screen.queryByTestId('line-details-day-chip-today')).toBeNull();

    // Volta: ordem invertida
    await fireEvent.press(screen.getByTestId('line-direction-tab-1'));
    await waitFor(() =>
      expect(screen.getByTestId('line-stop-item-0')).toHaveTextContent(/TI CDU/)
    );
    expect(screen.getByTestId('line-stop-item-7')).toHaveTextContent(/TI Rio Doce/);

    await fireEvent.press(screen.getByTestId('line-details-close-button'));
    expect(screen.queryByTestId('line-details-sheet')).toBeNull();
  });

  it('abre a ficha pelo código da linha na busca', async () => {
    const screen = await render(
      <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
        <MainMapScreen
          transitRepo={transitRepo}
          favoritesRepo={favoritesRepo}
          liveTrackingBridge={liveBridge}
          scooterProvider={scooterProvider}
          nowProvider={fixedNow}
        />
      </SafeAreaProvider>
    );
    await waitFor(() => expect(screen.queryByTestId('db-loading-overlay')).toBeNull());
    await fireEvent.changeText(screen.getByTestId('search-input'), '1981');
    await fireEvent.press(await screen.findByTestId('search-result-line-details-0'));
    expect(await screen.findByTestId('line-details-sheet')).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('line-headway-summary')).toBeTruthy());
    expect(screen.getByTestId('line-details-badge')).toHaveTextContent('1981');
  });

  it('filtra linhas da parada por "Passa por..." e abre a ficha a partir do resultado', async () => {
    const screen = await renderAndOpenRioDoce();

    expect(screen.getByTestId('stop-pass-through-filter')).toBeTruthy();
    await screen.findByTestId('track-bus-button-2920');

    await fireEvent.press(screen.getByTestId('stop-pass-through-toggle'));
    await fireEvent.changeText(screen.getByTestId('pass-through-search-input'), 'Tacaruna');
    await fireEvent.press(await screen.findByTestId('pass-through-option-0'));

    const r1981 = await screen.findByTestId('pass-through-result-1981-0');
    const r1909 = await screen.findByTestId('pass-through-result-1909-0');
    expect(r1981).toHaveTextContent(/em 3 min/);
    expect(r1981).toHaveTextContent(/\~26 min/);
    expect(r1909).toHaveTextContent(/\~16 min/);
    expect(screen.queryByTestId('pass-through-result-2920-0')).toBeNull();
    // Chegadas comuns ficam ocultas enquanto o filtro está ativo
    expect(screen.queryByTestId('track-bus-button-2920')).toBeNull();

    await fireEvent.press(r1981);
    expect(await screen.findByTestId('line-details-badge')).toHaveTextContent('1981');
    await fireEvent.press(screen.getByTestId('line-details-close-button'));

    // Limpar o filtro restaura as próximas chegadas
    await fireEvent.press(screen.getByTestId('pass-through-clear-button'));
    expect(await screen.findByTestId('track-bus-button-2920')).toBeTruthy();
    expect(screen.queryByTestId('pass-through-result-1981-0')).toBeNull();
  });

  it('informa quando nenhuma linha atende o destino escolhido', async () => {
    const screen = await renderAndOpenRioDoce();
    await fireEvent.press(screen.getByTestId('stop-pass-through-toggle'));
    await fireEvent.changeText(screen.getByTestId('pass-through-search-input'), 'zzzz-inexistente');
    expect(await screen.findByTestId('pass-through-options-empty')).toBeTruthy();
  });
});
