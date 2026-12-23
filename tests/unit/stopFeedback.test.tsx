import React from 'react';
import { Linking, StyleSheet } from 'react-native';
import * as Haptics from 'expo-haptics';
import * as ReactNative from 'react-native';
import { fireEvent, render } from '@testing-library/react-native';

import { StopBottomSheet } from '@/components/StopBottomSheet';
import {
  buildStopFeedbackMailto,
  buildStopFeedbackUrl,
  DEFAULT_FEEDBACK_EMAIL,
} from '@/components/stopSheet/stopFeedback';
import type { Arrival, Route, Stop } from '@/domain/models/transit';
import { darkTheme, lightTheme, touchTargetMin } from '@/theme/tokens';

const mockExpoConfigHolder: {
  expoConfig: {
    name?: string;
    version?: string;
    extra?: Record<string, unknown>;
  } | null;
} = {
  expoConfig: {
    name: 'Busão RMR',
    version: '1.0.0',
    extra: {
      dbVersion: '2.7.0',
    },
  },
};

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    get expoConfig() {
      return mockExpoConfigHolder.expoConfig;
    },
  },
}));

const EMOJI_REGEX = /\p{Extended_Pictographic}/u;

const SAMPLE_STOP: Stop = {
  stopId: 'TI_RIO_DOCE',
  stopCode: '160101',
  stopName: 'TI Rio Doce',
  stopLat: -7.9592,
  stopLon: -34.8415,
  locationType: 1,
  stopCategory: 'ti',
};

const SAMPLE_ROUTES: Route[] = [
  {
    routeId: 'R2920',
    routeShortName: '2920',
    routeLongName: 'TI Rio Doce / TI CDU',
    routeType: 3,
    routeColor: null,
    routeTextColor: null,
  },
];

const SAMPLE_ARRIVALS: Arrival[] = [
  {
    tripId: 'T1',
    routeId: 'R2920',
    routeShortName: '2920',
    routeLongName: 'TI Rio Doce / TI CDU',
    tripHeadsign: 'TI CDU',
    directionId: 0,
    shapeId: 'SH1',
    stopId: 'TI_RIO_DOCE',
    stopSequence: 1,
    arrivalSeconds: 36900,
    departureSeconds: 36900,
    scheduledTime: '10:15',
    etaSeconds: 300,
    serviceDateStr: '20261207',
    isPostMidnightService: false,
  },
];

function renderStopSheet(
  overrides: Partial<React.ComponentProps<typeof StopBottomSheet>> = {}
) {
  return render(
    <StopBottomSheet
      stop={SAMPLE_STOP}
      routes={SAMPLE_ROUTES}
      arrivals={SAMPLE_ARRIVALS}
      fullSchedule={[]}
      isLoading={false}
      isFocusModeActive={false}
      isFavoriteStop={false}
      favoriteRouteIds={[]}
      selectedRouteId={null}
      onlyFavorites={false}
      showFullSchedule={false}
      onSelectRoute={jest.fn()}
      onToggleOnlyFavorites={jest.fn()}
      onToggleFullSchedule={jest.fn()}
      onToggleFavoriteStop={jest.fn()}
      onToggleFavoriteRoute={jest.fn()}
      onTrackBus={jest.fn()}
      onClose={jest.fn()}
      {...overrides}
    />
  );
}

describe('stopFeedback', () => {
  const originalFeedbackUrl = process.env.EXPO_PUBLIC_FEEDBACK_URL;

  beforeEach(() => {
    delete process.env.EXPO_PUBLIC_FEEDBACK_URL;
  });

  afterEach(() => {
    if (originalFeedbackUrl === undefined) {
      delete process.env.EXPO_PUBLIC_FEEDBACK_URL;
    } else {
      process.env.EXPO_PUBLIC_FEEDBACK_URL = originalFeedbackUrl;
    }
  });

  it('gera mailto pré-preenchido com stop_id, nome da parada, dbVersion, stopCode e linha usando %20', () => {
    const mailto = buildStopFeedbackMailto({
      stopId: 'TI_RIO_DOCE',
      stopName: 'TI Rio Doce',
      stopCode: '160101',
      dbVersion: '2.7.0',
      routeShortName: '2920',
    });

    expect(DEFAULT_FEEDBACK_EMAIL).toBe('thiagoconterocha@gmail.com');
    expect(mailto.startsWith('mailto:thiagoconterocha@gmail.com?subject=')).toBe(true);
    expect(mailto).not.toContain('+');

    const [, query = ''] = mailto.split('?');
    const params = query.split('&').reduce<Record<string, string>>((acc, pair) => {
      const [key = '', value = ''] = pair.split('=');
      if (key) {
        acc[key] = decodeURIComponent(value);
      }
      return acc;
    }, {});

    expect(params.subject).toBe('[Busão RMR] Problema na parada TI Rio Doce (TI_RIO_DOCE)');
    expect(params.body).toContain('stop_id: TI_RIO_DOCE');
    expect(params.body).toContain('Parada: TI Rio Doce');
    expect(params.body).toContain('Código: 160101');
    expect(params.body).toContain('Linha filtrada: 2920');
    expect(params.body).toContain('dbVersion: 2.7.0');
    expect(params.body).toContain('Descrição do problema:');
  });

  it('usa mailto padrão quando EXPO_PUBLIC_FEEDBACK_URL não está configurado', () => {
    const url = buildStopFeedbackUrl({
      stopId: 'STOP_DERBY',
      stopName: 'Praça do Derby',
      dbVersion: '2.0.0',
    });

    expect(url.startsWith('mailto:thiagoconterocha@gmail.com?')).toBe(true);
    expect(decodeURIComponent(url)).toContain('stop_id: STOP_DERBY');
    expect(decodeURIComponent(url)).toContain('Parada: Praça do Derby');
    expect(decodeURIComponent(url)).toContain('dbVersion: 2.0.0');
  });

  it('preserva query params existentes em URL HTTPS e adiciona stop_id, stop_name, db_version, stop_code e route', () => {
    process.env.EXPO_PUBLIC_FEEDBACK_URL =
      'https://github.com/exemplo/busao-rmr/issues/new?template=stop.yml';

    const url = buildStopFeedbackUrl({
      stopId: 'TI_RIO_DOCE',
      stopName: 'TI Rio Doce',
      stopCode: '160101',
      dbVersion: '2.7.0',
      routeShortName: '2920',
    });

    const parsed = new URL(url);
    expect(parsed.origin).toBe('https://github.com');
    expect(parsed.pathname).toBe('/exemplo/busao-rmr/issues/new');
    expect(parsed.searchParams.get('template')).toBe('stop.yml');
    expect(parsed.searchParams.get('stop_id')).toBe('TI_RIO_DOCE');
    expect(parsed.searchParams.get('stop_name')).toBe('TI Rio Doce');
    expect(parsed.searchParams.get('db_version')).toBe('2.7.0');
    expect(parsed.searchParams.get('stop_code')).toBe('160101');
    expect(parsed.searchParams.get('route')).toBe('2920');
  });

  it('usa destinatário customizado quando EXPO_PUBLIC_FEEDBACK_URL começa com mailto:', () => {
    process.env.EXPO_PUBLIC_FEEDBACK_URL = 'mailto:suporte@exemplo.com';

    const url = buildStopFeedbackUrl({
      stopId: 'BRT_TACARUNA',
      stopName: 'Estação BRT Tacaruna',
      dbVersion: '3.0.0',
    });

    expect(url.startsWith('mailto:suporte@exemplo.com?subject=')).toBe(true);
    expect(url).not.toContain('+');
    expect(decodeURIComponent(url)).toContain('stop_id: BRT_TACARUNA');
    expect(decodeURIComponent(url)).toContain('dbVersion: 3.0.0');
  });

  it('faz fallback seguro para mailto padrão em URL inválida ou esquema inseguro', () => {
    expect(
      buildStopFeedbackUrl(
        { stopId: 'S1', stopName: 'Parada 1', dbVersion: '2.0.0' },
        { feedbackUrl: 'javascript:alert(1)' }
      ).startsWith(`mailto:${DEFAULT_FEEDBACK_EMAIL}?`)
    ).toBe(true);

    expect(
      buildStopFeedbackUrl(
        { stopId: 'S1', stopName: 'Parada 1', dbVersion: '2.0.0' },
        { feedbackUrl: 'nao-e-uma-url-valida' }
      ).startsWith(`mailto:${DEFAULT_FEEDBACK_EMAIL}?`)
    ).toBe(true);
  });
});

describe('StopBottomSheet — Reportar problema na parada/horário', () => {
  const originalFeedbackUrl = process.env.EXPO_PUBLIC_FEEDBACK_URL;
  let colorSchemeSpy: jest.SpyInstance;
  let openUrlSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    delete process.env.EXPO_PUBLIC_FEEDBACK_URL;
    mockExpoConfigHolder.expoConfig = {
      name: 'Busão RMR',
      version: '1.0.0',
      extra: {
        dbVersion: '2.7.0',
      },
    };
    colorSchemeSpy = jest
      .spyOn(ReactNative, 'useColorScheme')
      .mockReturnValue('light');
    openUrlSpy = jest
      .spyOn(Linking, 'openURL')
      .mockImplementation(async () => undefined);
  });

  afterEach(() => {
    colorSchemeSpy.mockRestore();
    openUrlSpy.mockRestore();
    if (originalFeedbackUrl === undefined) {
      delete process.env.EXPO_PUBLIC_FEEDBACK_URL;
    } else {
      process.env.EXPO_PUBLIC_FEEDBACK_URL = originalFeedbackUrl;
    }
  });

  it('exibe botão discreto com texto esperado, minHeight >= 48 e sem emojis', async () => {
    const screen = await renderStopSheet();

    const button = screen.getByTestId('stop-report-problem-button');
    expect(button).toHaveTextContent('Reportar problema na parada/horário');

    const buttonStyle = StyleSheet.flatten(
      typeof button.props.style === 'function'
        ? button.props.style({ pressed: false })
        : button.props.style
    );
    expect(buttonStyle.minHeight).toBeGreaterThanOrEqual(touchTargetMin);

    const renderedText = screen.toJSON() ? JSON.stringify(screen.toJSON()) : '';
    expect(EMOJI_REGEX.test(renderedText)).toBe(false);
  });

  it('dispara haptic leve e abre mailto com stop_id, nome da parada e extra.dbVersion quando EXPO_PUBLIC_FEEDBACK_URL está vazio', async () => {
    const screen = await renderStopSheet();

    await fireEvent.press(screen.getByTestId('stop-report-problem-button'));

    expect(Haptics.impactAsync).toHaveBeenCalledWith(Haptics.ImpactFeedbackStyle.Light);
    expect(openUrlSpy).toHaveBeenCalledTimes(1);

    const calledUrl = openUrlSpy.mock.calls[0]?.[0] as string;
    expect(calledUrl.startsWith('mailto:thiagoconterocha@gmail.com?')).toBe(true);
    expect(calledUrl).not.toContain('+');
    expect(decodeURIComponent(calledUrl)).toContain('stop_id: TI_RIO_DOCE');
    expect(decodeURIComponent(calledUrl)).toContain('Parada: TI Rio Doce');
    expect(decodeURIComponent(calledUrl)).toContain('dbVersion: 2.7.0');
  });

  it('abre EXPO_PUBLIC_FEEDBACK_URL HTTPS com stop_id, stop_name, db_version e linha filtrada', async () => {
    process.env.EXPO_PUBLIC_FEEDBACK_URL = 'https://feedback.exemplo.com/form';

    const screen = await renderStopSheet({ selectedRouteId: 'R2920' });

    await fireEvent.press(screen.getByTestId('stop-report-problem-button'));

    expect(openUrlSpy).toHaveBeenCalledTimes(1);
    const parsed = new URL(openUrlSpy.mock.calls[0]?.[0] as string);
    expect(parsed.origin).toBe('https://feedback.exemplo.com');
    expect(parsed.pathname).toBe('/form');
    expect(parsed.searchParams.get('stop_id')).toBe('TI_RIO_DOCE');
    expect(parsed.searchParams.get('stop_name')).toBe('TI Rio Doce');
    expect(parsed.searchParams.get('db_version')).toBe('2.7.0');
    expect(parsed.searchParams.get('route')).toBe('2920');
  });

  it('permite sobrescrever dbVersion via prop e trata rejeição de Linking.openURL sem lançar erro', async () => {
    openUrlSpy.mockRejectedValueOnce(new Error('Sem app de e-mail'));

    const screen = await renderStopSheet({ dbVersion: '9.1.0' });

    await fireEvent.press(screen.getByTestId('stop-report-problem-button'));

    expect(openUrlSpy).toHaveBeenCalledTimes(1);
    const calledUrl = openUrlSpy.mock.calls[0]?.[0] as string;
    expect(decodeURIComponent(calledUrl)).toContain('dbVersion: 9.1.0');
  });

  it('aplica tokens de tema claro e escuro conforme useColorScheme', async () => {
    colorSchemeSpy.mockReturnValue('light');
    const lightScreen = await renderStopSheet();
    const lightTextStyle = StyleSheet.flatten(
      lightScreen.getByText('Reportar problema na parada/horário').props.style
    );
    expect(lightTextStyle.color).toBe(lightTheme.surface.textSecondary);

    colorSchemeSpy.mockReturnValue('dark');
    const darkScreen = await renderStopSheet();
    const darkTextStyle = StyleSheet.flatten(
      darkScreen.getByText('Reportar problema na parada/horário').props.style
    );
    expect(darkTextStyle.color).toBe(darkTheme.surface.textSecondary);
  });
});
