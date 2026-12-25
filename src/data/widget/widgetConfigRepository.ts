import type { FavoritesRepository } from '@/data/db/favoritesRepository';
import {
  DEFAULT_WIDGET_CONFIG,
  normalizeWidgetConfig,
  parseWidgetConfigJson,
  serializeWidgetConfig,
} from '@/domain/widget/buildWidgetPayload';
import { WIDGET_CONFIG_PREF_KEY, type WidgetConfig } from '@/domain/widget/types';

export async function loadWidgetConfig(favoritesRepo: FavoritesRepository): Promise<WidgetConfig> {
  try {
    const raw = await favoritesRepo.getPreference(WIDGET_CONFIG_PREF_KEY);
    return parseWidgetConfigJson(raw);
  } catch {
    return {
      ...DEFAULT_WIDGET_CONFIG,
      selectedStopIds: [],
      selectedRouteIds: [],
    };
  }
}

export async function saveWidgetConfig(
  favoritesRepo: FavoritesRepository,
  config: Partial<WidgetConfig>
): Promise<WidgetConfig> {
  const normalized = normalizeWidgetConfig(config);
  await favoritesRepo.setPreference(WIDGET_CONFIG_PREF_KEY, serializeWidgetConfig(normalized));
  return normalized;
}
