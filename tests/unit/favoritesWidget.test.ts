import type { AndroidConfig } from 'expo/config-plugins';

import type { Arrival, Stop } from '@/domain/models/transit';
import {
  buildFavoritesWidgetPayload,
  computeWidgetArrivalEtaSeconds,
  formatWidgetEtaLabel,
  normalizeWidgetConfig,
  parseWidgetConfigJson,
  serializeWidgetConfig,
} from '@/domain/widget/buildWidgetPayload';
import {
  buildFocusWidgetDeepLink,
  buildStopWidgetDeepLink,
  buildWidgetConfigDeepLink,
  getWidgetDeepLinkKey,
  parseWidgetDeepLink,
  parseWidgetRouteParams,
} from '@/domain/widget/deepLinks';
import { WIDGET_SOURCE_LABEL } from '@/domain/widget/types';

import withFavoritesWidget, {
  configureWidgetAppBuildGradle,
  configureWidgetMainApplication,
  configureWidgetManifest,
  WIDGET_RECEIVER_NAME,
  WIDGET_REFRESH_ACTION,
  WORK_MANAGER_DEPENDENCY,
} from '../../plugins/withFavoritesWidget';

function makeStop(stopId: string, stopName: string, stopCategory: Stop['stopCategory'] = 'stop'): Stop {
  return {
    stopId,
    stopCode: stopId,
    stopName,
    stopLat: -8.05,
    stopLon: -34.89,
    locationType: stopCategory === 'ti' ? 1 : 0,
    parentStation: null,
    stopCategory,
  };
}

function makeArrival(overrides: Partial<Arrival> & { tripId: string; routeId: string; routeShortName: string; arrivalSeconds: number }): Arrival {
  return {
    routeLongName: `Linha ${overrides.routeShortName}`,
    tripHeadsign: 'Centro',
    directionId: 0,
    shapeId: `SH_${overrides.routeShortName}`,
    stopId: 'STOP_1',
    stopSequence: 1,
    departureSeconds: overrides.arrivalSeconds,
    scheduledTime: '10:00',
    etaSeconds: 300,
    serviceDateStr: '20261207',
    isPostMidnightService: false,
    ...overrides,
  };
}

describe('Widget de tela inicial — domínio puro (T13)', () => {
  describe('buildFavoritesWidgetPayload', () => {
    it('retorna fallback vazio com selo Estimado · Tabela quando não há favoritos', () => {
      // 10:15 America/Recife === 13:15Z
      const now = new Date('2026-12-07T13:15:00.000Z');
      const payload = buildFavoritesWidgetPayload({
        now,
        favoriteStopIds: [],
        favoriteRouteIds: [],
        stopArrivals: [],
      });

      expect(payload.isEmpty).toBe(true);
      expect(payload.emptyReason).toBe('no_favorites');
      expect(payload.sourceLabel).toBe(WIDGET_SOURCE_LABEL);
      expect(payload.updatedTimeLabel).toBe('10:15');
      expect(payload.blocks).toEqual([]);
      expect(payload.configureDeepLink).toBe('busaormr:///widget-config');
    });

    it('ordena próximas partidas por ETA, limita a 2 paradas × 3 partidas e prioriza linhas favoritas em empate', () => {
      // 10:00 America/Recife = 36000s (13:00Z)
      const now = new Date('2026-12-07T13:00:00.000Z');
      const s1 = makeStop('TI_RIO_DOCE', 'TI Rio Doce', 'ti');
      const s2 = makeStop('BRT_DERBY', 'Estação BRT Derby', 'brt');
      const s3 = makeStop('STOP_EXTRA', 'Parada Extra', 'stop');

      const payload = buildFavoritesWidgetPayload({
        now,
        favoriteStopIds: [s1.stopId, s2.stopId, s3.stopId],
        favoriteRouteIds: ['R2920'],
        stopArrivals: [
          {
            stop: s1,
            arrivals: [
              makeArrival({ tripId: 'T4', routeId: 'R100', routeShortName: '100', arrivalSeconds: 37200, stopId: s1.stopId }),
              makeArrival({ tripId: 'T2', routeId: 'R200', routeShortName: '200', arrivalSeconds: 36300, stopId: s1.stopId }),
              makeArrival({ tripId: 'T1', routeId: 'R2920', routeShortName: '2920', arrivalSeconds: 36300, stopId: s1.stopId }),
              makeArrival({ tripId: 'T3', routeId: 'R300', routeShortName: '300', arrivalSeconds: 36600, stopId: s1.stopId }),
              makeArrival({ tripId: 'T_OLD', routeId: 'R999', routeShortName: '999', arrivalSeconds: 35000, stopId: s1.stopId }),
            ],
          },
          {
            stop: s2,
            arrivals: [
              makeArrival({ tripId: 'B1', routeId: 'R1981', routeShortName: '1981', arrivalSeconds: 36180, stopId: s2.stopId }),
            ],
          },
          {
            stop: s3,
            arrivals: [
              makeArrival({ tripId: 'E1', routeId: 'R800', routeShortName: '800', arrivalSeconds: 36100, stopId: s3.stopId }),
            ],
          },
        ],
      });

      expect(payload.isEmpty).toBe(false);
      expect(payload.sourceLabel).toBe('Estimado · Tabela');
      expect(payload.blocks).toHaveLength(2);
      expect(payload.blocks.map((b) => b.stopId)).toEqual(['TI_RIO_DOCE', 'BRT_DERBY']);

      const firstBlockDeps = payload.blocks[0]!.departures;
      expect(firstBlockDeps).toHaveLength(3);
      // Empate em 36300s (5 min): favorita R2920 vem antes de R200
      expect(firstBlockDeps.map((d) => d.routeShortName)).toEqual(['2920', '200', '300']);
      expect(firstBlockDeps[0]!.etaLabel).toBe('5 min');
      expect(firstBlockDeps[0]!.scheduledTime).toBe('10:05');
      expect(firstBlockDeps[0]!.focusDeepLink).toContain('action=focus');
      expect(firstBlockDeps[0]!.focusDeepLink).toContain('stopId=TI_RIO_DOCE');
      expect(firstBlockDeps[0]!.focusDeepLink).toContain('routeId=R2920');
      expect(payload.blocks[0]!.stopDeepLink).toBe('busaormr:///?action=stop&stopId=TI_RIO_DOCE');
    });

    it('calcula corretamente horários pós-meia-noite (>= 24:00:00) no fuso America/Recife', () => {
      // 2026-12-08 00:10 America/Recife === 2026-12-08T03:10:00Z
      // Carryover do dia 20261207 -> effectiveSeconds = 87000 (24:10:00)
      const postMidnightNow = new Date('2026-12-08T03:10:00.000Z');
      expect(computeWidgetArrivalEtaSeconds(87300, true, postMidnightNow)).toBe(300); // 24:15 - 24:10 = 5 min
      expect(computeWidgetArrivalEtaSeconds(87900, false, postMidnightNow)).toBe(900); // 24:25 - 24:10 = 15 min

      // 2026-12-07 23:50 America/Recife === 2026-12-08T02:50:00Z (85800s)
      const beforeMidnightNow = new Date('2026-12-08T02:50:00.000Z');
      expect(computeWidgetArrivalEtaSeconds(87300, false, beforeMidnightNow)).toBe(1500); // 24:15 - 23:50 = 25 min

      const s1 = makeStop('TI_RIO_DOCE', 'TI Rio Doce', 'ti');
      const payload = buildFavoritesWidgetPayload({
        now: postMidnightNow,
        favoriteStopIds: [s1.stopId],
        favoriteRouteIds: [],
        stopArrivals: [
          {
            stop: s1,
            arrivals: [
              makeArrival({
                tripId: 'NIGHT_2',
                routeId: 'R2920',
                routeShortName: '2920',
                arrivalSeconds: 87900, // 24:25:00
                serviceDateStr: '20261207',
                isPostMidnightService: true,
                stopId: s1.stopId,
              }),
              makeArrival({
                tripId: 'NIGHT_1',
                routeId: 'R2920',
                routeShortName: '2920',
                arrivalSeconds: 87300, // 24:15:00
                serviceDateStr: '20261207',
                isPostMidnightService: true,
                stopId: s1.stopId,
              }),
            ],
          },
        ],
      });

      expect(payload.updatedTimeLabel).toBe('00:10');
      const deps = payload.blocks[0]!.departures;
      expect(deps.map((d) => d.scheduledTime)).toEqual(['00:15', '00:25']);
      expect(deps.map((d) => d.etaLabel)).toEqual(['5 min', '15 min']);
      expect(deps[0]!.isPostMidnightService).toBe(true);
    });

    it('usa fallback de paradas derivadas quando existem apenas linhas favoritas', () => {
      const now = new Date('2026-12-07T13:00:00.000Z');
      const s1 = makeStop('TI_CDU', 'TI CDU', 'ti');
      const payload = buildFavoritesWidgetPayload({
        now,
        favoriteStopIds: [],
        favoriteRouteIds: ['R2920'],
        stopArrivals: [
          {
            stop: s1,
            fromRouteFallback: true,
            arrivals: [
              makeArrival({ tripId: 'T1', routeId: 'R2920', routeShortName: '2920', arrivalSeconds: 36300, stopId: s1.stopId }),
              makeArrival({ tripId: 'T2', routeId: 'R999', routeShortName: '999', arrivalSeconds: 36100, stopId: s1.stopId }),
            ],
          },
        ],
      });

      expect(payload.isEmpty).toBe(false);
      expect(payload.blocks[0]!.departures.map((d) => d.routeShortName)).toEqual(['2920']);
    });

    it('formata ETAs corretamente e normaliza/persiste config defensivamente', () => {
      expect(formatWidgetEtaLabel(0)).toBe('Agora');
      expect(formatWidgetEtaLabel(45)).toBe('Agora');
      expect(formatWidgetEtaLabel(300)).toBe('5 min');
      expect(formatWidgetEtaLabel(3900)).toBe('1h05');

      expect(
        normalizeWidgetConfig({
          selectedStopIds: ['A', 'A', 'B', 'C', ''],
          onlyFavoriteRoutes: true,
          selectedRouteIds: ['R1', 'R2', 'R3'],
        })
      ).toEqual({
        selectedStopIds: ['A', 'B'],
        onlyFavoriteRoutes: true,
        selectedRouteIds: ['R1', 'R2'],
      });

      expect(parseWidgetConfigJson('{invalido')).toEqual({
        selectedStopIds: [],
        onlyFavoriteRoutes: false,
        selectedRouteIds: [],
      });

      const raw = serializeWidgetConfig({
        selectedStopIds: ['TI_RIO_DOCE'],
        onlyFavoriteRoutes: true,
        selectedRouteIds: ['R2920'],
      });
      expect(parseWidgetConfigJson(raw)).toEqual({
        selectedStopIds: ['TI_RIO_DOCE'],
        onlyFavoriteRoutes: true,
        selectedRouteIds: ['R2920'],
      });
    });
  });

  describe('deepLinks', () => {
    it('gera e interpreta deep links de parada, foco e configuração', () => {
      const stopUrl = buildStopWidgetDeepLink('TI_RIO_DOCE', 'R2920', 0);
      expect(parseWidgetDeepLink(stopUrl)).toEqual({
        kind: 'stop',
        stopId: 'TI_RIO_DOCE',
        routeId: 'R2920',
        directionId: 0,
      });

      const focusUrl = buildFocusWidgetDeepLink({
        stopId: 'BRT_DERBY',
        routeId: 'R1981',
        directionId: 1,
        tripId: 'TRIP_42',
      });
      expect(parseWidgetDeepLink(focusUrl)).toEqual({
        kind: 'focus',
        stopId: 'BRT_DERBY',
        routeId: 'R1981',
        directionId: 1,
        tripId: 'TRIP_42',
      });

      const configUrl = buildWidgetConfigDeepLink();
      expect(parseWidgetDeepLink(configUrl)).toEqual({ kind: 'widget-config' });
      expect(parseWidgetDeepLink('busaormr://widget-config')).toEqual({ kind: 'widget-config' });
      expect(parseWidgetDeepLink('busaormr://stop?stopId=TI_CDU')).toEqual({
        kind: 'stop',
        stopId: 'TI_CDU',
        routeId: null,
        directionId: null,
      });
      expect(parseWidgetDeepLink('https://example.com/?action=stop&stopId=TI_CDU')).toBeNull();
      expect(parseWidgetDeepLink('not-a-url')).toBeNull();

      expect(
        parseWidgetRouteParams({ action: ['focus'], stopId: 'TI_RIO_DOCE', routeId: 'R2920', directionId: '1' })
      ).toEqual({
        kind: 'focus',
        stopId: 'TI_RIO_DOCE',
        routeId: 'R2920',
        directionId: 1,
        tripId: null,
      });
      expect(getWidgetDeepLinkKey({ kind: 'stop', stopId: 'TI_RIO_DOCE' })).toContain('TI_RIO_DOCE');
    });
  });

  describe('plugins/withFavoritesWidget', () => {
    it('configura manifest, build.gradle (WorkManager) e MainApplication de forma idempotente', () => {
      const manifest: AndroidConfig.Manifest.AndroidManifest['manifest'] = {
        $: { 'xmlns:android': 'http://schemas.android.com/apk/res/android' },
        queries: [],
        application: [{ $: { 'android:name': '.MainApplication' } }],
      };

      configureWidgetManifest(manifest);
      const firstManifest = JSON.stringify(manifest);
      const receivers = manifest.application?.[0]?.receiver ?? [];
      expect(receivers).toHaveLength(1);
      expect(receivers[0]?.$?.['android:name']).toBe(WIDGET_RECEIVER_NAME);
      expect(receivers[0]?.['intent-filter']?.[0]?.action?.map((a) => a.$['android:name'])).toEqual([
        'android.appwidget.action.APPWIDGET_UPDATE',
        WIDGET_REFRESH_ACTION,
      ]);

      configureWidgetManifest(manifest);
      expect(JSON.stringify(manifest)).toBe(firstManifest);

      const gradle = 'dependencies {\n    implementation("com.facebook.react:react-android")\n}';
      const patchedGradle = configureWidgetAppBuildGradle(gradle);
      expect(patchedGradle).toContain(WORK_MANAGER_DEPENDENCY);
      expect(configureWidgetAppBuildGradle(patchedGradle)).toBe(patchedGradle);

      const mainApp = `import com.facebook.react.PackageList\nPackageList(this).packages.apply {\n}`;
      const patchedMainApp = configureWidgetMainApplication(mainApp);
      expect(patchedMainApp).toContain('import com.livebusrmr.app.widget.FavoritesWidgetPackage');
      expect(patchedMainApp).toContain('add(FavoritesWidgetPackage())');
      expect(configureWidgetMainApplication(patchedMainApp)).toBe(patchedMainApp);

      const pluginConfig = withFavoritesWidget({
        name: 'Busão RMR',
        slug: 'busao-rmr',
      }) as { mods?: { android?: Record<string, unknown> } };
      expect(pluginConfig.mods?.android?.manifest).toBeDefined();
      expect(pluginConfig.mods?.android?.appBuildGradle).toBeDefined();
      expect(pluginConfig.mods?.android?.mainApplication).toBeDefined();
      expect(pluginConfig.mods?.android?.dangerous).toBeDefined();
    });
  });
});
