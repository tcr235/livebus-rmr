import { useEffect, useRef } from 'react';
import { AccessibilityInfo } from 'react-native';

import {
  createEtaAnnouncementThrottle,
  createKeyedAnnouncementThrottle,
} from '@/domain/accessibility/announcementThrottle';
import {
  buildDistanceSpokenLabel,
  buildEtaAnnouncement,
  toSpokenSource,
} from '@/domain/accessibility/spokenLabels';
import {
  formatAlightStageLabel,
  formatAlightStopsRemaining,
} from '@/domain/alightAlert/proximityEngine';
import type { AlightMonitorProgress } from '@/domain/alightAlert/types';
import type { FocusSelection, TrackedBus } from '@/domain/models/transit';
import { useAccessibilityStore } from '@/store/accessibilityStore';

interface UseArrivalAnnouncerParams {
  selection: FocusSelection | null;
  trackedBuses: TrackedBus[];
  alightProgress: AlightMonitorProgress | null;
  /** Injetável para testes. */
  announce?: (message: string) => void;
  nowMs?: () => number;
}

const defaultAnnounce = (message: string) => AccessibilityInfo.announceForAccessibility(message);

/**
 * Anúncios falados (TalkBack) de aproximação/ETA no Modo Foco e do estágio do
 * alerta de desembarque. Só atua com o toggle 'Anunciar chegadas' ligado e usa
 * throttle para não virar spam.
 */
export function useArrivalAnnouncer({
  selection,
  trackedBuses,
  alightProgress,
  announce = defaultAnnounce,
  nowMs = Date.now,
}: UseArrivalAnnouncerParams): void {
  const enabled = useAccessibilityStore((s) => s.announceArrivals);
  const etaThrottleRef = useRef(createEtaAnnouncementThrottle());
  const alightThrottleRef = useRef(createKeyedAnnouncementThrottle());
  const focusKey = selection
    ? `${selection.routeId}|${selection.stop.stopId}|${selection.preferredTripId ?? ''}`
    : null;

  useEffect(() => {
    etaThrottleRef.current.reset();
  }, [focusKey, enabled]);

  const primary = trackedBuses[0] ?? null;
  const etaSeconds = primary?.etaSeconds ?? null;
  const source = primary?.source ?? null;
  const status = primary?.status ?? null;
  const routeShortName = selection?.routeShortName ?? null;
  const stopName = selection?.stop.stopName ?? null;

  useEffect(() => {
    if (!enabled || routeShortName === null || stopName === null) return;
    if (etaSeconds === null || source === null) return;
    const decision = etaThrottleRef.current.evaluate(nowMs(), etaSeconds);
    if (!decision.announce) return;
    announce(
      buildEtaAnnouncement({
        routeShortName,
        stopName,
        etaSeconds,
        source: toSpokenSource(source),
        awaitingDeparture: status === 'awaiting_departure',
      })
    );
  }, [announce, enabled, etaSeconds, nowMs, routeShortName, source, status, stopName]);

  const stage = alightProgress?.stage ?? null;
  const targetName = alightProgress?.targetStop.stopName ?? null;
  const stopsRemaining = alightProgress?.stopsRemaining ?? 0;
  const distanceRemaining = alightProgress?.distanceRemainingMeters ?? 0;

  useEffect(() => {
    if (!enabled || stage === null || targetName === null) return;
    if (stage === 'monitoring') return;
    if (!alightThrottleRef.current.shouldAnnounce(`${targetName}:${stage}`, nowMs())) return;
    const detail =
      stage === 'arrived'
        ? ''
        : `, ${formatAlightStopsRemaining(stopsRemaining)}, ${buildDistanceSpokenLabel(distanceRemaining)}`;
    announce(`${formatAlightStageLabel(stage)}: ${targetName}${detail}`);
    // distância/paradas só entram como detalhe; o anúncio é disparado por mudança de estágio.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [announce, enabled, nowMs, stage, targetName]);
}
