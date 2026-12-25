import { useCallback, useEffect, useState } from 'react';

import type { TransitRepository } from '@/data/db/transitRepository';
import type {
  PassThroughDestination,
  PassThroughLine,
} from '@/domain/lineDetails/types';
import type { Stop } from '@/domain/models/transit';

import { triggerLightHaptic } from './haptics';

interface UsePassThroughFilterParams {
  transitRepo: TransitRepository;
  selectedStop: Stop | null;
  nowProvider: () => Date;
}

/** Filtro "Passa por...": destinos alcançáveis da parada e linhas que servem o corredor. */
export function usePassThroughFilter({
  transitRepo,
  selectedStop,
  nowProvider,
}: UsePassThroughFilterParams) {
  const stopId = selectedStop?.stopId ?? null;
  const [options, setOptions] = useState<{ stopId: string; list: PassThroughDestination[] } | null>(
    null
  );
  const [choice, setChoice] = useState<{ stopId: string; destination: PassThroughDestination } | null>(
    null
  );
  const [results, setResults] = useState<{ key: string; lines: PassThroughLine[] } | null>(null);

  useEffect(() => {
    if (!stopId) return;
    let cancelled = false;
    transitRepo
      .getPassThroughDestinations(stopId)
      .then((list) => {
        if (!cancelled) setOptions({ stopId, list });
      })
      .catch(() => {
        if (!cancelled) setOptions({ stopId, list: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [stopId, transitRepo]);

  const destination = choice && choice.stopId === stopId ? choice.destination : null;
  const resultKey = stopId && destination ? `${stopId}>${destination.stopId}` : null;

  useEffect(() => {
    if (!stopId || !destination || resultKey === null) return;
    let cancelled = false;
    transitRepo
      .getLinesPassingThrough(stopId, destination.stopId, nowProvider())
      .then((lines) => {
        if (!cancelled) setResults({ key: resultKey, lines });
      })
      .catch(() => {
        if (!cancelled) setResults({ key: resultKey, lines: [] });
      });
    return () => {
      cancelled = true;
    };
    // `destination` e `stopId` estão codificados em `resultKey`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resultKey, transitRepo, nowProvider]);

  const select = useCallback(
    (next: PassThroughDestination) => {
      if (!stopId) return;
      triggerLightHaptic();
      setChoice({ stopId, destination: next });
    },
    [stopId]
  );

  const clear = useCallback(() => {
    triggerLightHaptic();
    setChoice(null);
  }, []);

  const hasResults = results !== null && results.key === resultKey;
  return {
    options: options && options.stopId === stopId ? options.list : [],
    destination,
    lines: hasResults ? results.lines : [],
    isLoading: destination !== null && !hasResults,
    select,
    clear,
  };
}
