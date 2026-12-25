import { create } from 'zustand';

import type { TransitRepository } from '@/data/db/transitRepository';
import {
  createInitialAlightProgress,
  evaluateAlightAlertStep,
  prepareAlightRouteGeometry,
} from '@/domain/alightAlert/proximityEngine';
import type {
  AlightAlertEvent,
  AlightMonitorProgress,
  AlightStopOption,
  AlightTripSequence,
  GpsFix,
  PreparedAlightRouteGeometry,
} from '@/domain/alightAlert/types';

export type AlightPickerSource = 'focus' | 'planner';
export type AlightGpsStatus = 'idle' | 'watching' | 'error';

export interface OpenPickerForTripParams {
  source: AlightPickerSource;
  routeId: string;
  directionId?: number;
  tripId?: string | null;
  shapeId?: string | null;
  boardStopId: string;
  defaultTargetStopId?: string | null;
}

export interface AlightAlertState {
  isPickerOpen: boolean;
  pickerSource: AlightPickerSource | null;
  isLoadingSequence: boolean;
  sequenceError: string | null;
  tripSequence: AlightTripSequence | null;
  selectedTargetStop: AlightStopOption | null;

  isActive: boolean;
  permissionDenied: boolean;
  gpsStatus: AlightGpsStatus;
  gpsError: string | null;
  geometry: PreparedAlightRouteGeometry | null;
  progress: AlightMonitorProgress | null;
  lastEvent: AlightAlertEvent | null;
  requestSeq: number;

  openPickerForTrip: (
    params: OpenPickerForTripParams,
    transitRepo: TransitRepository
  ) => Promise<void>;
  closePicker: () => void;
  selectTargetStop: (stop: AlightStopOption | null) => void;
  activateAlert: (overrideTargetStop?: AlightStopOption | null) => boolean;
  processGpsFix: (fix: GpsFix) => AlightAlertEvent[];
  setGpsPermissionDenied: (denied: boolean) => void;
  setGpsError: (error: string | null) => void;
  cancelAlert: () => void;
  reset: () => void;
}

export const useAlightAlertStore = create<AlightAlertState>((set, get) => ({
  isPickerOpen: false,
  pickerSource: null,
  isLoadingSequence: false,
  sequenceError: null,
  tripSequence: null,
  selectedTargetStop: null,

  isActive: false,
  permissionDenied: false,
  gpsStatus: 'idle',
  gpsError: null,
  geometry: null,
  progress: null,
  lastEvent: null,
  requestSeq: 0,

  openPickerForTrip: async (params, transitRepo) => {
    const seq = get().requestSeq + 1;
    set({
      isPickerOpen: true,
      pickerSource: params.source,
      isLoadingSequence: true,
      sequenceError: null,
      requestSeq: seq,
    });

    try {
      const sequence = await transitRepo.getTripStopSequence({
        routeId: params.routeId,
        directionId: params.directionId,
        tripId: params.tripId,
        shapeId: params.shapeId,
        boardStopId: params.boardStopId,
      });

      if (get().requestSeq !== seq) {
        return;
      }

      if (!sequence || sequence.stops.length === 0) {
        set({
          tripSequence: sequence,
          selectedTargetStop: null,
          isLoadingSequence: false,
          sequenceError: 'Não há paradas posteriores cadastradas para esta viagem.',
        });
        return;
      }

      const defaultTarget = params.defaultTargetStopId
        ? sequence.stops.find((s) => s.stopId === params.defaultTargetStopId) ?? null
        : null;

      set({
        tripSequence: sequence,
        selectedTargetStop: defaultTarget,
        isLoadingSequence: false,
        sequenceError: null,
      });
    } catch (err) {
      if (get().requestSeq !== seq) {
        return;
      }
      set({
        tripSequence: null,
        selectedTargetStop: null,
        isLoadingSequence: false,
        sequenceError:
          err instanceof Error
            ? err.message
            : 'Erro ao carregar sequência oficial de paradas.',
      });
    }
  },

  closePicker: () =>
    set((state) => ({
      isPickerOpen: false,
      isLoadingSequence: false,
      sequenceError: null,
      requestSeq: state.requestSeq + 1,
    })),

  selectTargetStop: (stop) => set({ selectedTargetStop: stop }),

  activateAlert: (overrideTargetStop) => {
    const sequence = get().tripSequence;
    const target = overrideTargetStop ?? get().selectedTargetStop;
    if (!sequence || !target) {
      return false;
    }

    const geometry = prepareAlightRouteGeometry({
      sequence,
      targetStopSequence: target.stopSequence,
    });
    const initialProgress = createInitialAlightProgress(geometry);

    set({
      selectedTargetStop: target,
      isPickerOpen: false,
      isActive: true,
      permissionDenied: false,
      gpsStatus: 'watching',
      gpsError: null,
      geometry,
      progress: initialProgress,
      lastEvent: null,
    });
    return true;
  },

  processGpsFix: (fix) => {
    const { isActive, geometry, progress } = get();
    if (!isActive || !geometry || !progress) {
      return [];
    }

    const result = evaluateAlightAlertStep(geometry, progress, fix);
    const latestEvent =
      result.events.length > 0 ? result.events[result.events.length - 1]! : get().lastEvent;

    set({
      progress: result.state,
      lastEvent: latestEvent,
      gpsStatus: 'watching',
      gpsError: null,
    });
    return result.events;
  },

  setGpsPermissionDenied: (denied) =>
    set({
      permissionDenied: denied,
      gpsStatus: denied ? 'error' : 'watching',
      gpsError: denied
        ? 'Permissão de localização necessária para o alerta de desembarque.'
        : null,
    }),

  setGpsError: (error) =>
    set({
      gpsStatus: error ? 'error' : 'watching',
      gpsError: error,
    }),

  cancelAlert: () =>
    set({
      isActive: false,
      isPickerOpen: false,
      permissionDenied: false,
      gpsStatus: 'idle',
      gpsError: null,
      geometry: null,
      progress: null,
      lastEvent: null,
    }),

  reset: () =>
    set({
      isPickerOpen: false,
      pickerSource: null,
      isLoadingSequence: false,
      sequenceError: null,
      tripSequence: null,
      selectedTargetStop: null,
      isActive: false,
      permissionDenied: false,
      gpsStatus: 'idle',
      gpsError: null,
      geometry: null,
      progress: null,
      lastEvent: null,
      requestSeq: 0,
    }),
}));
