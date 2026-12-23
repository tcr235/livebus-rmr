import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import React from 'react';
import { BackHandler, Keyboard } from 'react-native';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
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
import { RouteResultsSheet } from '@/components/RouteResultsSheet';
import type { PlannedItinerary } from '@/domain/routing/types';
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

describe('Fluxo Integrado de UI (RNTL + Zustand + SQLite Real + Mock MapLibre)', () => {
  let tempDir: string;
  let transitExecutor: NodeSqliteExecutor;
  let userExecutor: NodeSqliteExecutor;
  let transitRepo: TransitRepository;
  let favoritesRepo: FavoritesRepository;
  let offlineGeocoder: HybridGeocodingProvider;
  let offlineWalkProvider: OsrmFootWalkingRouteProvider;
  let offlineBikeRouteProvider: OsrmBikeRouteProvider;
  let mockBikePeProvider: BikePeProvider;
  let disabledScooterProvider: ScooterProvider;
  let noopLiveBridge: LiveTrackingBridge;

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
    mockBikePeProvider = {
      getStations: async () => ({
        isOfflineCache: false,
        lastUpdated: 1_700_000_000_000,
        stations: [
          {
            id: 'BK_TEST_1',
            name: 'Estação Praça do Derby',
            lat: -8.0545,
            lon: -34.8989,
            freeBikes: 5,
            emptySlots: 7,
            address: 'Praça do Derby, Recife',
            lastUpdated: 1_700_000_000_000,
            isRealtime: true,
          },
        ],
      }),
    };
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

  it('valida estado inicial limpo, busca TI, filtra/favorita linha, ativa Modo Foco com selo Estimado e sai limpando estado', async () => {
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
    expect(screen.getByTestId('stop-report-problem-button')).toBeTruthy();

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
    expect(screen.getByTestId('focus-route-casing')).toBeTruthy();
    expect(screen.getByTestId('focus-route-arrows')).toBeTruthy();
    expect(screen.getByTestId('focus-buses-source')).toBeTruthy();
    expect(screen.getByTestId('focus-hud-progress')).toBeTruthy();

    const focusState = useFocusTrackingStore.getState();
    expect(focusState.activeSelection?.routeShortName).toBe('2920');
    expect(focusState.trackedBuses.length).toBeGreaterThanOrEqual(1);
    expect(focusState.trackedBuses.length).toBeLessThanOrEqual(2);
    expect(
      screen.getByTestId(`focus-bus-marker-${focusState.trackedBuses[0]!.tripId}`)
    ).toBeTruthy();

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
          liveTrackingBridge={noopLiveBridge}
          scooterProvider={disabledScooterProvider}
          nowProvider={fixedNow}
        />
      </SafeAreaProvider>
    );

    await waitFor(() => {
      expect(screen.queryByTestId('db-loading-overlay')).toBeNull();
    });

    const tiBrtInitial = await screen.findByTestId('ti-brt-source');
    const regularSourceInitial = await screen.findByTestId('regular-stops-source');
    // Zoom inicial 12 (< 13.5): nenhuma parada, TI ou BRT deve aparecer antes de ampliar
    expect(tiBrtInitial.props.data.features).toHaveLength(0);
    expect(regularSourceInitial.props.data.features).toHaveLength(0);

    // Aproxima o zoom para 13.8 no Tacaruna (>= 13.5) -> carrega Estação BRT Tacaruna
    await fireEvent(screen.getByTestId('maplibre-map'), 'regionDidChange', {
      nativeEvent: {
        center: [-34.8712, -8.0372],
        zoom: 13.8,
        bounds: [-34.878, -8.043, -34.864, -8.031],
      },
    });

    await waitFor(
      () => {
        expect(screen.getByTestId('ti-brt-source').props.data.features.length).toBeGreaterThan(0);
      },
      { timeout: 2000 }
    );

    await fireEvent.press(screen.getByTestId('ti-brt-source'), {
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

    // Aproxima o zoom para 13.8 no Derby (>= 13.5) e aguarda debounce (~250ms) carregar paradas comuns do viewport
    await fireEvent(screen.getByTestId('maplibre-map'), 'regionDidChange', {
      nativeEvent: {
        center: [-34.8989, -8.0545],
        zoom: 13.8,
        bounds: [-34.905, -8.06, -34.892, -8.048],
      },
    });

    await waitFor(
      () => {
        const updatedRegular = screen.getByTestId('regular-stops-source');
        expect(updatedRegular.props.data.features.length).toBeGreaterThan(0);
      },
      { timeout: 2000 }
    );

    const loadedIds = (
      screen.getByTestId('regular-stops-source').props.data.features as {
        properties: { stopId: string };
      }[]
    ).map((f) => f.properties.stopId);
    expect(loadedIds).toContain('STOP_DERBY_PRACA');
    expect(loadedIds).not.toContain('STOP_CASA_CAIADA');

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

  it('lista sentidos Ida e Volta ao buscar linha e abre horários filtrados ao tocar parada da rota', async () => {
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

    await fireEvent.changeText(screen.getByTestId('search-input'), '2920');

    const dir0 = await screen.findByTestId('search-result-direction-0');
    const dir1 = await screen.findByTestId('search-result-direction-1');
    expect(dir0).toHaveTextContent('Ida');
    expect(dir1).toHaveTextContent('Volta');
    expect(screen.getByTestId('search-result-1')).toHaveTextContent(/Sentido: TI CDU → TI Rio Doce/);

    // Seleciona Volta (retorno ao terminal)
    await fireEvent.press(screen.getByTestId('search-result-1'));

    await waitFor(() => {
      expect(screen.getByTestId('route-preview-banner')).toBeTruthy();
      expect(screen.getByTestId('preview-route-source')).toBeTruthy();
      expect(screen.getByTestId('preview-route-stops-source')).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId('preview-route-stops-source'), {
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

    const card = await screen.findByTestId('arrival-card-2920');
    expect(card).toHaveTextContent(/Sentido TI Rio Doce/);
  });

  it('planeja rota ponto a ponto com filtro de caminhada, badge de integração e mapa multi-trecho', async () => {
    const screen = await render(
      <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
        <MainMapScreen
          transitRepo={transitRepo}
          favoritesRepo={favoritesRepo}
          geocodingProvider={offlineGeocoder}
          walkingRouteProvider={offlineWalkProvider}
          bikeRouteProvider={offlineBikeRouteProvider}
          bikePeProvider={mockBikePeProvider}
          scooterProvider={disabledScooterProvider}
          liveTrackingBridge={noopLiveBridge}
          nowProvider={fixedNow}
        />
      </SafeAreaProvider>
    );

    await waitFor(() => {
      expect(screen.queryByTestId('db-loading-overlay')).toBeNull();
    });

    await fireEvent.press(screen.getByTestId('open-route-planner-button'));
    expect(await screen.findByTestId('route-planner-panel')).toBeTruthy();

    // Confirma padrão inicial "Sem limite" (maxWalkKm === null)
    expect(screen.getByTestId('max-walk-chip-none')).toBeTruthy();
    expect(useRoutePlannerStore.getState().maxWalkKm).toBeNull();

    // Seleciona origem conhecida ("TI Rio Doce") e destino ("Boa Viagem")
    await fireEvent.changeText(screen.getByTestId('planner-origin-input'), 'TI Rio Doce');
    const originSugg = await screen.findByTestId('planner-suggestion-0', {}, { timeout: 2500 });
    await fireEvent.press(originSugg);

    await fireEvent.changeText(screen.getByTestId('planner-destination-input'), 'Boa Viagem');
    const destSugg = await screen.findByTestId('planner-suggestion-0', {}, { timeout: 2500 });
    await fireEvent.press(destSugg);

    // Aguarda cards sugeridos com badge de tarifa/integração
    const card0 = await screen.findByTestId('itinerary-card-0', {}, { timeout: 4000 });
    expect(card0).toBeTruthy();
    const fareBadge0 = screen.getByTestId('itinerary-fare-badge-0');
    expect(fareBadge0).toHaveTextContent(/passagem/i);

    // Seleciona chip de 2 km, depois toca novamente nele para desmarcar (volta a null / Sem limite)
    await fireEvent.press(screen.getByTestId('planner-single-fare-toggle'));
    await fireEvent.press(screen.getByTestId('max-walk-chip-2'));
    expect(useRoutePlannerStore.getState().maxWalkKm).toBe(2);

    await fireEvent.press(screen.getByTestId('max-walk-chip-2'));
    expect(useRoutePlannerStore.getState().maxWalkKm).toBeNull();

    await waitFor(() => {
      expect(screen.getByTestId('itinerary-card-0')).toBeTruthy();
    });

    // Abre detalhe da rota -> desenha trechos de ônibus no mapa
    await fireEvent.press(screen.getByTestId('itinerary-card-0'));

    await waitFor(() => {
      expect(screen.getByTestId('itinerary-detail-view')).toBeTruthy();
      expect(screen.getByTestId('itinerary-bus-source')).toBeTruthy();
      expect(screen.getByTestId('itinerary-bus-casing')).toBeTruthy();
      expect(screen.getByTestId('itinerary-bus-arrows')).toBeTruthy();
      expect(screen.getByTestId('itinerary-points-source')).toBeTruthy();
    });

    // Fecha a rota e limpa o mapa
    await fireEvent.press(screen.getByTestId('itinerary-close-button'));

    await waitFor(() => {
      expect(screen.queryByTestId('itinerary-detail-view')).toBeNull();
      expect(screen.queryByTestId('itinerary-bus-source')).toBeNull();
      expect(screen.getByTestId('search-input')).toBeTruthy();
    });
  });

  it('suporta busca com número aproximado na via, seleção por pin no mapa e filtro por categoria', async () => {
    const customGeocoder = new HybridGeocodingProvider(transitRepo, {
      fetchFn: (async (url: string) => {
        if (url.includes('photon.komoot.io/api/') && url.includes('822')) {
          return { ok: true, json: async () => ({ features: [] }) };
        }
        if (url.includes('nominatim.openstreetmap.org/search')) {
          return { ok: true, json: async () => [] };
        }
        if (url.includes('photon.komoot.io/api/')) {
          return {
            ok: true,
            json: async () => ({
              features: [
                {
                  geometry: { coordinates: [-34.8415, -7.9942] },
                  properties: {
                    osm_id: 901,
                    street: 'Rua Pereira Simões',
                    district: 'Bairro Novo',
                    city: 'Olinda',
                  },
                },
              ],
            }),
          };
        }
        if (url.includes('photon.komoot.io/reverse')) {
          if (url.includes('lat=-7.96')) {
            return {
              ok: true,
              json: async () => ({
                features: [
                  {
                    properties: {
                      street: 'Av. Tiradentes',
                      housenumber: '100',
                      district: 'Rio Doce',
                      city: 'Olinda',
                    },
                  },
                ],
              }),
            };
          }
          return {
            ok: true,
            json: async () => ({
              features: [
                {
                  properties: {
                    street: 'Av. Conselheiro Aguiar',
                    housenumber: '1500',
                    district: 'Boa Viagem',
                    city: 'Recife',
                  },
                },
              ],
            }),
          };
        }
        throw new Error('offline');
      }) as unknown as typeof fetch,
    });

    const screen = await render(
      <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
        <MainMapScreen
          transitRepo={transitRepo}
          favoritesRepo={favoritesRepo}
          geocodingProvider={customGeocoder}
          walkingRouteProvider={offlineWalkProvider}
          bikeRouteProvider={offlineBikeRouteProvider}
          bikePeProvider={mockBikePeProvider}
          scooterProvider={disabledScooterProvider}
          liveTrackingBridge={noopLiveBridge}
          nowProvider={fixedNow}
        />
      </SafeAreaProvider>
    );

    await waitFor(() => {
      expect(screen.queryByTestId('db-loading-overlay')).toBeNull();
    });

    await fireEvent.press(screen.getByTestId('open-route-planner-button'));
    expect(await screen.findByTestId('route-planner-panel')).toBeTruthy();

    // 1. Digita endereço com número sem housenumber no OSM -> exibe badge aproximado
    await fireEvent.changeText(
      screen.getByTestId('planner-destination-input'),
      'Rua Pereira Simões, 822'
    );
    expect(
      await screen.findByTestId('planner-suggestion-approx-0', {}, { timeout: 2500 })
    ).toHaveTextContent(/Número aproximado na via/i);
    expect(screen.getByTestId('planner-pick-from-map-option')).toBeTruthy();

    // 2. Seleciona Origem no mapa com arraste + reverseGeocode + confirmação
    await fireEvent.press(screen.getByTestId('planner-pick-origin-map-button'));
    expect(await screen.findByTestId('map-pin-picker-overlay')).toBeTruthy();
    expect(screen.getByTestId('map-pin-picker-title')).toHaveTextContent('Definir origem no mapa');

    await fireEvent(screen.getByTestId('maplibre-map'), 'regionWillChange', {
      nativeEvent: { userInteraction: true },
    });
    expect(screen.getByTestId('map-pin-picker-address')).toHaveTextContent(/Solte o mapa/i);

    await fireEvent(screen.getByTestId('maplibre-map'), 'regionDidChange', {
      nativeEvent: {
        center: [-34.85103, -7.96072],
        zoom: 16,
        bounds: [-34.855, -7.965, -34.847, -7.956],
      },
    });

    await waitFor(
      () => {
        expect(screen.getByTestId('map-pin-picker-address')).toHaveTextContent(
          /Av\. Tiradentes, 100/
        );
      },
      { timeout: 2500 }
    );
    await fireEvent.press(screen.getByTestId('map-pin-confirm-button'));
    expect(useRoutePlannerStore.getState().origin?.label).toBe('Av. Tiradentes, 100');

    // 3. Seleciona Destino no mapa (Boa Viagem) e dispara o cálculo automático
    await fireEvent.press(await screen.findByTestId('planner-pick-destination-map-button'));
    expect(await screen.findByTestId('map-pin-picker-title')).toHaveTextContent(
      'Definir destino no mapa'
    );

    await fireEvent(screen.getByTestId('maplibre-map'), 'regionDidChange', {
      nativeEvent: {
        center: [-34.8992, -8.1205],
        zoom: 16,
        bounds: [-34.904, -8.125, -34.894, -8.116],
      },
    });

    await waitFor(
      () => {
        expect(screen.getByTestId('map-pin-picker-address')).toHaveTextContent(
          /Av\. Conselheiro Aguiar, 1500/
        );
      },
      { timeout: 2500 }
    );
    await fireEvent.press(screen.getByTestId('map-pin-confirm-button'));

    // 4. Verifica seção de categorias e chips rápidos
    await waitFor(
      () => {
        expect(screen.getByTestId('highlighted-routes-section')).toBeTruthy();
        expect(screen.getByTestId('category-badge-fastest')).toBeTruthy();
      },
      { timeout: 4000 }
    );

    await fireEvent.press(screen.getByTestId('category-filter-least_walking'));
    expect(screen.getByTestId('itinerary-card-0')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('category-filter-all'));
    expect(screen.getByTestId('highlighted-routes-section')).toBeTruthy();
  });

  it('fecha busca principal via BackHandler, keyboardDidHide, search-back-button e backdrop; autocomplete exibe POI sem submit', async () => {
    const backHandlers: (() => boolean | null | undefined)[] = [];
    const keyboardHideHandlers: (() => void)[] = [];

    const backSpy = jest.spyOn(BackHandler, 'addEventListener').mockImplementation((event, cb) => {
      if (event === 'hardwareBackPress') {
        backHandlers.push(() => cb({} as never));
      }
      return { remove: jest.fn() };
    });
    const kbSpy = jest.spyOn(Keyboard, 'addListener').mockImplementation((event, cb) => {
      if (event === 'keyboardDidHide') {
        keyboardHideHandlers.push(cb as () => void);
      }
      return { remove: jest.fn() } as unknown as ReturnType<typeof Keyboard.addListener>;
    });

    const poiGeocoder = new HybridGeocodingProvider(transitRepo, {
      fetchFn: (async (url: string) => {
        if (url.includes('photon.komoot.io/api/')) {
          return {
            ok: true,
            json: async () => ({
              features: [
                {
                  geometry: { coordinates: [-34.9044, -8.1189] },
                  properties: {
                    osm_id: 700,
                    name: 'Shopping Recife',
                    street: 'Rua Padre Carapuceiro',
                    housenumber: '777',
                    district: 'Boa Viagem',
                    city: 'Recife',
                  },
                },
              ],
            }),
          };
        }
        return { ok: true, json: async () => [] };
      }) as unknown as typeof fetch,
    });

    try {
      const screen = await render(
        <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
          <MainMapScreen
            transitRepo={transitRepo}
            favoritesRepo={favoritesRepo}
            geocodingProvider={poiGeocoder}
            walkingRouteProvider={offlineWalkProvider}
            bikeRouteProvider={offlineBikeRouteProvider}
            bikePeProvider={mockBikePeProvider}
            scooterProvider={disabledScooterProvider}
            liveTrackingBridge={noopLiveBridge}
            nowProvider={fixedNow}
          />
        </SafeAreaProvider>
      );

      await waitFor(() => {
        expect(screen.queryByTestId('db-loading-overlay')).toBeNull();
      });

      // 1. Foca busca vazia -> search-back-button e backdrop ficam visíveis; keyboardDidHide fecha em 1 toque
      await fireEvent(screen.getByTestId('search-input'), 'focus');
      await waitFor(() => {
        expect(screen.getByTestId('search-back-button')).toBeTruthy();
        expect(screen.getByTestId('search-backdrop')).toBeTruthy();
      });

      const latestKbHide = keyboardHideHandlers[keyboardHideHandlers.length - 1]!;
      await act(async () => {
        latestKbHide();
      });
      await waitFor(() => {
        expect(useMapStore.getState().isSearchOpen).toBe(false);
      });

      // 2. Busca com texto -> botão Voltar hardware (BackHandler) fecha painel sem fechar app
      await fireEvent.changeText(screen.getByTestId('search-input'), '2920');
      await waitFor(() => {
        expect(screen.getByTestId('search-results-list')).toBeTruthy();
      });
      const latestBack = backHandlers[backHandlers.length - 1]!;
      let handled: boolean | null | undefined = false;
      await act(async () => {
        handled = latestBack();
      });
      expect(handled).toBe(true);
      await waitFor(() => {
        expect(screen.queryByTestId('search-results-list')).toBeNull();
      });

      // 3. Tocar no botão seta voltar (search-back-button) e no backdrop fecha busca
      await fireEvent(screen.getByTestId('search-input'), 'focus');
      await waitFor(() => expect(screen.getByTestId('search-back-button')).toBeTruthy());
      await fireEvent.press(screen.getByTestId('search-back-button'));
      await waitFor(() => expect(useMapStore.getState().isSearchOpen).toBe(false));

      await fireEvent(screen.getByTestId('search-input'), 'focus');
      await waitFor(() => expect(screen.getByTestId('search-backdrop')).toBeTruthy());
      await fireEvent.press(screen.getByTestId('search-backdrop'));
      await waitFor(() => expect(useMapStore.getState().isSearchOpen).toBe(false));

      // 4. Autocomplete de POI no Planejador sem submeter teclado exibe título do local + rua no subtítulo
      await fireEvent.press(screen.getByTestId('open-route-planner-button'));
      const plannerDestInput = await screen.findByTestId('planner-destination-input');
      await fireEvent.changeText(plannerDestInput, 'Shopping Recife');

      const poiSugg = await screen.findByTestId('planner-suggestion-0', {}, { timeout: 2500 });
      expect(poiSugg).toHaveTextContent(/Shopping Recife/);
      expect(poiSugg).toHaveTextContent(/Rua Padre Carapuceiro, 777/);
      await fireEvent.press(poiSugg);
      expect(screen.getByTestId('planner-destination-input').props.value).toBe('Shopping Recife');
    } finally {
      backSpy.mockRestore();
      kbSpy.mockRestore();
    }
  });

  it('controla camadas de micromobilidade, abre estação Bike PE, renderiza Bônus Ônibus+Bike e aciona Live Tracking Widget/PiP', async () => {
    let pipCb: ((inPip: boolean) => void) | null = null;
    const startMock = jest.fn(async () => undefined);
    const updateMock = jest.fn(async () => undefined);
    const stopMock = jest.fn(async () => undefined);
    const setPipAutoMock = jest.fn(async () => undefined);

    const spyLiveBridge: LiveTrackingBridge = {
      requestNotificationPermission: async () => true,
      start: startMock,
      update: updateMock,
      stop: stopMock,
      setPipAutoEnter: setPipAutoMock,
      subscribePipModeChange: (cb) => {
        pipCb = cb;
        return () => {
          pipCb = null;
        };
      },
      subscribeStopAction: () => () => undefined,
    };

    const screen = await render(
      <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
        <MainMapScreen
          transitRepo={transitRepo}
          favoritesRepo={favoritesRepo}
          geocodingProvider={offlineGeocoder}
          walkingRouteProvider={offlineWalkProvider}
          bikeRouteProvider={offlineBikeRouteProvider}
          bikePeProvider={mockBikePeProvider}
          scooterProvider={disabledScooterProvider}
          liveTrackingBridge={spyLiveBridge}
          nowProvider={fixedNow}
        />
      </SafeAreaProvider>
    );

    await waitFor(() => {
      expect(screen.queryByTestId('db-loading-overlay')).toBeNull();
    });

    // 1. Abre painel de camadas -> liga Bike PE e Ciclovias, verifica Patinetes desabilitado
    await fireEvent.press(screen.getByTestId('map-layers-button'));
    expect(await screen.findByTestId('map-layers-panel')).toBeTruthy();
    expect(screen.getByTestId('layer-toggle-scooters')).toHaveTextContent(/Sem API pública ativa/i);

    await fireEvent.press(screen.getByTestId('layer-toggle-bikeStations'));
    await fireEvent.press(screen.getByTestId('layer-toggle-cyclingNetwork'));
    await fireEvent.press(screen.getByTestId('map-layers-close-button'));

    await waitFor(() => {
      expect(screen.getByTestId('cycling-network-source')).toBeTruthy();
      expect(screen.getByTestId('bike-stations-source')).toBeTruthy();
    });

    // Zoom inicial 12.0 (< 13.0): estações Bike PE permanecem ocultas até ampliar
    expect(screen.getByTestId('bike-stations-source').props.data.features).toHaveLength(0);

    // Amplia para zoom 14.2 centrado no Derby -> estação Bike PE do viewport aparece
    await fireEvent(screen.getByTestId('maplibre-map'), 'regionDidChange', {
      nativeEvent: {
        center: [-34.8989, -8.0545],
        zoom: 14.2,
        bounds: [-34.905, -8.06, -34.892, -8.048],
      },
    });

    await waitFor(
      () => {
        expect(screen.getByTestId('bike-stations-source').props.data.features).toHaveLength(1);
      },
      { timeout: 2000 }
    );

    // Toca em estação Bike PE no mapa -> abre BikeStationSheet e traça rota
    await fireEvent.press(screen.getByTestId('bike-stations-source'), {
      nativeEvent: {
        features: [
          {
            type: 'Feature',
            properties: { stationId: 'BK_TEST_1' },
            geometry: { type: 'Point', coordinates: [-34.8989, -8.0545] },
          },
        ],
      },
    });
    expect(await screen.findByTestId('bike-station-sheet')).toBeTruthy();
    expect(screen.getByTestId('bike-station-title')).toHaveTextContent('Estação Praça do Derby');
    expect(screen.getByTestId('bike-station-free-bikes')).toHaveTextContent('5');
    await fireEvent.press(screen.getByTestId('bike-station-route-button'));
    expect(await screen.findByTestId('route-planner-panel')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('planner-close-button'));

    // 2. Modo Foco aciona Live Tracking Widget (start + setPipAutoEnter + LiveTrackingPipView + stop)
    await fireEvent.changeText(screen.getByTestId('search-input'), 'TI Rio Doce');
    await fireEvent.press(await screen.findByTestId('search-result-0'));
    await fireEvent.press(await screen.findByTestId('track-bus-button-2920'));

    await waitFor(() => {
      expect(screen.getByTestId('focus-hud')).toBeTruthy();
      expect(startMock).toHaveBeenCalledTimes(1);
      expect(setPipAutoMock).toHaveBeenLastCalledWith(true);
      // Malha cicloviária perde ênfase (0.25) quando o Modo Foco está ativo
      expect(screen.getByTestId('cycling-ciclovia-line').props.paint['line-opacity']).toBe(0.25);
    });

    // Entra em Picture-in-Picture -> renderiza LiveTrackingPipView compacto
    await act(async () => {
      pipCb?.(true);
    });
    expect(await screen.findByTestId('live-tracking-pip-view')).toBeTruthy();
    expect(screen.getByTestId('pip-line-badge')).toHaveTextContent('2920');
    expect(screen.queryByTestId('map-canvas')).toBeNull();

    // Sai do PiP e sai do Modo Foco -> encerra ForegroundService
    await act(async () => {
      pipCb?.(false);
    });
    await fireEvent.press(await screen.findByTestId('focus-exit-button'));
    await waitFor(() => {
      expect(stopMock).toHaveBeenCalled();
      expect(setPipAutoMock).toHaveBeenLastCalledWith(false);
    });
  });

  it('exibe seção Bônus · Ônibus + Bike e promove opção multimodal vencedora na RouteResultsSheet', async () => {
    const sampleStop = {
      stopId: 'S1',
      stopCode: null,
      stopName: 'TI Derby',
      stopLat: -8.05,
      stopLon: -34.89,
      locationType: 1,
      parentStation: null,
      stopCategory: 'ti' as const,
    };
    const busOption: PlannedItinerary = {
      id: 'bus-only-1',
      legs: [
        {
          kind: 'bus',
          routeId: 'R1',
          routeShortName: '101',
          routeLongName: 'Circular',
          tripId: 'T1',
          directionId: 0,
          directionTag: 'Ida',
          tripHeadsign: 'Centro',
          shapeId: null,
          boardStop: sampleStop,
          alightStop: sampleStop,
          boardSeconds: 36000,
          alightSeconds: 37800,
          boardTime: '10:00',
          alightTime: '10:30',
          durationSeconds: 1800,
          stopCount: 5,
          geometry: [],
        },
      ],
      totalDurationSeconds: 1800,
      totalWalkMeters: 400,
      totalWalkSeconds: 320,
      busCount: 1,
      transfersCount: 0,
      departureSeconds: 36000,
      arrivalSeconds: 37800,
      departureTime: '10:00',
      arrivalTime: '10:30',
      fareInfo: {
        kind: 'direct',
        fareCount: 1,
        isSingleFare: true,
        badgeLabel: '1 passagem · Direto',
        badgeTone: 'success',
        note: null,
      },
      scoreSeconds: 1800,
      highlights: [],
    };
    const bikeBonusOption: PlannedItinerary = {
      ...busOption,
      id: 'bike-bonus-2',
      totalDurationSeconds: 2100,
      totalWalkMeters: 450,
      scoreSeconds: 2100,
      isMultimodalBike: true,
      fareInfo: {
        kind: 'direct',
        fareCount: 1,
        isSingleFare: true,
        hasBikeRental: true,
        badgeLabel: '1 passagem + Bike PE',
        badgeTone: 'info',
        note: null,
      },
    };

    const sheet = await render(
      <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
        <RouteResultsSheet
          visible
          isPlanning={false}
          hasSearched
          maxWalkKm={null}
          itineraries={[busOption, bikeBonusOption]}
          selectedItinerary={null}
          error={null}
          onSelectItinerary={jest.fn()}
          onBackToList={jest.fn()}
          onIncreaseWalkLimit={jest.fn()}
          onCloseRoute={jest.fn()}
        />
      </SafeAreaProvider>
    );

    expect(sheet.getByTestId('category-filter-multimodal_bike')).toBeTruthy();
    expect(sheet.getByTestId('highlighted-routes-section')).toBeTruthy();
    expect(sheet.getByTestId('bonus-bike-routes-section')).toBeTruthy();
    expect(sheet.getByTestId('category-badge-multimodal_bike')).toBeTruthy();
  });

  it('abre modal Sobre, Fontes de Dados e Aviso Legal via QuickActions e fecha pelo botão e BackHandler', async () => {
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

      await fireEvent.press(screen.getByTestId('quick-about-button'));

      expect(await screen.findByTestId('about-legal-modal')).toBeTruthy();
      expect(screen.getByTestId('about-disclaimer-text')).toHaveTextContent(
        /independente/i
      );
      expect(screen.getByTestId('about-official-site-button')).toHaveTextContent(
        /granderecife\.pe\.gov\.br/
      );
      expect(screen.getByTestId('about-sources-section')).toHaveTextContent(/ODbL/);
      expect(screen.getByTestId('about-sources-section')).toHaveTextContent(/OpenFreeMap/);
      expect(screen.getByTestId('about-sources-section')).toHaveTextContent(
        /CityBikes \/ Bike PE/
      );
      expect(screen.getByTestId('about-db-version')).toHaveTextContent('2.0.0');

      await fireEvent.press(screen.getByTestId('about-modal-close-button'));
      await waitFor(() => {
        expect(screen.queryByTestId('about-legal-modal')).toBeNull();
      });

      // Reabre e fecha via BackHandler nativo do Android
      await fireEvent.press(screen.getByTestId('quick-about-button'));
      expect(await screen.findByTestId('about-legal-modal')).toBeTruthy();

      const latestBack = backHandlers[backHandlers.length - 1]!;
      let handled: boolean | null | undefined = false;
      await act(async () => {
        handled = latestBack();
      });
      expect(handled).toBe(true);
      await waitFor(() => {
        expect(screen.queryByTestId('about-legal-modal')).toBeNull();
      });
    } finally {
      backSpy.mockRestore();
    }
  });

  it('exibe onboarding de 2 passos no primeiro uso, persiste conclusão em rmr-user.db e não reaparece ao reabrir', async () => {
    await userExecutor.runAsync('DELETE FROM user_preferences WHERE key = ?', [
      ONBOARDING_COMPLETED_PREF_KEY,
    ]);
    useOnboardingStore.getState().reset();

    const firstRender = await render(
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
      expect(firstRender.queryByTestId('db-loading-overlay')).toBeNull();
    });

    expect(await firstRender.findByTestId('onboarding-modal')).toBeTruthy();
    expect(firstRender.getByTestId('onboarding-step-indicator')).toHaveTextContent(
      'Passo 1 de 2'
    );
    expect(firstRender.getByTestId('onboarding-step-title')).toHaveTextContent(
      'Horários oficiais offline'
    );

    await fireEvent.press(firstRender.getByTestId('onboarding-next-button'));
    expect(firstRender.getByTestId('onboarding-step-indicator')).toHaveTextContent(
      'Passo 2 de 2'
    );
    expect(
      firstRender.getByTestId('onboarding-highlight-smart-traffic-estimate')
    ).toHaveTextContent(/Estimado/);
    expect(
      firstRender.getByTestId('onboarding-highlight-live-widget-pip')
    ).toHaveTextContent(/Picture-in-Picture/);

    await fireEvent.press(firstRender.getByTestId('onboarding-back-button'));
    expect(firstRender.getByTestId('onboarding-step-indicator')).toHaveTextContent(
      'Passo 1 de 2'
    );

    await fireEvent.press(firstRender.getByTestId('onboarding-next-button'));
    await fireEvent.press(firstRender.getByTestId('onboarding-finish-button'));

    await waitFor(async () => {
      expect(firstRender.queryByTestId('onboarding-modal')).toBeNull();
      expect(
        await favoritesRepo.getPreference(ONBOARDING_COMPLETED_PREF_KEY)
      ).toBe(ONBOARDING_COMPLETED_VALUE);
    });

    await firstRender.unmount();

    // Simula reabertura do app mantendo o banco user.db intacto
    useMapStore.getState().reset();
    useFavoritesStore.getState().reset();
    useOnboardingStore.getState().reset();

    const secondRender = await render(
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
      expect(secondRender.queryByTestId('db-loading-overlay')).toBeNull();
      expect(useOnboardingStore.getState().hydrated).toBe(true);
    });

    expect(secondRender.queryByTestId('onboarding-modal')).toBeNull();
  });

  it('permite voltar do passo 2 para o 1 via BackHandler e concluir ao tocar em Pular', async () => {
    await userExecutor.runAsync('DELETE FROM user_preferences WHERE key = ?', [
      ONBOARDING_COMPLETED_PREF_KEY,
    ]);
    useOnboardingStore.getState().reset();

    const backHandlers: (() => boolean | null | undefined)[] = [];
    const backSpy = jest
      .spyOn(BackHandler, 'addEventListener')
      .mockImplementation((event, cb) => {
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

      expect(await screen.findByTestId('onboarding-modal')).toBeTruthy();
      await fireEvent.press(screen.getByTestId('onboarding-next-button'));
      expect(screen.getByTestId('onboarding-step-indicator')).toHaveTextContent(
        'Passo 2 de 2'
      );

      const latestBack = backHandlers[backHandlers.length - 1]!;
      let handled: boolean | null | undefined = false;
      await act(async () => {
        handled = latestBack();
      });
      expect(handled).toBe(true);
      expect(screen.getByTestId('onboarding-modal')).toBeTruthy();
      expect(screen.getByTestId('onboarding-step-indicator')).toHaveTextContent(
        'Passo 1 de 2'
      );

      await fireEvent.press(screen.getByTestId('onboarding-skip-button'));
      await waitFor(async () => {
        expect(screen.queryByTestId('onboarding-modal')).toBeNull();
        expect(
          await favoritesRepo.getPreference(ONBOARDING_COMPLETED_PREF_KEY)
        ).toBe(ONBOARDING_COMPLETED_VALUE);
      });
    } finally {
      backSpy.mockRestore();
    }
  });
});
