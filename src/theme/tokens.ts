export interface ThemePalette {
  mode: 'light' | 'dark';
  surface: {
    background: string;
    card: string;
    elevated: string;
    subtle: string;
    border: string;
    textPrimary: string;
    textSecondary: string;
    textMuted: string;
  };
  accent: {
    primary: string;
    primaryText: string;
    primarySoft: string;
  };
  stopCategory: {
    ti: string;
    tiSoft: string;
    brt: string;
    brtSoft: string;
    stop: string;
    stopSoft: string;
    stopStroke: string;
  };
  traffic: {
    fluid: string;
    fluidSoft: string;
    moderate: string;
    moderateSoft: string;
    intense: string;
    intenseSoft: string;
  };
  lineBadge: {
    defaultBg: string;
    defaultText: string;
    tiBg: string;
    brtBg: string;
  };
  favorite: {
    active: string;
    inactive: string;
  };
  direction: {
    outboundBg: string;
    outboundText: string;
    inboundBg: string;
    inboundText: string;
  };
  fareBadge: {
    info: string;
    infoSoft: string;
  };
  routeCasing: string;
  routeLegs: readonly [string, string, string];
  walkLine: string;
  busMarker: {
    puckBg: string;
    puckBorder: string;
    halo: string;
    badgeBg: string;
    badgeText: string;
    cone: string;
  };
  micromobility: {
    bike: string;
    bikeEmpty: string;
    bikeSoft: string;
    ciclovia: string;
    ciclofaixa: string;
    scooter: string;
    bikeRoute: string;
  };
}

export const lightTheme: ThemePalette = {
  mode: 'light',
  surface: {
    background: '#F8FAFC',
    card: '#FFFFFF',
    elevated: '#FFFFFF',
    subtle: '#F1F5F9',
    border: '#E2E8F0',
    textPrimary: '#0F172A',
    textSecondary: '#475569',
    textMuted: '#64748B',
  },
  accent: {
    primary: '#0057D9',
    primaryText: '#FFFFFF',
    primarySoft: '#DBEAFE',
  },
  stopCategory: {
    ti: '#1D4ED8',
    tiSoft: '#DBEAFE',
    brt: '#EA580C',
    brtSoft: '#FFEDD5',
    stop: '#334155',
    stopSoft: '#E2E8F0',
    stopStroke: '#FFFFFF',
  },
  traffic: {
    fluid: '#059669',
    fluidSoft: '#D1FAE5',
    moderate: '#D97706',
    moderateSoft: '#FEF3C7',
    intense: '#DC2626',
    intenseSoft: '#FEE2E2',
  },
  lineBadge: {
    defaultBg: '#0F172A',
    defaultText: '#FFFFFF',
    tiBg: '#1D4ED8',
    brtBg: '#EA580C',
  },
  favorite: {
    active: '#F59E0B',
    inactive: '#64748B',
  },
  direction: {
    outboundBg: '#DBEAFE',
    outboundText: '#1D4ED8',
    inboundBg: '#FEF3C7',
    inboundText: '#B45309',
  },
  fareBadge: {
    info: '#1D4ED8',
    infoSoft: '#DBEAFE',
  },
  routeCasing: '#FFFFFF',
  routeLegs: ['#0057D9', '#4F46E5', '#0284C7'],
  walkLine: '#0F172A',
  busMarker: {
    puckBg: '#0057D9',
    puckBorder: '#FFFFFF',
    halo: '#0057D9',
    badgeBg: '#0F172A',
    badgeText: '#FFFFFF',
    cone: '#0057D9',
  },
  micromobility: {
    bike: '#059669',
    bikeEmpty: '#64748B',
    bikeSoft: '#D1FAE5',
    ciclovia: '#10B981',
    ciclofaixa: '#14B8A6',
    scooter: '#7C3AED',
    bikeRoute: '#059669',
  },
};

export const darkTheme: ThemePalette = {
  mode: 'dark',
  surface: {
    background: '#0B1120',
    card: '#111827',
    elevated: '#1E293B',
    subtle: '#1E293B',
    border: '#1F2937',
    textPrimary: '#F8FAFC',
    textSecondary: '#94A3B8',
    textMuted: '#CBD5E1',
  },
  accent: {
    primary: '#3B82F6',
    primaryText: '#FFFFFF',
    primarySoft: '#1E3A8A',
  },
  stopCategory: {
    ti: '#3B82F6',
    tiSoft: '#1E3A8A',
    brt: '#F97316',
    brtSoft: '#7C2D12',
    stop: '#64748B',
    stopSoft: '#334155',
    stopStroke: '#0F172A',
  },
  traffic: {
    fluid: '#10B981',
    fluidSoft: '#064E3B',
    moderate: '#F59E0B',
    moderateSoft: '#78350F',
    intense: '#EF4444',
    intenseSoft: '#7F1D1D',
  },
  lineBadge: {
    defaultBg: '#1E293B',
    defaultText: '#F8FAFC',
    tiBg: '#2563EB',
    brtBg: '#EA580C',
  },
  favorite: {
    active: '#FBBF24',
    inactive: '#94A3B8',
  },
  direction: {
    outboundBg: '#1E3A8A',
    outboundText: '#93C5FD',
    inboundBg: '#78350F',
    inboundText: '#FCD34D',
  },
  fareBadge: {
    info: '#60A5FA',
    infoSoft: '#1E3A8A',
  },
  routeCasing: '#0F172A',
  routeLegs: ['#3B82F6', '#818CF8', '#38BDF8'],
  walkLine: '#F8FAFC',
  busMarker: {
    puckBg: '#2563EB',
    puckBorder: '#F8FAFC',
    halo: '#3B82F6',
    badgeBg: '#F8FAFC',
    badgeText: '#0F172A',
    cone: '#60A5FA',
  },
  micromobility: {
    bike: '#10B981',
    bikeEmpty: '#475569',
    bikeSoft: '#064E3B',
    ciclovia: '#34D399',
    ciclofaixa: '#2DD4BF',
    scooter: '#A78BFA',
    bikeRoute: '#10B981',
  },
};

export const typography = {
  minFontSize: 12,
  tabularNums: { fontVariant: ['tabular-nums'] as ('tabular-nums')[] },
  sizes: {
    caption: 12,
    body: 14,
    subtitle: 15,
    title: 18,
    countdown: 21,
    etaHero: 24,
  },
} as const;

/** Teto de escala de fonte do Android suportado pelo layout (200%). */
export const MAX_FONT_SCALE = 2;
/** A partir deste fator, componentes passam a permitir quebra de linha em vez de truncar. */
export const LARGE_FONT_SCALE_THRESHOLD = 1.3;

export function clampFontScale(fontScale: number): number {
  if (!Number.isFinite(fontScale) || fontScale < 1) return 1;
  return Math.min(fontScale, MAX_FONT_SCALE);
}

/** Tamanho tipográfico efetivo (sp) para uma escala de fonte do sistema, limitado a 200%. */
export function scaleFontSize(size: number, fontScale: number): number {
  return Math.round(size * clampFontScale(fontScale));
}

/** Altura mínima que cresce com a fonte (chips/botões), sem nunca ser fixa. */
export function scaleMinHeight(base: number, fontScale: number): number {
  return Math.round(base * clampFontScale(fontScale));
}

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
} as const;

export const radii = {
  sm: 8,
  md: 12,
  lg: 16,
  pill: 999,
} as const;

export const elevation = {
  card: {
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 3,
    elevation: 2,
  },
  floating: {
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.14,
    shadowRadius: 8,
    elevation: 5,
  },
  hud: {
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 10,
    elevation: 7,
  },
} as const;

export const touchTargetMin = 48;
