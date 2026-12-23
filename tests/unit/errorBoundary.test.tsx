import React from 'react';
import { StyleSheet, Text } from 'react-native';
import * as Haptics from 'expo-haptics';
import { fireEvent, render } from '@testing-library/react-native';
import * as ReactNative from 'react-native';

import RootLayout, { ErrorBoundary } from '@/app/_layout';
import { AppErrorBoundary } from '@/components/AppErrorBoundary';
import { darkTheme, lightTheme } from '@/theme/tokens';

let mockStackContent: () => React.ReactNode = () => null;

jest.mock('expo-router', () => ({
  Stack: () => mockStackContent(),
}));

jest.mock('expo-status-bar', () => ({
  StatusBar: () => null,
}));

jest.mock('react-native-safe-area-context', () => {
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  const actual = jest.requireActual<typeof import('react-native-safe-area-context')>(
    'react-native-safe-area-context'
  );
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

function FlakyChild({
  shouldThrow,
  message = 'Falha ao carregar rota',
}: {
  shouldThrow: boolean;
  message?: string;
}) {
  if (shouldThrow) {
    throw new Error(message);
  }
  return <Text testID="healthy-child">Conteúdo carregado</Text>;
}

describe('AppErrorBoundary e ErrorBoundary global', () => {
  let consoleErrorSpy: jest.SpyInstance;
  let colorSchemeSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    mockStackContent = () => <Text testID="stack-content">Mapa ativo</Text>;
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    colorSchemeSpy = jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue('light');
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
    colorSchemeSpy.mockRestore();
  });

  it('renderiza normalmente os filhos quando não há erro', async () => {
    const screen = await render(
      <AppErrorBoundary>
        <FlakyChild shouldThrow={false} />
      </AppErrorBoundary>
    );

    expect(screen.getByTestId('healthy-child')).toBeTruthy();
    expect(screen.getByText('Conteúdo carregado')).toBeTruthy();
    expect(screen.queryByTestId('error-boundary-screen')).toBeNull();
  });

  it('captura erro de renderização, aciona onError e exibe tela de recuperação sem emojis', async () => {
    const onError = jest.fn();

    const screen = await render(
      <AppErrorBoundary onError={onError}>
        <FlakyChild shouldThrow message="Falha ao ler banco GTFS" />
      </AppErrorBoundary>
    );

    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0]?.[0]).toBeInstanceOf(Error);
    expect((onError.mock.calls[0]?.[0] as Error).message).toBe('Falha ao ler banco GTFS');

    const title = screen.getByTestId('error-boundary-title');
    const description = screen.getByTestId('error-boundary-description');
    const message = screen.getByTestId('error-boundary-message');
    const retryButton = screen.getByTestId('error-boundary-retry-button');

    expect(screen.getByTestId('error-boundary-screen')).toBeTruthy();
    expect(title.props.children).toBe('Algo deu errado');
    expect(message.props.children).toBe('Falha ao ler banco GTFS');
    expect(retryButton).toBeTruthy();
    expect(screen.getByText('Tentar novamente')).toBeTruthy();

    expect(EMOJI_REGEX.test(String(title.props.children))).toBe(false);
    expect(EMOJI_REGEX.test(String(description.props.children))).toBe(false);
    expect(EMOJI_REGEX.test(String(message.props.children))).toBe(false);
    expect(EMOJI_REGEX.test('Tentar novamente')).toBe(false);
  });

  it('recupera ao pressionar Tentar novamente, acionando onReset e haptic leve', async () => {
    const onReset = jest.fn();
    let shouldFail = true;

    function RecoverableChild() {
      return <FlakyChild shouldThrow={shouldFail} />;
    }

    const screen = await render(
      <AppErrorBoundary onReset={onReset}>
        <RecoverableChild />
      </AppErrorBoundary>
    );

    expect(screen.getByTestId('error-boundary-screen')).toBeTruthy();

    shouldFail = false;
    await fireEvent.press(screen.getByTestId('error-boundary-retry-button'));

    expect(onReset).toHaveBeenCalledTimes(1);
    expect(Haptics.impactAsync).toHaveBeenCalledWith(Haptics.ImpactFeedbackStyle.Light);
    expect(screen.queryByTestId('error-boundary-screen')).toBeNull();
    expect(screen.getByTestId('healthy-child')).toBeTruthy();
  });

  it('oculta o bloco de detalhes quando a mensagem do erro está vazia ou só com espaços', async () => {
    const screen = await render(
      <AppErrorBoundary>
        <FlakyChild shouldThrow message="   " />
      </AppErrorBoundary>
    );

    expect(screen.getByTestId('error-boundary-screen')).toBeTruthy();
    expect(screen.getByTestId('error-boundary-title')).toBeTruthy();
    expect(screen.queryByTestId('error-boundary-message')).toBeNull();
  });

  it('aplica os tokens de tema claro e escuro conforme useColorScheme', async () => {
    colorSchemeSpy.mockReturnValue('light');
    const lightScreen = await render(
      <AppErrorBoundary>
        <FlakyChild shouldThrow />
      </AppErrorBoundary>
    );
    const lightStyle = StyleSheet.flatten(
      lightScreen.getByTestId('error-boundary-screen').props.style
    );
    expect(lightStyle.backgroundColor).toBe(lightTheme.surface.background);

    colorSchemeSpy.mockReturnValue('dark');
    const darkScreen = await render(
      <AppErrorBoundary>
        <FlakyChild shouldThrow />
      </AppErrorBoundary>
    );
    const darkStyle = StyleSheet.flatten(
      darkScreen.getByTestId('error-boundary-screen').props.style
    );
    expect(darkStyle.backgroundColor).toBe(darkTheme.surface.background);
  });

  it('RootLayout captura erro lançado dentro do Stack e recupera ao tentar novamente', async () => {
    let shouldFail = true;
    mockStackContent = () => <FlakyChild shouldThrow={shouldFail} message="Erro na tela inicial" />;

    const screen = await render(<RootLayout />);

    expect(screen.getByTestId('error-boundary-screen')).toBeTruthy();
    expect(screen.getByTestId('error-boundary-message').props.children).toBe('Erro na tela inicial');

    shouldFail = false;
    await fireEvent.press(screen.getByTestId('error-boundary-retry-button'));

    expect(screen.queryByTestId('error-boundary-screen')).toBeNull();
    expect(screen.getByTestId('healthy-child')).toBeTruthy();
  });

  it('exportação ErrorBoundary do expo-router exibe o erro e aciona retry()', async () => {
    const retry = jest.fn(async () => undefined);
    const screen = await render(
      <ErrorBoundary error={new Error('Falha de rota')} retry={retry} />
    );

    expect(screen.getByTestId('error-boundary-screen')).toBeTruthy();
    expect(screen.getByTestId('error-boundary-message').props.children).toBe('Falha de rota');

    await fireEvent.press(screen.getByTestId('error-boundary-retry-button'));

    expect(retry).toHaveBeenCalledTimes(1);
    expect(Haptics.impactAsync).toHaveBeenCalledWith(Haptics.ImpactFeedbackStyle.Light);
  });
});
