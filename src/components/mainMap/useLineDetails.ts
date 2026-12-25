import { useCallback, useEffect, useState } from 'react';

import type { TransitRepository } from '@/data/db/transitRepository';
import type { LineDetailsData } from '@/domain/lineDetails/types';

import { triggerLightHaptic } from './haptics';

export interface LineDetailsTarget {
  routeId: string;
  routeShortName: string;
  routeLongName: string;
}

interface UseLineDetailsParams {
  transitRepo: TransitRepository;
  nowProvider: () => Date;
}

/** Estado da Ficha da Linha: alvo aberto, sentido escolhido e dados carregados do SQLite. */
export function useLineDetails({ transitRepo, nowProvider }: UseLineDetailsParams) {
  const [target, setTarget] = useState<LineDetailsTarget | null>(null);
  const [directionId, setDirectionId] = useState<number | undefined>(undefined);
  const [loaded, setLoaded] = useState<{
    key: string;
    details: LineDetailsData | null;
    failed: boolean;
  } | null>(null);

  const requestKey = target ? `${target.routeId}|${directionId ?? ''}` : null;

  useEffect(() => {
    if (!target || requestKey === null) {
      return;
    }
    let cancelled = false;
    transitRepo
      .getLineDetails(target.routeId, nowProvider(), directionId)
      .then((details) => {
        if (!cancelled) setLoaded({ key: requestKey, details, failed: false });
      })
      .catch(() => {
        if (!cancelled) setLoaded({ key: requestKey, details: null, failed: true });
      });
    return () => {
      cancelled = true;
    };
    // `target` só muda junto com `requestKey` (routeId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestKey, transitRepo, nowProvider]);

  const open = useCallback((next: LineDetailsTarget, nextDirectionId?: number) => {
    triggerLightHaptic();
    setTarget(next);
    setDirectionId(nextDirectionId);
  }, []);

  const selectDirection = useCallback((nextDirectionId: number) => {
    triggerLightHaptic();
    setDirectionId(nextDirectionId);
  }, []);

  const close = useCallback(() => {
    setTarget(null);
    setDirectionId(undefined);
    setLoaded(null);
  }, []);

  const isCurrent = loaded !== null && loaded.key === requestKey;
  return {
    isOpen: target !== null,
    target,
    details: isCurrent ? loaded.details : null,
    isLoading: target !== null && !isCurrent,
    hasError: isCurrent && loaded.failed,
    open,
    selectDirection,
    close,
  };
}
