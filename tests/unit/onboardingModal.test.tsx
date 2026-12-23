import React from 'react';
import { StyleSheet } from 'react-native';
import * as Haptics from 'expo-haptics';
import * as ReactNative from 'react-native';
import { fireEvent, render } from '@testing-library/react-native';

import { OnboardingModal } from '@/components/OnboardingModal';
import {
  ONBOARDING_COMPLETED_PREF_KEY,
  ONBOARDING_COMPLETED_VALUE,
  type OnboardingPreferenceStore,
  useOnboardingStore,
} from '@/store/onboardingStore';
import { darkTheme, lightTheme } from '@/theme/tokens';

const EMOJI_REGEX = /\p{Extended_Pictographic}/u;

function createMemoryPrefStore(
  initial: Record<string, string> = {}
): OnboardingPreferenceStore & { values: Map<string, string> } {
  const values = new Map<string, string>(Object.entries(initial));
  return {
    values,
    getPreference: jest.fn(async (key: string) => values.get(key) ?? null),
    setPreference: jest.fn(async (key: string, value: string) => {
      values.set(key, value);
    }),
  };
}

describe('useOnboardingStore', () => {
  beforeEach(() => {
    useOnboardingStore.getState().reset();
  });

  it('inicia oculto antes da hidratação para evitar flash em usuários recorrentes', () => {
    const state = useOnboardingStore.getState();
    expect(state.hydrated).toBe(false);
    expect(state.isCompleted).toBe(false);
    expect(state.isVisible).toBe(false);
    expect(state.currentStep).toBe(0);
  });

  it('abre no passo 0 quando a preferência ainda não foi gravada e mantém oculto quando concluído', async () => {
    const emptyStore = createMemoryPrefStore();
    await useOnboardingStore.getState().loadOnboardingStatus(emptyStore);

    expect(emptyStore.getPreference).toHaveBeenCalledWith(
      ONBOARDING_COMPLETED_PREF_KEY
    );
    expect(useOnboardingStore.getState()).toMatchObject({
      hydrated: true,
      isCompleted: false,
      isVisible: true,
      currentStep: 0,
    });

    const completedStore = createMemoryPrefStore({
      [ONBOARDING_COMPLETED_PREF_KEY]: ONBOARDING_COMPLETED_VALUE,
    });
    await useOnboardingStore.getState().loadOnboardingStatus(completedStore);

    expect(useOnboardingStore.getState()).toMatchObject({
      hydrated: true,
      isCompleted: true,
      isVisible: false,
      currentStep: 0,
    });
  });

  it('limita a navegação de passos entre 0 e 1 e persiste conclusão', async () => {
    const store = createMemoryPrefStore();

    useOnboardingStore.getState().previousStep();
    expect(useOnboardingStore.getState().currentStep).toBe(0);

    useOnboardingStore.getState().nextStep();
    expect(useOnboardingStore.getState().currentStep).toBe(1);

    useOnboardingStore.getState().nextStep();
    expect(useOnboardingStore.getState().currentStep).toBe(1);

    useOnboardingStore.getState().previousStep();
    expect(useOnboardingStore.getState().currentStep).toBe(0);

    await useOnboardingStore.getState().completeOnboarding(store);
    expect(store.setPreference).toHaveBeenCalledWith(
      ONBOARDING_COMPLETED_PREF_KEY,
      ONBOARDING_COMPLETED_VALUE
    );
    expect(useOnboardingStore.getState()).toMatchObject({
      hydrated: true,
      isCompleted: true,
      isVisible: false,
      currentStep: 0,
    });
  });

  it('trata falhas de leitura e escrita sem lançar erro nem prender o usuário', async () => {
    const failingStore: OnboardingPreferenceStore = {
      getPreference: jest.fn(async () => {
        throw new Error('Falha de leitura SQLite');
      }),
      setPreference: jest.fn(async () => {
        throw new Error('Falha de escrita SQLite');
      }),
    };

    await useOnboardingStore.getState().loadOnboardingStatus(failingStore);
    expect(useOnboardingStore.getState()).toMatchObject({
      hydrated: true,
      isCompleted: false,
      isVisible: false,
      currentStep: 0,
    });

    useOnboardingStore.getState().reopenOnboarding();
    expect(useOnboardingStore.getState().isVisible).toBe(true);

    await useOnboardingStore.getState().completeOnboarding(failingStore);
    expect(useOnboardingStore.getState()).toMatchObject({
      hydrated: true,
      isCompleted: true,
      isVisible: false,
      currentStep: 0,
    });
  });
});

describe('OnboardingModal', () => {
  let colorSchemeSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    colorSchemeSpy = jest
      .spyOn(ReactNative, 'useColorScheme')
      .mockReturnValue('light');
  });

  afterEach(() => {
    colorSchemeSpy.mockRestore();
  });

  it('não renderiza conteúdo quando visible=false', async () => {
    const screen = await render(
      <OnboardingModal
        visible={false}
        currentStep={0}
        onNext={jest.fn()}
        onBack={jest.fn()}
        onSkip={jest.fn()}
        onFinish={jest.fn()}
      />
    );

    expect(screen.queryByTestId('onboarding-modal')).toBeNull();
  });

  it('exibe passo 1 (horários oficiais offline) sem emojis e com botões Próximo e Pular', async () => {
    const screen = await render(
      <OnboardingModal
        visible
        currentStep={0}
        onNext={jest.fn()}
        onBack={jest.fn()}
        onSkip={jest.fn()}
        onFinish={jest.fn()}
      />
    );

    expect(screen.getByTestId('onboarding-modal')).toBeTruthy();
    expect(screen.getByTestId('onboarding-step-indicator')).toHaveTextContent(
      'Passo 1 de 2'
    );
    expect(screen.getByTestId('onboarding-step-title')).toHaveTextContent(
      'Horários oficiais offline'
    );
    expect(screen.getByTestId('onboarding-step-description')).toHaveTextContent(
      /TIs/
    );
    expect(screen.getByTestId('onboarding-step-description')).toHaveTextContent(
      /BRT/
    );
    expect(screen.getByTestId('onboarding-highlight-offline-gtfs')).toBeTruthy();
    expect(screen.getByTestId('onboarding-highlight-clean-map-zoom')).toBeTruthy();
    expect(screen.getByTestId('onboarding-next-button')).toBeTruthy();
    expect(screen.getByTestId('onboarding-skip-button')).toBeTruthy();
    expect(screen.queryByTestId('onboarding-back-button')).toBeNull();
    expect(screen.queryByTestId('onboarding-finish-button')).toBeNull();

    const serialized = screen.toJSON() ? JSON.stringify(screen.toJSON()) : '';
    expect(EMOJI_REGEX.test(serialized)).toBe(false);
  });

  it('exibe passo 2 (estimativa com trânsito, Modo Foco e Widget/PiP) sem emojis', async () => {
    const screen = await render(
      <OnboardingModal
        visible
        currentStep={1}
        onNext={jest.fn()}
        onBack={jest.fn()}
        onSkip={jest.fn()}
        onFinish={jest.fn()}
      />
    );

    expect(screen.getByTestId('onboarding-step-indicator')).toHaveTextContent(
      'Passo 2 de 2'
    );
    expect(screen.getByTestId('onboarding-step-title')).toHaveTextContent(
      'Estimativa com trânsito e Modo Foco'
    );
    expect(
      screen.getByTestId('onboarding-highlight-smart-traffic-estimate')
    ).toHaveTextContent(/Estimado/);
    expect(
      screen.getByTestId('onboarding-highlight-smart-traffic-estimate')
    ).toHaveTextContent(/Tempo Real/);
    expect(
      screen.getByTestId('onboarding-highlight-focus-mode')
    ).toHaveTextContent(/Acompanhar ônibus/);
    expect(
      screen.getByTestId('onboarding-highlight-live-widget-pip')
    ).toHaveTextContent(/Picture-in-Picture/);
    expect(screen.getByTestId('onboarding-back-button')).toBeTruthy();
    expect(screen.getByTestId('onboarding-finish-button')).toBeTruthy();
    expect(screen.getByTestId('onboarding-skip-button')).toBeTruthy();
    expect(screen.queryByTestId('onboarding-next-button')).toBeNull();

    const serialized = screen.toJSON() ? JSON.stringify(screen.toJSON()) : '';
    expect(EMOJI_REGEX.test(serialized)).toBe(false);
  });

  it('aciona callbacks e haptic leve em Próximo, Voltar, Pular e Começar', async () => {
    const onNext = jest.fn();
    const onBack = jest.fn();
    const onSkip = jest.fn();
    const onFinish = jest.fn();

    const step0 = await render(
      <OnboardingModal
        visible
        currentStep={0}
        onNext={onNext}
        onBack={onBack}
        onSkip={onSkip}
        onFinish={onFinish}
      />
    );

    await fireEvent.press(step0.getByTestId('onboarding-next-button'));
    await fireEvent.press(step0.getByTestId('onboarding-skip-button'));
    expect(onNext).toHaveBeenCalledTimes(1);
    expect(onSkip).toHaveBeenCalledTimes(1);

    const step1 = await render(
      <OnboardingModal
        visible
        currentStep={1}
        onNext={onNext}
        onBack={onBack}
        onSkip={onSkip}
        onFinish={onFinish}
      />
    );

    await fireEvent.press(step1.getByTestId('onboarding-back-button'));
    await fireEvent.press(step1.getByTestId('onboarding-finish-button'));
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(onFinish).toHaveBeenCalledTimes(1);
    expect(Haptics.impactAsync).toHaveBeenCalledTimes(4);
    expect(Haptics.impactAsync).toHaveBeenCalledWith(
      Haptics.ImpactFeedbackStyle.Light
    );
  });

  it('aplica tokens de tema claro e escuro conforme useColorScheme', async () => {
    colorSchemeSpy.mockReturnValue('light');
    const lightScreen = await render(
      <OnboardingModal
        visible
        currentStep={0}
        onNext={jest.fn()}
        onBack={jest.fn()}
        onSkip={jest.fn()}
        onFinish={jest.fn()}
      />
    );
    const lightStyle = StyleSheet.flatten(
      lightScreen.getByTestId('onboarding-modal').props.style
    );
    expect(lightStyle.backgroundColor).toBe(lightTheme.surface.background);

    colorSchemeSpy.mockReturnValue('dark');
    const darkScreen = await render(
      <OnboardingModal
        visible
        currentStep={1}
        onNext={jest.fn()}
        onBack={jest.fn()}
        onSkip={jest.fn()}
        onFinish={jest.fn()}
      />
    );
    const darkStyle = StyleSheet.flatten(
      darkScreen.getByTestId('onboarding-modal').props.style
    );
    expect(darkStyle.backgroundColor).toBe(darkTheme.surface.background);
  });
});
