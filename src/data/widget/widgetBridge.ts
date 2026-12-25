import { NativeModules, Platform } from 'react-native';

import type { FavoritesRepository } from '@/data/db/favoritesRepository';
import type { TransitRepository } from '@/data/db/transitRepository';
import type { WidgetPayload } from '@/domain/widget/types';

import { loadFavoritesWidgetPayload } from './widgetDataService';

export interface FavoritesWidgetBridge {
  syncPayload(payload: WidgetPayload): Promise<void>;
  requestRefresh(): Promise<void>;
  schedulePeriodicUpdates(): Promise<void>;
}

interface NativeFavoritesWidgetModule {
  syncWidgetPayload?: (payloadJson: string) => void;
  requestRefresh?: () => void;
  schedulePeriodicUpdates?: () => void;
}

const nativeModule = (
  NativeModules as { FavoritesWidget?: NativeFavoritesWidgetModule }
).FavoritesWidget;

/**
 * Ponte segura para o App Widget nativo Android (FavoritesWidgetProvider + WorkManager),
 * com fallback no-op em Jest, Web e iOS.
 */
export const defaultFavoritesWidgetBridge: FavoritesWidgetBridge = {
  async syncPayload(payload: WidgetPayload): Promise<void> {
    if (Platform.OS !== 'android') return;
    try {
      nativeModule?.syncWidgetPayload?.(JSON.stringify(payload));
    } catch {
      // Fallback silencioso se o binário ainda não incluir o módulo nativo
    }
  },

  async requestRefresh(): Promise<void> {
    if (Platform.OS !== 'android') return;
    try {
      nativeModule?.requestRefresh?.();
    } catch {
      // Fallback silencioso
    }
  },

  async schedulePeriodicUpdates(): Promise<void> {
    if (Platform.OS !== 'android') return;
    try {
      nativeModule?.schedulePeriodicUpdates?.();
    } catch {
      // Fallback silencioso
    }
  },
};

export async function syncFavoritesWidgetSilently(
  transitRepo: TransitRepository,
  favoritesRepo: FavoritesRepository,
  widgetBridge: FavoritesWidgetBridge,
  now: Date = new Date()
): Promise<void> {
  try {
    const { payload } = await loadFavoritesWidgetPayload({
      transitRepo,
      favoritesRepo,
      now,
    });
    await widgetBridge.syncPayload(payload);
    await widgetBridge.schedulePeriodicUpdates();
  } catch {
    // Atualização em background não pode interromper fluxos do app
  }
}
