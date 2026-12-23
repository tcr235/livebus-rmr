import Constants from 'expo-constants';

export const DEFAULT_APP_NAME = 'Busão RMR';
export const DEFAULT_APP_VERSION = '1.0.0';
export const DEFAULT_DB_VERSION = '2.0.0';

export type DataSourceIconKey = 'bus' | 'map' | 'layers' | 'bike';

export interface DataSourceAttribution {
  id: string;
  name: string;
  description: string;
  licenseLabel: string;
  url: string;
  urlDisplay: string;
  icon: DataSourceIconKey;
  testID: string;
}

export interface AppMetadata {
  appName: string;
  appVersion: string;
  dbVersion: string;
}

export interface ExpoConfigLike {
  name?: string;
  version?: string;
  extra?: Record<string, unknown>;
}

function toNonEmptyString(value: unknown): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  return null;
}

export function resolveAppMetadata(
  expoConfig?: ExpoConfigLike | null
): AppMetadata {
  const config =
    expoConfig === undefined
      ? (Constants.expoConfig as ExpoConfigLike | null | undefined)
      : expoConfig;

  const appName = toNonEmptyString(config?.name) ?? DEFAULT_APP_NAME;
  const appVersion = toNonEmptyString(config?.version) ?? DEFAULT_APP_VERSION;
  const dbVersion =
    toNonEmptyString(config?.extra?.dbVersion) ?? DEFAULT_DB_VERSION;

  return {
    appName,
    appVersion,
    dbVersion,
  };
}

export const LEGAL_DISCLAIMER = {
  title: 'Aplicativo independente',
  body: 'O Busão RMR é um aplicativo independente, sem vínculo oficial, patrocínio ou endosso do Governo de Pernambuco ou do Consórcio de Transporte Metropolitano (Grande Recife).',
  secondaryBody:
    'Os quadros de horários utilizam dados públicos GTFS armazenados localmente no aparelho. Quando não há telemetria GPS em tempo real, a posição dos veículos exibida no mapa é identificada como Estimado (baseada em tabela horária e trânsito) e não substitui os canais oficiais.',
  officialSiteUrl: 'https://www.granderecife.pe.gov.br/',
  officialSiteDisplay: 'granderecife.pe.gov.br',
} as const;

export const DATA_SOURCE_ATTRIBUTIONS: readonly DataSourceAttribution[] = [
  {
    id: 'grande-recife',
    name: 'Grande Recife Consórcio de Transporte',
    description: 'Paradas, terminais integrados, linhas, trajetos e horários.',
    licenseLabel: 'Dados públicos GTFS',
    url: 'https://www.granderecife.pe.gov.br/',
    urlDisplay: 'granderecife.pe.gov.br',
    icon: 'bus',
    testID: 'about-link-grande-recife',
  },
  {
    id: 'openstreetmap',
    name: 'OpenStreetMap',
    description: 'Base cartográfica, vias, endereços, POIs e roteamento a pé/bike.',
    licenseLabel: 'Licença ODbL (Open Database License)',
    url: 'https://www.openstreetmap.org/copyright',
    urlDisplay: 'openstreetmap.org/copyright',
    icon: 'map',
    testID: 'about-link-openstreetmap',
  },
  {
    id: 'openfreemap',
    name: 'OpenFreeMap',
    description: 'Hospedagem gratuita de mapas vetoriais com estilo Liberty.',
    licenseLabel: 'OpenFreeMap · OpenMapTiles / OSM ODbL',
    url: 'https://openfreemap.org/',
    urlDisplay: 'openfreemap.org',
    icon: 'layers',
    testID: 'about-link-openfreemap',
  },
  {
    id: 'citybikes',
    name: 'CityBikes / Bike PE',
    description: 'Disponibilidade de bicicletas e vagas em estações compartilhadas.',
    licenseLabel: 'CityBikes API / GBFS público',
    url: 'https://citybik.es/',
    urlDisplay: 'citybik.es',
    icon: 'bike',
    testID: 'about-link-citybikes',
  },
] as const;
