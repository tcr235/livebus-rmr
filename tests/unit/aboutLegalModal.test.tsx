import React from 'react';
import { Linking, StyleSheet } from 'react-native';
import * as Haptics from 'expo-haptics';
import * as ReactNative from 'react-native';
import { fireEvent, render } from '@testing-library/react-native';

import {
  DEFAULT_APP_NAME,
  DEFAULT_APP_VERSION,
  DEFAULT_DB_VERSION,
  resolveAppMetadata,
} from '@/components/about/aboutData';
import { AboutLegalModal } from '@/components/AboutLegalModal';
import { darkTheme, lightTheme } from '@/theme/tokens';

const mockExpoConfigHolder: {
  expoConfig: {
    name?: string;
    version?: string;
    extra?: Record<string, unknown>;
  } | null;
} = {
  expoConfig: {
    name: 'Busão RMR',
    version: '1.2.3',
    extra: {
      dbVersion: '2.4.0',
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

jest.mock('react-native-safe-area-context', () => {
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  const actual = jest.requireActual<
    typeof import('react-native-safe-area-context')
  >('react-native-safe-area-context');
  const zeroInsets = { top: 0, right: 0, bottom: 0, left: 0 };
  return {
    ...actual,
    SafeAreaProvider: ({ children }: { children: React.ReactNode }) =>
      ReactActual.createElement(
        actual.SafeAreaInsetsContext.Provider,
        { value: zeroInsets },
        children
      ),
  };
});

const EMOJI_REGEX = /\p{Extended_Pictographic}/u;

describe('resolveAppMetadata', () => {
  it('resolve valores de extra.dbVersion string, numérico e fallbacks para ausente/vazio/null', () => {
    expect(
      resolveAppMetadata({
        name: 'Busão RMR',
        version: '1.5.0',
        extra: { dbVersion: '3.1.0' },
      })
    ).toEqual({
      appName: 'Busão RMR',
      appVersion: '1.5.0',
      dbVersion: '3.1.0',
    });

    expect(
      resolveAppMetadata({
        name: '  ',
        version: '',
        extra: { dbVersion: 42 },
      })
    ).toEqual({
      appName: DEFAULT_APP_NAME,
      appVersion: DEFAULT_APP_VERSION,
      dbVersion: '42',
    });

    expect(resolveAppMetadata({ extra: { dbVersion: '   ' } })).toEqual({
      appName: DEFAULT_APP_NAME,
      appVersion: DEFAULT_APP_VERSION,
      dbVersion: DEFAULT_DB_VERSION,
    });

    expect(resolveAppMetadata(null)).toEqual({
      appName: DEFAULT_APP_NAME,
      appVersion: DEFAULT_APP_VERSION,
      dbVersion: DEFAULT_DB_VERSION,
    });
  });
});

describe('AboutLegalModal', () => {
  let colorSchemeSpy: jest.SpyInstance;
  let openUrlSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    mockExpoConfigHolder.expoConfig = {
      name: 'Busão RMR',
      version: '1.2.3',
      extra: {
        dbVersion: '2.4.0',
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
  });

  it('não renderiza conteúdo quando visible=false', async () => {
    const screen = await render(
      <AboutLegalModal visible={false} onClose={jest.fn()} />
    );

    expect(screen.queryByTestId('about-legal-modal')).toBeNull();
  });

  it('exibe aviso independente, granderecife.pe.gov.br, atribuições ODbL/OpenFreeMap/CityBikes e extra.dbVersion sem emojis', async () => {
    const screen = await render(
      <AboutLegalModal visible onClose={jest.fn()} />
    );

    expect(screen.getByTestId('about-legal-modal')).toBeTruthy();
    expect(screen.getByTestId('about-modal-title')).toHaveTextContent(
      'Sobre, Fontes de Dados e Aviso Legal'
    );

    const disclaimer = screen.getByTestId('about-disclaimer-text');
    expect(disclaimer).toHaveTextContent(/independente/i);
    expect(disclaimer).toHaveTextContent(/Governo de Pernambuco/i);
    expect(disclaimer).toHaveTextContent(/Grande Recife/i);

    expect(screen.getByTestId('about-official-site-button')).toHaveTextContent(
      'granderecife.pe.gov.br'
    );

    const sources = screen.getByTestId('about-sources-section');
    expect(sources).toHaveTextContent(/Grande Recife/);
    expect(sources).toHaveTextContent(/OpenStreetMap/);
    expect(sources).toHaveTextContent(/ODbL/);
    expect(sources).toHaveTextContent(/OpenFreeMap/);
    expect(sources).toHaveTextContent(/CityBikes \/ Bike PE/);

    expect(screen.getByTestId('about-app-version')).toHaveTextContent(
      'Busão RMR 1.2.3'
    );
    expect(screen.getByTestId('about-db-version')).toHaveTextContent('2.4.0');

    const renderedText = screen.toJSON() ? JSON.stringify(screen.toJSON()) : '';
    expect(EMOJI_REGEX.test(renderedText)).toBe(false);
  });

  it('permite sobrescrever dbVersion e appVersion via props', async () => {
    const screen = await render(
      <AboutLegalModal
        visible
        onClose={jest.fn()}
        appVersion="9.9.9"
        dbVersion="5.0.1"
      />
    );

    expect(screen.getByTestId('about-app-version')).toHaveTextContent(
      'Busão RMR 9.9.9'
    );
    expect(screen.getByTestId('about-db-version')).toHaveTextContent('5.0.1');
  });

  it('abre links externos via Linking.openURL com haptic leve e trata falha sem lançar erro', async () => {
    const screen = await render(
      <AboutLegalModal visible onClose={jest.fn()} />
    );

    await fireEvent.press(screen.getByTestId('about-official-site-button'));
    expect(openUrlSpy).toHaveBeenCalledWith(
      'https://www.granderecife.pe.gov.br/'
    );

    await fireEvent.press(screen.getByTestId('about-link-grande-recife'));
    expect(openUrlSpy).toHaveBeenCalledWith(
      'https://www.granderecife.pe.gov.br/'
    );

    await fireEvent.press(screen.getByTestId('about-link-openstreetmap'));
    expect(openUrlSpy).toHaveBeenCalledWith(
      'https://www.openstreetmap.org/copyright'
    );

    await fireEvent.press(screen.getByTestId('about-link-openfreemap'));
    expect(openUrlSpy).toHaveBeenCalledWith('https://openfreemap.org/');

    await fireEvent.press(screen.getByTestId('about-link-citybikes'));
    expect(openUrlSpy).toHaveBeenCalledWith('https://citybik.es/');

    expect(Haptics.impactAsync).toHaveBeenCalledTimes(5);
    expect(Haptics.impactAsync).toHaveBeenCalledWith(
      Haptics.ImpactFeedbackStyle.Light
    );

    openUrlSpy.mockRejectedValueOnce(new Error('Falha ao abrir navegador'));
    await fireEvent.press(screen.getByTestId('about-link-openfreemap'));
    expect(openUrlSpy).toHaveBeenCalledTimes(6);
  });

  it('aciona onClose e haptic leve ao tocar no botão fechar', async () => {
    const onClose = jest.fn();
    const screen = await render(
      <AboutLegalModal visible onClose={onClose} />
    );

    await fireEvent.press(screen.getByTestId('about-modal-close-button'));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(Haptics.impactAsync).toHaveBeenCalledWith(
      Haptics.ImpactFeedbackStyle.Light
    );
  });

  it('aplica tokens de tema claro e escuro conforme useColorScheme', async () => {
    colorSchemeSpy.mockReturnValue('light');
    const lightScreen = await render(
      <AboutLegalModal visible onClose={jest.fn()} />
    );
    const lightStyle = StyleSheet.flatten(
      lightScreen.getByTestId('about-legal-modal').props.style
    );
    expect(lightStyle.backgroundColor).toBe(lightTheme.surface.background);

    colorSchemeSpy.mockReturnValue('dark');
    const darkScreen = await render(
      <AboutLegalModal visible onClose={jest.fn()} />
    );
    const darkStyle = StyleSheet.flatten(
      darkScreen.getByTestId('about-legal-modal').props.style
    );
    expect(darkStyle.backgroundColor).toBe(darkTheme.surface.background);
  });
});
