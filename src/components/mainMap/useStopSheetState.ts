import { useCallback, useEffect, useState } from 'react';

import type { DayType } from '@/domain/gtfs/dayType';
import type { TransitRepository } from '@/data/db/transitRepository';
import type { Arrival, Route, ScheduleEntry, Stop } from '@/domain/models/transit';

import { triggerLightHaptic } from './haptics';

interface UseStopSheetStateParams {
  transitRepo: TransitRepository;
  selectedStop: Stop | null;
  preselectedRouteId: string | null;
  preselectedDirectionId: number | null;
  nowProvider: () => Date;
}

export function useStopSheetState({
  transitRepo,
  selectedStop,
  preselectedRouteId,
  preselectedDirectionId,
  nowProvider,
}: UseStopSheetStateParams) {
  const [stopRoutes, setStopRoutes] = useState<Route[]>([]);
  const [arrivals, setArrivals] = useState<Arrival[]>([]);
  const [fullSchedule, setFullSchedule] = useState<ScheduleEntry[]>([]);
  const [sheetLoading, setSheetLoading] = useState(false);
  const [onlyFavorites, setOnlyFavorites] = useState(false);

  const stopSelectionKey = `${selectedStop?.stopId ?? ''}|${preselectedRouteId ?? ''}|${preselectedDirectionId ?? ''}`;
  const [sheetFilters, setSheetFilters] = useState<{
    key: string;
    routeId: string | null;
    directionId: number | null;
    showFullSchedule: boolean;
  }>({
    key: '',
    routeId: null,
    directionId: null,
    showFullSchedule: false,
  });
  const [scheduleDay, setScheduleDay] = useState<{ key: string; dayType: DayType }>({
    key: '',
    dayType: 'today',
  });

  const selectedRouteId =
    sheetFilters.key === stopSelectionKey ? sheetFilters.routeId : preselectedRouteId;
  const selectedDirectionId =
    sheetFilters.key === stopSelectionKey ? sheetFilters.directionId : preselectedDirectionId;
  const showFullSchedule =
    sheetFilters.key === stopSelectionKey ? sheetFilters.showFullSchedule : false;

  const scheduleDayType: DayType =
    scheduleDay.key === stopSelectionKey ? scheduleDay.dayType : 'today';

  // Carrega linhas e chegadas da parada selecionada (respeitando filtro opcional de sentido)
  useEffect(() => {
    if (!selectedStop) {
      return;
    }

    let cancelled = false;
    const loadStopData = async () => {
      setSheetLoading(true);
      const now = nowProvider();
      const [routes, nextArrivals] = await Promise.all([
        transitRepo.getRoutesForStop(selectedStop.stopId),
        transitRepo.getUpcomingArrivalsForStop(selectedStop.stopId, now, {
          directionId: typeof selectedDirectionId === 'number' ? selectedDirectionId : undefined,
          windowMinutes: 90,
          limit: 30,
        }),
      ]);
      if (cancelled) return;
      setStopRoutes(routes);
      setArrivals(nextArrivals);
      setSheetLoading(false);
    };

    void loadStopData();
    return () => {
      cancelled = true;
    };
  }, [nowProvider, selectedDirectionId, selectedStop, transitRepo]);

  // Carrega grade completa do dia quando o toggle está ativo
  useEffect(() => {
    if (!selectedStop || !showFullSchedule) {
      return;
    }
    const targetRoute = stopRoutes.find((r) => r.routeId === selectedRouteId) ?? stopRoutes[0];
    if (!targetRoute) {
      return;
    }

    let cancelled = false;
    const loadGrid = async () => {
      const entries = await transitRepo.getFullDayScheduleForStopLine(
        selectedStop.stopId,
        targetRoute.routeId,
        nowProvider(),
        typeof selectedDirectionId === 'number' ? selectedDirectionId : undefined,
        scheduleDayType
      );
      if (!cancelled) {
        setFullSchedule(entries);
      }
    };
    void loadGrid();
    return () => {
      cancelled = true;
    };
  }, [
    nowProvider,
    scheduleDayType,
    selectedDirectionId,
    selectedRouteId,
    selectedStop,
    showFullSchedule,
    stopRoutes,
    transitRepo,
  ]);

  const handleSelectRoute = useCallback(
    (routeId: string | null) => {
      triggerLightHaptic();
      setSheetFilters({
        key: stopSelectionKey,
        routeId,
        directionId:
          routeId === null || routeId !== preselectedRouteId ? null : selectedDirectionId,
        showFullSchedule,
      });
      setOnlyFavorites(false);
    },
    [preselectedRouteId, selectedDirectionId, showFullSchedule, stopSelectionKey]
  );

  const handleToggleOnlyFavorites = useCallback(() => {
    triggerLightHaptic();
    setOnlyFavorites((prev) => !prev);
  }, []);

  const handleToggleFullSchedule = useCallback(() => {
    triggerLightHaptic();
    setSheetFilters({
      key: stopSelectionKey,
      routeId: selectedRouteId,
      directionId: selectedDirectionId,
      showFullSchedule: !showFullSchedule,
    });
  }, [selectedDirectionId, selectedRouteId, showFullSchedule, stopSelectionKey]);

  const handleSelectScheduleDayType = useCallback(
    (dayType: DayType) => {
      triggerLightHaptic();
      setScheduleDay({ key: stopSelectionKey, dayType });
    },
    [stopSelectionKey]
  );

  return {
    scheduleDayType,
    handleSelectScheduleDayType,
    stopRoutes,
    arrivals,
    fullSchedule,
    sheetLoading,
    onlyFavorites,
    selectedRouteId,
    showFullSchedule,
    handleSelectRoute,
    handleToggleOnlyFavorites,
    handleToggleFullSchedule,
  };
}
