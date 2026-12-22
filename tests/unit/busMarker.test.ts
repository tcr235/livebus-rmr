import {
  buildBusMarkerViewModel,
  formatBusMarkerLabel,
  normalizeBearingDegrees,
} from '@/domain/geo/busMarker';
import type { TrackedBus } from '@/domain/models/transit';

describe('BusFocusMarker helpers (bearing e orientação)', () => {
  it('normaliza bearing para o intervalo [0, 360)', () => {
    expect(normalizeBearingDegrees(0)).toBe(0);
    expect(normalizeBearingDegrees(90)).toBe(90);
    expect(normalizeBearingDegrees(360)).toBe(0);
    expect(normalizeBearingDegrees(-45)).toBe(315);
    expect(normalizeBearingDegrees(725)).toBe(5);
    expect(normalizeBearingDegrees(Number.NaN)).toBe(0);
    expect(normalizeBearingDegrees(Number.POSITIVE_INFINITY)).toBe(0);
  });

  it('mantém o ícone do ônibus sempre na vertical (0°) enquanto o ponteiro segue o bearing', () => {
    const bus: TrackedBus = {
      tripId: 'T_SOUTH',
      routeId: 'R2920',
      routeShortName: ' 2920 ',
      tripHeadsign: 'TI CDU',
      shapeId: 'SH_1',
      lat: -8.0545,
      lon: -34.8989,
      bearing: 185,
      progress: 0.45,
      distanceToTargetMeters: 850,
      etaSeconds: 240,
      status: 'in_transit',
      source: 'estimated_traffic',
      sourceLabel: 'Estimado · Trânsito',
      trafficLevel: 'moderate',
      trafficLabel: 'Trânsito moderado',
    };

    const vm = buildBusMarkerViewModel(bus);
    expect(formatBusMarkerLabel(' 2920 ')).toBe('2920');
    expect(vm.label).toBe('2920');
    expect(vm.bearingDegrees).toBe(185);
    expect(vm.pointerRotationDegrees).toBe(185);
    expect(vm.iconRotationDegrees).toBe(0);
    expect(vm.isRealtime).toBe(false);
  });
});
