import { useCallback, useEffect, useRef } from 'react';

import type { TransitRepository } from '@/data/db/transitRepository';
import type { LiveTrackingBridge } from '@/data/tracking/liveTrackingBridge';
import { buildAlightNotificationPayload } from '@/domain/alightAlert/proximityEngine';
import type { Arrival, Stop } from '@/domain/models/transit';
import type { NearbyDepartureGroup } from '@/domain/nearby/nearbyDepartures';
import type { BusLeg, PlannedItinerary } from '@/domain/routing/types';
import { computeApproachProgress } from '@/domain/tracking/computeApproachProgress';
import type { BusTrackingProvider } from '@/domain/tracking/types';
import { useAlightAlertStore } from '@/store/alightAlertStore';
import { useFocusTrackingStore } from '@/store/focusTrackingStore';

import { triggerLightHaptic } from './haptics';

interface UseLiveFocusTrackingParams {
  transitRepo: TransitRepository;
  trackingProvider: BusTrackingProvider;
  liveTrackingBridge: LiveTrackingBridge;
  selectedStop: Stop | null;
  selectStop: (stop: Stop, routeId?: string | null, directionId?: number | null) => void;
  closePlanner: () => void;
  closeNearby?: () => void;
  nowProvider: () => Date;
}

export function useLiveFocusTracking({
  transitRepo,
  trackingProvider,
  liveTrackingBridge,
  selectedStop,
  selectStop,
  closePlanner,
  closeNearby,
  nowProvider,
}: UseLiveFocusTrackingParams) {
  const requestedNotifPermRef = useRef(false);
  const activeNotifRef = useRef(false);

  const {
    activeSelection,
    trackedBuses,
    activeShape,
    initialEtaSeconds,
    initialDistanceMeters,
    keepWidgetOnExit,
    isInPipMode,
    startTracking,
    refreshTracking,
    toggleKeepWidgetOnExit,
    setIsInPipMode,
    stopTracking,
  } = useFocusTrackingStore();
  const isAlightAlertActive = useAlightAlertStore((s) => s.isActive);
  const alightAlertProgress = useAlightAlertStore((s) => s.progress);
  const alightTripSequence = useAlightAlertStore((s) => s.tripSequence);

  // Loop leve de atualização (2s) exclusivamente no Modo Foco
  useEffect(() => {
    if (!activeSelection) {
      return;
    }
    const interval = setInterval(() => {
      void refreshTracking(trackingProvider, nowProvider());
    }, 2000);
    return () => clearInterval(interval);
  }, [activeSelection, nowProvider, refreshTracking, trackingProvider]);

  // Assina eventos nativos de PiP e ação "Encerrar" na notificação do Live Tracking
  useEffect(() => {
    const unsubPip = liveTrackingBridge.subscribePipModeChange((inPip) => {
      setIsInPipMode(inPip);
    });
    const unsubStop = liveTrackingBridge.subscribeStopAction(() => {
      stopTracking();
    });
    return () => {
      unsubPip();
      unsubStop();
    };
  }, [liveTrackingBridge, setIsInPipMode, stopTracking]);

  // Atualiza Foreground Service (notificação ao vivo) e entrada automática em PiP
  useEffect(() => {
    if (!activeSelection) {
      if (activeNotifRef.current) {
        activeNotifRef.current = false;
        void liveTrackingBridge.setPipAutoEnter(false);
        void liveTrackingBridge.stop();
      }
      return;
    }

    const primaryBus = trackedBuses[0] ?? null;
    const progress = computeApproachProgress({
      routeShortName: activeSelection.routeShortName,
      stopName: activeSelection.stop.stopName,
      etaSeconds: primaryBus?.etaSeconds ?? 0,
      distanceMeters: primaryBus?.distanceToTargetMeters ?? 0,
      initialEtaSeconds,
      initialDistanceMeters,
      source: primaryBus?.source ?? 'estimated_schedule',
      trafficLabel: primaryBus?.trafficLabel,
    });

    const useAlightPayload = isAlightAlertActive && alightAlertProgress && alightTripSequence;
    const payload = useAlightPayload
      ? buildAlightNotificationPayload(alightTripSequence.routeShortName, alightAlertProgress)
      : {
          routeShortName: activeSelection.routeShortName,
          stopName: activeSelection.stop.stopName,
          etaLabel: primaryBus ? progress.etaLabel : 'Aguardando',
          distanceLabel: primaryBus ? progress.distanceLabel : '--',
          statusText: progress.statusText,
          sourceLabel: primaryBus?.sourceLabel ?? 'Estimado · Tabela',
          progressPercent: progress.progressPercent,
        };

    const shouldRunService = keepWidgetOnExit || Boolean(useAlightPayload);
    void liveTrackingBridge.setPipAutoEnter(keepWidgetOnExit);

    if (!activeNotifRef.current) {
      activeNotifRef.current = true;
      if (shouldRunService) {
        const startWidget = async () => {
          if (!requestedNotifPermRef.current) {
            requestedNotifPermRef.current = true;
            await liveTrackingBridge.requestNotificationPermission();
          }
          await liveTrackingBridge.start(payload);
        };
        void startWidget();
      }
    } else if (shouldRunService) {
      void liveTrackingBridge.update(payload);
    } else {
      activeNotifRef.current = false;
      void liveTrackingBridge.stop();
    }
  }, [
    activeSelection,
    alightAlertProgress,
    alightTripSequence,
    initialDistanceMeters,
    initialEtaSeconds,
    isAlightAlertActive,
    keepWidgetOnExit,
    liveTrackingBridge,
    trackedBuses,
  ]);

  const handleTrackBus = useCallback(
    async (arrival: Arrival) => {
      if (!selectedStop) return;
      triggerLightHaptic();
      await startTracking(
        {
          stop: selectedStop,
          routeId: arrival.routeId,
          routeShortName: arrival.routeShortName,
          routeLongName: arrival.routeLongName,
          tripHeadsign: arrival.tripHeadsign,
          shapeId: arrival.shapeId,
          directionId: arrival.directionId,
          preferredTripId: arrival.tripId,
        },
        trackingProvider,
        transitRepo,
        nowProvider()
      );
    },
    [nowProvider, selectedStop, startTracking, trackingProvider, transitRepo]
  );

  const handleTrackArrivalAtStop = useCallback(
    async (stop: Stop, arrival: Arrival) => {
      triggerLightHaptic();
      await startTracking(
        {
          stop,
          routeId: arrival.routeId,
          routeShortName: arrival.routeShortName,
          routeLongName: arrival.routeLongName,
          tripHeadsign: arrival.tripHeadsign,
          shapeId: arrival.shapeId,
          directionId: arrival.directionId,
          preferredTripId: arrival.tripId,
        },
        trackingProvider,
        transitRepo,
        nowProvider()
      );
    },
    [nowProvider, startTracking, trackingProvider, transitRepo]
  );

  const handleExitFocus = useCallback(() => {
    triggerLightHaptic();
    stopTracking();
  }, [stopTracking]);

  const handleTrackItineraryBus = useCallback(
    async (itinerary: PlannedItinerary) => {
      const busLeg = itinerary.legs.find((l): l is BusLeg => l.kind === 'bus');
      if (!busLeg) return;
      triggerLightHaptic();
      closePlanner();
      selectStop(busLeg.boardStop, busLeg.routeId, busLeg.directionId);
      await startTracking(
        {
          stop: busLeg.boardStop,
          routeId: busLeg.routeId,
          routeShortName: busLeg.routeShortName,
          routeLongName: busLeg.routeLongName,
          tripHeadsign: busLeg.tripHeadsign,
          shapeId: busLeg.shapeId,
          directionId: busLeg.directionId,
          preferredTripId: busLeg.tripId,
        },
        trackingProvider,
        transitRepo,
        nowProvider()
      );
    },
    [closePlanner, nowProvider, selectStop, startTracking, trackingProvider, transitRepo]
  );

  const handleTrackNearbyDeparture = useCallback(
    async (group: NearbyDepartureGroup) => {
      triggerLightHaptic();
      closeNearby?.();
      selectStop(group.primary.stop, group.routeId, group.directionId);
      await startTracking(
        {
          stop: group.primary.stop,
          routeId: group.routeId,
          routeShortName: group.routeShortName,
          routeLongName: group.routeLongName,
          tripHeadsign: group.tripHeadsign,
          shapeId: group.primary.arrival.shapeId,
          directionId: group.directionId,
          preferredTripId: group.primary.arrival.tripId,
        },
        trackingProvider,
        transitRepo,
        nowProvider()
      );
    },
    [closeNearby, nowProvider, selectStop, startTracking, trackingProvider, transitRepo]
  );

  const handleToggleKeepWidgetOnExit = useCallback(() => {
    triggerLightHaptic();
    toggleKeepWidgetOnExit();
  }, [toggleKeepWidgetOnExit]);

  return {
    activeSelection,
    trackedBuses,
    activeShape,
    initialEtaSeconds,
    initialDistanceMeters,
    keepWidgetOnExit,
    isInPipMode,
    stopTracking,
    handleTrackBus,
    handleTrackArrivalAtStop,
    handleExitFocus,
    handleTrackItineraryBus,
    handleTrackNearbyDeparture,
    handleToggleKeepWidgetOnExit,
  };
}
