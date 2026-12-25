import type { StopCategory } from '@/domain/models/transit';

export const WIDGET_SOURCE_LABEL = 'Estimado · Tabela' as const;
export const WIDGET_MAX_STOPS = 2;
export const WIDGET_MAX_ROUTES = 2;
export const WIDGET_MAX_DEPARTURES_PER_STOP = 3;
export const WIDGET_DEFAULT_WINDOW_MINUTES = 180;
export const WIDGET_REFRESH_INTERVAL_MINUTES = 15;
export const WIDGET_CONFIG_PREF_KEY = 'favorites_widget_config_v1';

export interface WidgetConfig {
  selectedStopIds: string[];
  onlyFavoriteRoutes: boolean;
  selectedRouteIds: string[];
}

export interface WidgetDepartureItem {
  tripId: string;
  routeId: string;
  routeShortName: string;
  tripHeadsign: string;
  directionId: number;
  stopId: string;
  shapeId: string | null;
  arrivalSeconds: number;
  scheduledTime: string;
  etaSeconds: number;
  etaLabel: string;
  isPostMidnightService: boolean;
  focusDeepLink: string;
}

export interface WidgetStopBlock {
  stopId: string;
  stopName: string;
  stopCategory: StopCategory;
  departures: WidgetDepartureItem[];
  stopDeepLink: string;
}

export type WidgetEmptyReason = 'no_favorites' | 'no_upcoming_departures' | null;

export interface WidgetPayload {
  sourceLabel: typeof WIDGET_SOURCE_LABEL;
  updatedAtIso: string;
  updatedTimeLabel: string;
  isEmpty: boolean;
  emptyReason: WidgetEmptyReason;
  emptyMessage: string | null;
  configureDeepLink: string;
  blocks: WidgetStopBlock[];
}

export type WidgetDeepLinkTarget =
  | {
      kind: 'stop';
      stopId: string;
      routeId?: string | null;
      directionId?: number | null;
    }
  | {
      kind: 'focus';
      stopId: string;
      routeId: string;
      directionId?: number | null;
      tripId?: string | null;
    }
  | {
      kind: 'widget-config';
    }
  | {
      kind: 'saved-place';
      placeKind: 'home' | 'work';
    };
