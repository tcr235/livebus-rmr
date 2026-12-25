import { useCallback, useEffect, useRef } from 'react';
import { Linking } from 'react-native';

import type { FavoritesRepository } from '@/data/db/favoritesRepository';
import type { TransitRepository } from '@/data/db/transitRepository';
import {
  type FavoritesWidgetBridge,
  syncFavoritesWidgetSilently,
} from '@/data/widget/widgetBridge';
import type { Arrival, Stop } from '@/domain/models/transit';
import { getWidgetDeepLinkKey, parseWidgetDeepLink } from '@/domain/widget/deepLinks';
import type { WidgetDeepLinkTarget } from '@/domain/widget/types';

interface UseWidgetDeepLinkParams {
  isDbReady: boolean;
  deepLinkTarget?: WidgetDeepLinkTarget | null;
  transitRepo: TransitRepository;
  favoritesRepo: FavoritesRepository;
  widgetBridge: FavoritesWidgetBridge;
  nowProvider: () => Date;
  selectStop: (stop: Stop, routeId?: string | null, directionId?: number | null) => void;
  closeCompetingOverlays: () => void;
  trackArrivalAtStop: (stop: Stop, arrival: Arrival) => Promise<void>;
  onOpenWidgetConfig?: () => void;
  onGoToSavedPlace?: (placeKind: 'home' | 'work') => void;
  onDeepLinkHandled?: () => void;
}

/**
 * Trata deep links originados do widget de tela inicial (`busaormr://`),
 * abrindo diretamente o `StopBottomSheet`, o Modo Foco ou a tela de configuração,
 * e disparando recálculo local silencioso do widget.
 */
export function useWidgetDeepLink({
  isDbReady,
  deepLinkTarget,
  transitRepo,
  favoritesRepo,
  widgetBridge,
  nowProvider,
  selectStop,
  closeCompetingOverlays,
  trackArrivalAtStop,
  onOpenWidgetConfig,
  onGoToSavedPlace,
  onDeepLinkHandled,
}: UseWidgetDeepLinkParams): void {
  const lastHandledKeyRef = useRef<string | null>(null);

  const handleTarget = useCallback(
    async (target: WidgetDeepLinkTarget) => {
      if (target.kind === 'widget-config') {
        onOpenWidgetConfig?.();
        onDeepLinkHandled?.();
        return;
      }

      if (target.kind === 'saved-place') {
        onGoToSavedPlace?.(target.placeKind);
        onDeepLinkHandled?.();
        return;
      }

      const stop = await transitRepo.getStopById(target.stopId);
      if (!stop) {
        onDeepLinkHandled?.();
        return;
      }

      closeCompetingOverlays();

      if (target.kind === 'stop') {
        selectStop(stop, target.routeId ?? null, target.directionId ?? null);
      } else {
        selectStop(stop, target.routeId, target.directionId ?? null);
        const arrivals = await transitRepo.getUpcomingArrivalsForStop(stop.stopId, nowProvider(), {
          routeIds: [target.routeId],
          directionId: typeof target.directionId === 'number' ? target.directionId : undefined,
          windowMinutes: 180,
          limit: 12,
        });
        const matched =
          (target.tripId ? arrivals.find((a) => a.tripId === target.tripId) : undefined) ??
          arrivals[0];
        if (matched) {
          await trackArrivalAtStop(stop, matched);
        }
      }

      void syncFavoritesWidgetSilently(transitRepo, favoritesRepo, widgetBridge, nowProvider());
      onDeepLinkHandled?.();
    },
    [
      closeCompetingOverlays,
      favoritesRepo,
      nowProvider,
      onDeepLinkHandled,
      onGoToSavedPlace,
      onOpenWidgetConfig,
      selectStop,
      trackArrivalAtStop,
      transitRepo,
      widgetBridge,
    ]
  );

  useEffect(() => {
    if (!isDbReady || !deepLinkTarget) return;
    const key = getWidgetDeepLinkKey(deepLinkTarget);
    if (lastHandledKeyRef.current === key) return;
    lastHandledKeyRef.current = key;
    void handleTarget(deepLinkTarget);
  }, [deepLinkTarget, handleTarget, isDbReady]);

  useEffect(() => {
    if (!deepLinkTarget) {
      lastHandledKeyRef.current = null;
    }
  }, [deepLinkTarget]);

  useEffect(() => {
    if (!isDbReady) return;
    const subscription = Linking.addEventListener('url', ({ url }) => {
      const parsed = parseWidgetDeepLink(url);
      if (!parsed) return;
      void handleTarget(parsed);
    });
    return () => subscription.remove();
  }, [handleTarget, isDbReady]);
}
