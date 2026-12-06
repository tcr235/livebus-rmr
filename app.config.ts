import type { ExpoConfig, ConfigContext } from 'expo/config';

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: 'Busão RMR',
  slug: 'busao-rmr',
  scheme: 'busaormr',
  version: '1.0.0',
  orientation: 'portrait',
  userInterfaceStyle: 'automatic',
  platforms: ['android'],
  android: {
    package: 'com.busaormr.app',
    versionCode: 1,
    adaptiveIcon: {
      backgroundColor: '#0057D9',
    },
    permissions: [
      'ACCESS_FINE_LOCATION',
      'ACCESS_COARSE_LOCATION',
    ],
  },
  plugins: [
    'expo-router',
    'expo-sqlite',
    [
      'expo-location',
      {
        locationWhenInUsePermission:
          'Usamos sua localização para centralizar o mapa e mostrar paradas próximas em Recife e Olinda.',
      },
    ],
    '@maplibre/maplibre-react-native',
  ],
  extra: {
    dbVersion: '1.0.0',
  },
});
