export type OnboardingStepIndex = 0 | 1;

export type OnboardingIconKey =
  | 'calendarClock'
  | 'wifiOff'
  | 'mapPin'
  | 'bus'
  | 'activity'
  | 'radio'
  | 'pictureInPicture';

export type OnboardingTone = 'accent' | 'fluid' | 'moderate' | 'ti';

export interface OnboardingHighlight {
  id: string;
  title: string;
  description: string;
  icon: OnboardingIconKey;
  tone: OnboardingTone;
}

export interface OnboardingStepContent {
  id: 'offline-schedules' | 'smart-estimate-focus';
  stepIndex: OnboardingStepIndex;
  eyebrow: string;
  title: string;
  subtitle: string;
  heroIcon: OnboardingIconKey;
  highlights: readonly OnboardingHighlight[];
}

export const ONBOARDING_STEPS: readonly [
  OnboardingStepContent,
  OnboardingStepContent,
] = [
  {
    id: 'offline-schedules',
    stepIndex: 0,
    eyebrow: 'Base GTFS local · Recife e Olinda',
    title: 'Horários oficiais offline',
    subtitle:
      'Consulte paradas, Terminais Integrados (TIs), estações BRT e quadros de horários do Grande Recife direto no aparelho, sem depender de internet.',
    heroIcon: 'calendarClock',
    highlights: [
      {
        id: 'offline-gtfs',
        icon: 'wifiOff',
        tone: 'fluid',
        title: 'Funciona mesmo sem sinal',
        description:
          'Próximas chegadas, grade completa do dia e rotas rápidas ficam gravadas localmente no banco offline.',
      },
      {
        id: 'clean-map-zoom',
        icon: 'mapPin',
        tone: 'ti',
        title: 'Mapa limpo e busca direta',
        description:
          'Busque por linha, parada ou TI, ou aproxime o mapa para abrir chegadas e favoritar suas linhas.',
      },
    ],
  },
  {
    id: 'smart-estimate-focus',
    stepIndex: 1,
    eyebrow: 'Transparência em tempo real',
    title: 'Estimativa com trânsito e Modo Foco',
    subtitle:
      'Acompanhe apenas o ônibus escolhido no mapa e mantenha a contagem visível mesmo fora do aplicativo.',
    heroIcon: 'bus',
    highlights: [
      {
        id: 'smart-traffic-estimate',
        icon: 'activity',
        tone: 'moderate',
        title: 'Estimativa inteligente com trânsito',
        description:
          'Sem GPS ao vivo, o selo Estimado cruza a tabela oficial com o trânsito da RMR, sempre diferenciado de Tempo Real.',
      },
      {
        id: 'focus-mode',
        icon: 'radio',
        tone: 'accent',
        title: 'Modo Foco sob demanda',
        description:
          'Toque em Acompanhar ônibus na parada para ver trajeto real, distância e ETA sem poluir o mapa.',
      },
      {
        id: 'live-widget-pip',
        icon: 'pictureInPicture',
        tone: 'fluid',
        title: 'Widget e janela flutuante (PiP)',
        description:
          'Ative o acompanhamento na notificação de progresso e em Picture-in-Picture ao minimizar o app.',
      },
    ],
  },
] as const;
