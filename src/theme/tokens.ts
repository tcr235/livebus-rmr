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
  routeLegs: readonly [string, string, string];
  walkLine: string;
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
  routeLegs: ['#0057D9', '#EA580C', '#059669'],
  walkLine: '#475569',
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
  routeLegs: ['#3B82F6', '#F97316', '#10B981'],
  walkLine: '#CBD5E1',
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
  floating: {
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.16,
    shadowRadius: 6,
    elevation: 4,
  },
  hud: {
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 6,
  },
} as const;

export const touchTargetMin = 48;
