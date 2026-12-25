import { useCallback, useEffect, useRef } from 'react';
import * as Haptics from 'expo-haptics';

import type { TransitRepository } from '@/data/db/transitRepository';
import type { LiveTrackingBridge } from '@/data/tracking/liveTrackingBridge';
import type { LocationWatchProvider } from '@/data/tracking/locationWatchProvider';
import { buildAlightNotificationPayload } from '@/domain/alightAlert/proximityEngine';
import type { AlightAlertEvent, AlightStopOption } from '@/domain/alightAlert/types';
import type { FocusSelection, TrackedBus } from '@/domain/models/transit';
import type { BusLeg } from '@/domain/routing/types';
import { useAlightAlertStore } from '@/store/alightAlertStore';

import { triggerLightHaptic } from './haptics';

interface UseAlightAlertParams {
  transitRepo: TransitRepository;
  liveTrackingBridge: LiveTrackingBridge;
  locationWatchProvider: LocationWatchProvider;
  isFocusModeActive: boolean;
}

function triggerAlightHaptic(pattern: AlightAlertEvent['hapticPattern']): void {
  switch (pattern) {
    case 'warning':
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(
        () => undefined
      );
      break;
    case 'heavy':
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(
        () => undefined
      );
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => undefined);
      break;
    case 'success':
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
        () => undefined
      );
      break;
    case 'none':
      break;
  }
}

export function useAlightAlert({
  transitRepo,
  liveTrackingBridge,
  locationWatchProvider,
  isFocusModeActive,
}: UseAlightAlertParams) {
  const activeStandaloneNotifRef = useRef(false);

  const {
    isPickerOpen,
    isLoadingSequence,
    sequenceError,
    tripSequence,
    selectedTargetStop,
    isActive,
    permissionDenied,
    gpsError,
    progress,
    lastEvent,
    openPickerForTrip,
    closePicker,
    selectTargetStop,
    activateAlert,
    processGpsFix,
    setGpsPermissionDenied,
    setGpsError,
    cancelAlert,
  } = useAlightAlertStore();

  // Assina encerramento do alerta ou do Foreground Service via notificação Android
  useEffect(() => {
    const unsubDismissed =
      liveTrackingBridge.subscribeAlightAlertDismissed?.(() => {
        cancelAlert();
      }) ?? (() => undefined);

    const unsubStop = liveTrackingBridge.subscribeStopAction(() => {
      if (useAlightAlertStore.getState().isActive) {
        cancelAlert();
      }
    });

    return () => {
      unsubDismissed();
      unsubStop();
    };
  }, [cancelAlert, liveTrackingBridge]);

  // Monitora GPS local (100% offline) enquanto o alerta estiver ativo
  useEffect(() => {
    if (!isActive) {
      return;
    }

    let cancelled = false;
    let stopWatch: (() => void) | null = null;

    const startMonitoring = async () => {
      await liveTrackingBridge.requestNotificationPermission();
      const granted = await locationWatchProvider.requestPermission();
      if (cancelled) return;

      if (!granted) {
        setGpsPermissionDenied(true);
        return;
      }

      stopWatch = await locationWatchProvider.watchPosition(
        (fix) => {
          if (cancelled) return;
          const events = processGpsFix(fix);
          for (const evt of events) {
            triggerAlightHaptic(evt.hapticPattern);
            if (
              evt.kind === 'approaching_alert' ||
              evt.kind === 'imminent_alert' ||
              evt.kind === 'arrived_alert'
            ) {
              const severity =
                evt.kind === 'arrived_alert'
                  ? 'arrived'
                  : evt.kind === 'imminent_alert'
                    ? 'imminent'
                    : 'approaching';
              void liveTrackingBridge.notifyAlightAlert?.({
                title: evt.title,
                body: evt.body,
                severity,
              });
            }
          }
        },
        (message) => {
          if (cancelled) return;
          setGpsError(message);
        }
      );

      if (cancelled && stopWatch) {
        stopWatch();
      }
    };

    void startMonitoring();

    return () => {
      cancelled = true;
      stopWatch?.();
    };
  }, [
    isActive,
    liveTrackingBridge,
    locationWatchProvider,
    processGpsFix,
    setGpsError,
    setGpsPermissionDenied,
  ]);

  // Sincroniza Foreground Service quando o alerta roda fora do Modo Foco
  useEffect(() => {
    if (isFocusModeActive) {
      activeStandaloneNotifRef.current = false;
      return;
    }

    if (!isActive || !progress || !tripSequence) {
      if (activeStandaloneNotifRef.current) {
        activeStandaloneNotifRef.current = false;
        void liveTrackingBridge.stop();
        void liveTrackingBridge.cancelAlightAlert?.();
      }
      return;
    }

    const payload = buildAlightNotificationPayload(tripSequence.routeShortName, progress);
    if (!activeStandaloneNotifRef.current) {
      activeStandaloneNotifRef.current = true;
      void liveTrackingBridge.start(payload);
    } else {
      void liveTrackingBridge.update(payload);
    }
  }, [isActive, isFocusModeActive, liveTrackingBridge, progress, tripSequence]);

  const handleOpenForFocus = useCallback(
    (selection: FocusSelection, primaryBus: TrackedBus | null) => {
      triggerLightHaptic();
      void openPickerForTrip(
        {
          source: 'focus',
          routeId: selection.routeId,
          directionId: selection.directionId,
          tripId: primaryBus?.tripId ?? selection.preferredTripId ?? null,
          shapeId: primaryBus?.shapeId ?? selection.shapeId,
          boardStopId: selection.stop.stopId,
        },
        transitRepo
      );
    },
    [openPickerForTrip, transitRepo]
  );

  const handleOpenForBusLeg = useCallback(
    (leg: BusLeg) => {
      triggerLightHaptic();
      void openPickerForTrip(
        {
          source: 'planner',
          routeId: leg.routeId,
          directionId: leg.directionId,
          tripId: leg.tripId,
          shapeId: leg.shapeId,
          boardStopId: leg.boardStop.stopId,
          defaultTargetStopId: leg.alightStop.stopId,
        },
        transitRepo
      );
    },
    [openPickerForTrip, transitRepo]
  );

  const handleOpenChangeStop = useCallback(() => {
    if (!tripSequence) return;
    triggerLightHaptic();
    void openPickerForTrip(
      {
        source: isFocusModeActive ? 'focus' : 'planner',
        routeId: tripSequence.routeId,
        tripId: tripSequence.tripId,
        shapeId: tripSequence.shapeId,
        boardStopId: tripSequence.boardStopId,
        defaultTargetStopId: selectedTargetStop?.stopId ?? progress?.targetStop.stopId ?? null,
      },
      transitRepo
    );
  }, [
    isFocusModeActive,
    openPickerForTrip,
    progress?.targetStop.stopId,
    selectedTargetStop?.stopId,
    transitRepo,
    tripSequence,
  ]);

  const handleConfirmTarget = useCallback(
    (overrideStop?: AlightStopOption) => {
      const ok = activateAlert(overrideStop);
      if (ok) {
        triggerLightHaptic();
      }
    },
    [activateAlert]
  );

  const handleCancelAlert = useCallback(() => {
    triggerLightHaptic();
    cancelAlert();
    void liveTrackingBridge.cancelAlightAlert?.();
    if (!isFocusModeActive && activeStandaloneNotifRef.current) {
      activeStandaloneNotifRef.current = false;
      void liveTrackingBridge.stop();
    }
  }, [cancelAlert, isFocusModeActive, liveTrackingBridge]);

  return {
    isPickerOpen,
    isLoadingSequence,
    sequenceError,
    tripSequence,
    selectedTargetStop,
    isActive,
    permissionDenied,
    gpsError,
    progress,
    lastEvent,
    closePicker,
    selectTargetStop,
    handleOpenForFocus,
    handleOpenForBusLeg,
    handleOpenChangeStop,
    handleConfirmTarget,
    handleCancelAlert,
  };
}
