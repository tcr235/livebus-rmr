import * as Location from 'expo-location';

import type { GpsFix } from '@/domain/alightAlert/types';

export interface LocationWatchProvider {
  requestPermission(): Promise<boolean>;
  watchPosition(
    onFix: (fix: GpsFix) => void,
    onError: (message: string) => void
  ): Promise<() => void>;
}

/**
 * Provider padrão de monitoramento contínuo de GPS em primeiro plano (100% offline).
 * Usa exclusivamente permissões `whenInUse` combinadas ao Foreground Service Android.
 */
export const defaultLocationWatchProvider: LocationWatchProvider = {
  async requestPermission(): Promise<boolean> {
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      return perm.status === 'granted';
    } catch {
      return false;
    }
  },

  async watchPosition(
    onFix: (fix: GpsFix) => void,
    onError: (message: string) => void
  ): Promise<() => void> {
    try {
      const subscription = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.High ?? Location.Accuracy.Balanced,
          timeInterval: 3000,
          distanceInterval: 15,
        },
        (position) => {
          onFix({
            lat: position.coords.latitude,
            lon: position.coords.longitude,
            accuracyMeters: position.coords.accuracy ?? null,
            timestampMs: position.timestamp || Date.now(),
          });
        }
      );
      return () => {
        subscription.remove();
      };
    } catch (err) {
      onError(
        err instanceof Error
          ? err.message
          : 'Não foi possível acessar o GPS do dispositivo.'
      );
      return () => undefined;
    }
  },
};
