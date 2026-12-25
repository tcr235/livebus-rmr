import { formatSecondsToHHMM, getRecifeDateTimeParts, getRecifeServiceContexts } from '@/domain/gtfs/time';
import type { Arrival, Stop } from '@/domain/models/transit';

import {
  buildFocusWidgetDeepLink,
  buildStopWidgetDeepLink,
  buildWidgetConfigDeepLink,
} from './deepLinks';
import {
  WIDGET_MAX_DEPARTURES_PER_STOP,
  WIDGET_MAX_ROUTES,
  WIDGET_MAX_STOPS,
  WIDGET_SOURCE_LABEL,
  type WidgetConfig,
  type WidgetDepartureItem,
  type WidgetPayload,
  type WidgetStopBlock,
} from './types';

export const DEFAULT_WIDGET_CONFIG: WidgetConfig = {
  selectedStopIds: [],
  onlyFavoriteRoutes: false,
  selectedRouteIds: [],
};

export interface WidgetStopArrivalsInput {
  stop: Stop;
  arrivals: readonly Arrival[];
  fromRouteFallback?: boolean;
}

export interface BuildWidgetPayloadInput {
  now: Date;
  config?: Partial<WidgetConfig> | null;
  favoriteStopIds: readonly string[];
  favoriteRouteIds: readonly string[];
  stopArrivals: readonly WidgetStopArrivalsInput[];
  maxStops?: number;
  maxDeparturesPerStop?: number;
}

function dedupeStrings(values: readonly string[] | undefined, limit?: number): string[] {
  if (!values) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of values) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
    if (typeof limit === 'number' && result.length >= limit) break;
  }
  return result;
}

export function normalizeWidgetConfig(raw?: Partial<WidgetConfig> | null): WidgetConfig {
  return {
    selectedStopIds: dedupeStrings(raw?.selectedStopIds, WIDGET_MAX_STOPS),
    onlyFavoriteRoutes: Boolean(raw?.onlyFavoriteRoutes),
    selectedRouteIds: dedupeStrings(raw?.selectedRouteIds, WIDGET_MAX_ROUTES),
  };
}

export function parseWidgetConfigJson(raw: string | null): WidgetConfig {
  if (!raw) return { ...DEFAULT_WIDGET_CONFIG, selectedStopIds: [], selectedRouteIds: [] };
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') {
      return { ...DEFAULT_WIDGET_CONFIG, selectedStopIds: [], selectedRouteIds: [] };
    }
    const obj = parsed as Partial<WidgetConfig>;
    return normalizeWidgetConfig({
      selectedStopIds: Array.isArray(obj.selectedStopIds) ? obj.selectedStopIds : [],
      onlyFavoriteRoutes: Boolean(obj.onlyFavoriteRoutes),
      selectedRouteIds: Array.isArray(obj.selectedRouteIds) ? obj.selectedRouteIds : [],
    });
  } catch {
    return { ...DEFAULT_WIDGET_CONFIG, selectedStopIds: [], selectedRouteIds: [] };
  }
}

export function serializeWidgetConfig(config: WidgetConfig): string {
  return JSON.stringify(normalizeWidgetConfig(config));
}

export function formatWidgetEtaLabel(etaSeconds: number): string {
  const safe = Math.max(0, Math.floor(etaSeconds));
  if (safe < 60) {
    return 'Agora';
  }
  if (safe < 3600) {
    return `${Math.round(safe / 60)} min`;
  }
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  return `${hours}h${String(mins).padStart(2, '0')}`;
}

/**
 * Calcula o ETA em segundos no fuso America/Recife (UTC-3), respeitando
 * viagens GTFS >= 24:00:00 (86400s) ligadas ao dia de serviço anterior.
 */
export function computeWidgetArrivalEtaSeconds(
  arrivalSeconds: number,
  isPostMidnightService: boolean,
  now: Date
): number {
  const contexts = getRecifeServiceContexts(now);
  const primary = contexts[0]!;
  const carryover = contexts.find((ctx) => ctx.isPostMidnightCarryover);

  if (isPostMidnightService && carryover) {
    return arrivalSeconds - carryover.effectiveSeconds;
  }

  if (arrivalSeconds >= 86400) {
    if (carryover) {
      return arrivalSeconds - carryover.effectiveSeconds;
    }
    // Antes da meia-noite (ex.: 23:45), 24:15:00 está a 30 min à frente do dia de serviço atual
    return arrivalSeconds - primary.effectiveSeconds;
  }

  return arrivalSeconds - primary.effectiveSeconds;
}

export function buildFavoritesWidgetPayload(input: BuildWidgetPayloadInput): WidgetPayload {
  const maxStops = input.maxStops ?? WIDGET_MAX_STOPS;
  const maxDepartures = input.maxDeparturesPerStop ?? WIDGET_MAX_DEPARTURES_PER_STOP;
  const config = normalizeWidgetConfig(input.config);
  const favoriteStopIds = dedupeStrings(input.favoriteStopIds);
  const favoriteRouteIds = dedupeStrings(input.favoriteRouteIds);
  const favoriteRouteSet = new Set(favoriteRouteIds);
  const selectedRouteSet = new Set(config.selectedRouteIds);
  const configureDeepLink = buildWidgetConfigDeepLink();

  const recifeNow = getRecifeDateTimeParts(input.now);
  const updatedTimeLabel = formatSecondsToHHMM(recifeNow.secondsSinceMidnight);
  const updatedAtIso = input.now.toISOString();

  const byStopId = new Map<string, WidgetStopArrivalsInput>();
  for (const entry of input.stopArrivals) {
    if (!byStopId.has(entry.stop.stopId)) {
      byStopId.set(entry.stop.stopId, entry);
    }
  }

  const configuredPresent = config.selectedStopIds.filter((id) => byStopId.has(id));
  const favoritePresent = favoriteStopIds.filter((id) => byStopId.has(id));
  const fallbackRouteStops = input.stopArrivals
    .filter((entry) => entry.fromRouteFallback)
    .map((entry) => entry.stop.stopId);

  let targetStopIds: string[];
  if (configuredPresent.length > 0) {
    targetStopIds = configuredPresent.slice(0, maxStops);
  } else if (favoritePresent.length > 0) {
    targetStopIds = favoritePresent.slice(0, maxStops);
  } else if (fallbackRouteStops.length > 0 && (favoriteRouteIds.length > 0 || config.selectedRouteIds.length > 0)) {
    targetStopIds = dedupeStrings(fallbackRouteStops, maxStops);
  } else {
    targetStopIds = [];
  }

  if (targetStopIds.length === 0) {
    return {
      sourceLabel: WIDGET_SOURCE_LABEL,
      updatedAtIso,
      updatedTimeLabel,
      isEmpty: true,
      emptyReason: 'no_favorites',
      emptyMessage: 'Favorite paradas ou linhas no Busão RMR para ver as próximas partidas aqui.',
      configureDeepLink,
      blocks: [],
    };
  }

  const blocks: WidgetStopBlock[] = [];
  let totalDepartures = 0;

  for (const stopId of targetStopIds) {
    const entry = byStopId.get(stopId);
    if (!entry) continue;

    const filterRouteSet =
      selectedRouteSet.size > 0
        ? selectedRouteSet
        : (config.onlyFavoriteRoutes || entry.fromRouteFallback) && favoriteRouteSet.size > 0
          ? favoriteRouteSet
          : null;

    const seen = new Set<string>();
    const candidates: { item: WidgetDepartureItem; isFav: boolean }[] = [];

    for (const arr of entry.arrivals) {
      if (filterRouteSet && !filterRouteSet.has(arr.routeId)) {
        continue;
      }

      const key = `${arr.serviceDateStr}:${arr.tripId}:${arr.stopSequence}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const rawEta = computeWidgetArrivalEtaSeconds(
        arr.arrivalSeconds,
        arr.isPostMidnightService,
        input.now
      );
      if (rawEta < -30) continue;

      const etaSeconds = Math.max(0, rawEta);
      const isFav = favoriteRouteSet.has(arr.routeId) || selectedRouteSet.has(arr.routeId);

      candidates.push({
        isFav,
        item: {
          tripId: arr.tripId,
          routeId: arr.routeId,
          routeShortName: arr.routeShortName,
          tripHeadsign: arr.tripHeadsign,
          directionId: arr.directionId,
          stopId: entry.stop.stopId,
          shapeId: arr.shapeId,
          arrivalSeconds: arr.arrivalSeconds,
          scheduledTime: formatSecondsToHHMM(arr.arrivalSeconds),
          etaSeconds,
          etaLabel: formatWidgetEtaLabel(etaSeconds),
          isPostMidnightService: arr.isPostMidnightService || arr.arrivalSeconds >= 86400,
          focusDeepLink: buildFocusWidgetDeepLink({
            stopId: entry.stop.stopId,
            routeId: arr.routeId,
            directionId: arr.directionId,
            tripId: arr.tripId,
          }),
        },
      });
    }

    candidates.sort((a, b) => {
      if (a.item.etaSeconds !== b.item.etaSeconds) {
        return a.item.etaSeconds - b.item.etaSeconds;
      }
      if (a.isFav !== b.isFav) {
        return a.isFav ? -1 : 1;
      }
      if (a.item.arrivalSeconds !== b.item.arrivalSeconds) {
        return a.item.arrivalSeconds - b.item.arrivalSeconds;
      }
      return a.item.routeShortName.localeCompare(b.item.routeShortName);
    });

    const departures = candidates.slice(0, maxDepartures).map((c) => c.item);
    totalDepartures += departures.length;

    const preferredRouteId = filterRouteSet && filterRouteSet.size === 1
      ? Array.from(filterRouteSet)[0]
      : null;

    blocks.push({
      stopId: entry.stop.stopId,
      stopName: entry.stop.stopName,
      stopCategory: entry.stop.stopCategory,
      departures,
      stopDeepLink: buildStopWidgetDeepLink(entry.stop.stopId, preferredRouteId),
    });
  }

  const noDepartures = totalDepartures === 0;
  return {
    sourceLabel: WIDGET_SOURCE_LABEL,
    updatedAtIso,
    updatedTimeLabel,
    isEmpty: noDepartures,
    emptyReason: noDepartures ? 'no_upcoming_departures' : null,
    emptyMessage: noDepartures ? 'Sem partidas previstas nas próximas horas.' : null,
    configureDeepLink,
    blocks,
  };
}
