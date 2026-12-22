import type { TrackedBus } from '@/domain/models/transit';

export interface BusMarkerViewModel {
  tripId: string;
  lat: number;
  lon: number;
  label: string;
  bearingDegrees: number;
  pointerRotationDegrees: number;
  iconRotationDegrees: 0;
  isRealtime: boolean;
}

export function normalizeBearingDegrees(bearing: number): number {
  if (!Number.isFinite(bearing)) {
    return 0;
  }
  const mod = bearing % 360;
  return mod < 0 ? mod + 360 : mod;
}

export function formatBusMarkerLabel(routeShortName: string): string {
  return routeShortName.trim();
}

export function buildBusMarkerViewModel(bus: TrackedBus): BusMarkerViewModel {
  const bearingDegrees = normalizeBearingDegrees(bus.bearing);
  return {
    tripId: bus.tripId,
    lat: bus.lat,
    lon: bus.lon,
    label: formatBusMarkerLabel(bus.routeShortName),
    bearingDegrees,
    pointerRotationDegrees: bearingDegrees,
    // O puck e o ícone do ônibus permanecem sempre na vertical para não inverter texto/símbolo
    iconRotationDegrees: 0,
    isRealtime: bus.source === 'realtime',
  };
}
