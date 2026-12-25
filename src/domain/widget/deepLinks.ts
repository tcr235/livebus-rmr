import type { WidgetDeepLinkTarget } from './types';

export const WIDGET_DEEP_LINK_SCHEME = 'busaormr';

function firstParam(value: string | string[] | undefined): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (Array.isArray(value) && typeof value[0] === 'string') {
    const trimmed = value[0].trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  return null;
}

function parseDirectionId(raw: string | null): number | null {
  if (raw === null) return null;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 0) return null;
  return parsed;
}

export function buildStopWidgetDeepLink(
  stopId: string,
  routeId?: string | null,
  directionId?: number | null
): string {
  const params = new URLSearchParams();
  params.set('action', 'stop');
  params.set('stopId', stopId);
  if (routeId) params.set('routeId', routeId);
  if (typeof directionId === 'number' && Number.isInteger(directionId)) {
    params.set('directionId', String(directionId));
  }
  return `${WIDGET_DEEP_LINK_SCHEME}:///?${params.toString()}`;
}

export function buildFocusWidgetDeepLink(input: {
  stopId: string;
  routeId: string;
  directionId?: number | null;
  tripId?: string | null;
}): string {
  const params = new URLSearchParams();
  params.set('action', 'focus');
  params.set('stopId', input.stopId);
  params.set('routeId', input.routeId);
  if (typeof input.directionId === 'number' && Number.isInteger(input.directionId)) {
    params.set('directionId', String(input.directionId));
  }
  if (input.tripId) {
    params.set('tripId', input.tripId);
  }
  return `${WIDGET_DEEP_LINK_SCHEME}:///?${params.toString()}`;
}

export function buildWidgetConfigDeepLink(): string {
  return `${WIDGET_DEEP_LINK_SCHEME}:///widget-config`;
}

export function buildSavedPlaceDeepLink(placeKind: 'home' | 'work'): string {
  const params = new URLSearchParams({ action: 'go', place: placeKind });
  return `${WIDGET_DEEP_LINK_SCHEME}:///?${params.toString()}`;
}

export function parseWidgetRouteParams(
  params: Record<string, string | string[] | undefined>
): WidgetDeepLinkTarget | null {
  const action = firstParam(params.action);
  const stopId = firstParam(params.stopId);
  const routeId = firstParam(params.routeId);
  const tripId = firstParam(params.tripId);
  const directionId = parseDirectionId(firstParam(params.directionId));
  const place = firstParam(params.place)?.toLowerCase();

  if (action === 'widget-config') {
    return { kind: 'widget-config' };
  }

  if (action === 'go' && (place === 'home' || place === 'work')) {
    return { kind: 'saved-place', placeKind: place };
  }

  if (action === 'focus' && stopId && routeId) {
    return {
      kind: 'focus',
      stopId,
      routeId,
      directionId,
      tripId,
    };
  }

  if (action === 'stop' && stopId) {
    return {
      kind: 'stop',
      stopId,
      routeId,
      directionId,
    };
  }

  return null;
}

export function parseWidgetDeepLink(url: string): WidgetDeepLinkTarget | null {
  if (!url || typeof url !== 'string') return null;
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return null;
  }

  const scheme = parsed.protocol.replace(/:$/, '').toLowerCase();
  if (scheme !== WIDGET_DEEP_LINK_SCHEME) {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  const path = parsed.pathname.replace(/^\/+|\/+$/g, '').toLowerCase();

  if (host === 'widget-config' || path === 'widget-config') {
    return { kind: 'widget-config' };
  }

  const params: Record<string, string | undefined> = {};
  parsed.searchParams.forEach((value, key) => {
    params[key] = value;
  });

  if (!params.action) {
    if (host === 'stop' || path === 'stop') {
      params.action = 'stop';
    } else if (host === 'focus' || path === 'focus') {
      params.action = 'focus';
    }
  }

  return parseWidgetRouteParams(params);
}

export function getWidgetDeepLinkKey(target: WidgetDeepLinkTarget): string {
  if (target.kind === 'widget-config') {
    return 'widget-config';
  }
  if (target.kind === 'saved-place') {
    return `go:${target.placeKind}`;
  }
  if (target.kind === 'stop') {
    return `stop:${target.stopId}:${target.routeId ?? ''}:${target.directionId ?? ''}`;
  }
  return `focus:${target.stopId}:${target.routeId}:${target.directionId ?? ''}:${target.tripId ?? ''}`;
}
