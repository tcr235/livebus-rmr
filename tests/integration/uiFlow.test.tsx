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
import { useFavoritesStore } from '@/store/favoritesStore';
import { useFocusTrackingStore } from '@/store/focusTrackingStore';
import { useMapStore } from '@/store/mapStore';

import { ingestGtfsZipToSqlite } from '../../scripts/gtfs-ingest-lib';
import { generateSeedZip } from '../../scripts/gtfs-seed-dev';

const INITIAL_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 24, left: 0, right: 0, bottom: 16 },
};

describe('Fluxo Integrado de UI (RNTL + Zustand + SQLite Real + Mock MapLibre)', () => {
  let tempDir: string;
  let transitExecutor: NodeSqliteExecutor;
  let userExecutor: NodeSqliteExecutor;
  let transitRepo: TransitRepository;
  let favoritesRepo: FavoritesRepository;

  // Segunda-feira 10:15 America/Recife === 13:15Z (horário com várias viagens ativas em curso)
  const fixedNow = () => new Date('2026-12-07T13:15:00.000Z');

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'busao-rmr-ui-'));
    const zipPath = path.join(tempDir, 'seed.zip');
    const transitDbPath = path.join(tempDir, 'transit.db');
    const userDbPath = path.join(tempDir, 'user.db');

    await generateSeedZip(zipPath, { useOsrm: false });
    await ingestGtfsZipToSqlite(zipPath, transitDbPath, {
      bbox: RMR_BBOX,
      sourceLabel: 'ui-test-seed',
      enrichSparseShapes: false,
    });

    transitExecutor = new NodeSqliteExecutor(transitDbPath, { readonly: true });
    userExecutor = new NodeSqliteExecutor(userDbPath);
    transitRepo = new TransitRepository(transitExecutor);
    favoritesRepo = new FavoritesRepository(userExecutor);
    await favoritesRepo.initUserSchema();
  });

  beforeEach(async () => {
    useMapStore.getState().reset();
    useFavoritesStore.getState().reset();
    useFocusTrackingStore.getState().stopTracking();
    await userExecutor.execAsync('DELETE FROM user_favorite_stops; DELETE FROM user_favorite_routes;');
  });

  afterAll(async () => {
    await transitExecutor.closeAsync();
    await userExecutor.closeAsync();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('valida estado inicial limpo, busca TI, filtra/favorita linha, ativa Modo Foco com selo Estimado e sai limpando estado', async () => {
    const screen = await render(
      <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
        <MainMapScreen
          transitRepo={transitRepo}
          favoritesRepo={favoritesRepo}
          nowProvider={fixedNow}
        />
      </SafeAreaProvider>
    );

    // 1. Aguarda carregamento do banco e confirma mapa limpo (sem ônibus)
    await waitFor(() => {
      expect(screen.queryByTestId('db-loading-overlay')).toBeNull();
    });

    expect(screen.queryByTestId('focus-hud')).toBeNull();
    expect(screen.queryByTestId('focus-buses-source')).toBeNull();
    expect(screen.queryByTestId('focus-route-source')).toBeNull();
    expect(useFocusTrackingStore.getState().activeSelection).toBeNull();

    // 2. Busca "TI Rio Doce" e seleciona o primeiro resultado
    const searchInput = screen.getByTestId('search-input');
    await fireEvent.changeText(searchInput, 'TI Rio Doce');

    const firstResult = await screen.findByTestId('search-result-0');
    await fireEvent.press(firstResult);

    await waitFor(() => {
      expect(screen.getByTestId('stop-sheet-title')).toHaveTextContent('TI Rio Doce');
    });
    expect(screen.getByTestId('stop-sheet-category-badge')).toHaveTextContent('TI');

    // Aguarda card de chegada da linha 2920
    const trackBtn2920 = await screen.findByTestId('track-bus-button-2920');
    expect(trackBtn2920).toBeTruthy();

    // 3. Filtra linha 2920 via chip e abre/fecha grade completa do dia
    await fireEvent.press(screen.getByTestId('line-filter-chip-2920'));
    await fireEvent.press(screen.getByTestId('full-schedule-toggle'));
    await waitFor(() => {
      expect(screen.getByTestId('full-schedule-grid')).toBeTruthy();
    });
    await fireEvent.press(screen.getByTestId('full-schedule-toggle'));

    // Favorita linha 2920 e confirma persistência no SQLite real
    const favBtn2920 = await screen.findByTestId('line-favorite-button-2920');
    await fireEvent.press(favBtn2920);
    await waitFor(async () => {
      expect(await favoritesRepo.getFavoriteRouteIds()).toEqual(['R2920']);
    });

    // Ativa filtro "Apenas favoritas" e confirma que 2920 permanece visível
    await fireEvent.press(screen.getByTestId('line-filter-favorites-toggle'));
    expect(await screen.findByTestId('arrival-card-2920')).toBeTruthy();

    // 4. Ativa acompanhamento do ônibus (Modo Foco)
    await fireEvent.press(await screen.findByTestId('track-bus-button-2920'));

    await waitFor(() => {
      expect(screen.getByTestId('focus-hud')).toBeTruthy();
    });

    expect(screen.getByTestId('focus-hud-line-badge')).toHaveTextContent('2920');
    expect(screen.getByTestId('focus-hud-source-badge')).toHaveTextContent(/Estimado/);
    expect(screen.getByTestId('bottom-sheet-container').props.accessibilityState.expanded).toBe(false);
    expect(screen.getByTestId('focus-route-source')).toBeTruthy();
    expect(screen.getByTestId('focus-buses-source')).toBeTruthy();

    const focusState = useFocusTrackingStore.getState();
    expect(focusState.activeSelection?.routeShortName).toBe('2920');
    expect(focusState.trackedBuses.length).toBeGreaterThanOrEqual(1);
    expect(focusState.trackedBuses.length).toBeLessThanOrEqual(2);

    // 5. Sai do Modo Foco e confirma limpeza completa do mapa e store
    await fireEvent.press(screen.getByTestId('focus-exit-button'));

    await waitFor(() => {
      expect(screen.queryByTestId('focus-hud')).toBeNull();
    });

    expect(screen.queryByTestId('focus-route-source')).toBeNull();
    expect(screen.queryByTestId('focus-buses-source')).toBeNull();
    expect(useFocusTrackingStore.getState().activeSelection).toBeNull();
    expect(useFocusTrackingStore.getState().trackedBuses).toEqual([]);
    expect(useFocusTrackingStore.getState().activeShape).toEqual([]);
  });

  it('permite abrir parada ao tocar nas fontes MapLibre ti-brt-source e regular-stops-source', async () => {
    const screen = await render(
      <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
        <MainMapScreen
          transitRepo={transitRepo}
          favoritesRepo={favoritesRepo}
          nowProvider={fixedNow}
        />
      </SafeAreaProvider>
    );

    await waitFor(() => {
      expect(screen.queryByTestId('db-loading-overlay')).toBeNull();
    });

    const tiBrtSource = await screen.findByTestId('ti-brt-source');
    await fireEvent.press(tiBrtSource, {
      nativeEvent: {
        features: [
          {
            type: 'Feature',
            properties: { stopId: 'BRT_TACARUNA' },
            geometry: { type: 'Point', coordinates: [-34.8712, -8.0372] },
          },
        ],
      },
    });

    await waitFor(() => {
      expect(screen.getByTestId('stop-sheet-title')).toHaveTextContent('Estação BRT Tacaruna');
    });
    expect(screen.getByTestId('stop-sheet-category-badge')).toHaveTextContent('BRT');

    const regularStopsSource = await screen.findByTestId('regular-stops-source');
    await fireEvent.press(regularStopsSource, {
      nativeEvent: {
        features: [
          {
            type: 'Feature',
            properties: { stopId: 'STOP_DERBY_PRACA' },
            geometry: { type: 'Point', coordinates: [-34.8989, -8.0545] },
          },
        ],
      },
    });

    await waitFor(() => {
      expect(screen.getByTestId('stop-sheet-title')).toHaveTextContent('Praça do Derby');
    });
    expect(screen.getByTestId('stop-sheet-category-badge')).toHaveTextContent('Parada');
  });
});
