import { computeApproachProgress } from '@/domain/tracking/computeApproachProgress';

describe('computeApproachProgress', () => {
  it('calcula barra contínua de 5% até 100% conforme distância/ETA diminui até a chegada', () => {
    const start = computeApproachProgress({
      routeShortName: '2920',
      stopName: 'Praça do Derby',
      etaSeconds: 600,
      distanceMeters: 2000,
      initialEtaSeconds: 600,
      initialDistanceMeters: 2000,
      source: 'estimated_traffic',
      trafficLabel: 'Trânsito moderado',
    });
    expect(start.progressPercent).toBe(5);
    expect(start.etaLabel).toBe('10 min');
    expect(start.distanceLabel).toBe('2,0 km');
    expect(start.statusText).toBe('A 10 min · 2,0 km · Trânsito moderado');
    expect(start.sourceShortLabel).toBe('Estimado');
    expect(start.isArriving).toBe(false);

    const mid = computeApproachProgress({
      routeShortName: '2920',
      stopName: 'Praça do Derby',
      etaSeconds: 300,
      distanceMeters: 1000,
      initialEtaSeconds: 600,
      initialDistanceMeters: 2000,
      source: 'realtime',
    });
    expect(mid.progressPercent).toBe(50);
    expect(mid.sourceShortLabel).toBe('Tempo Real');

    const arrivingByEta = computeApproachProgress({
      routeShortName: '2920',
      stopName: 'Praça do Derby',
      etaSeconds: 45,
      distanceMeters: 140,
      initialEtaSeconds: 600,
      initialDistanceMeters: 2000,
      source: 'estimated_schedule',
    });
    expect(arrivingByEta.progressPercent).toBe(100);
    expect(arrivingByEta.isArriving).toBe(true);
    expect(arrivingByEta.etaLabel).toBe('Chegando');
    expect(arrivingByEta.statusText).toBe('Ônibus na parada');

    const arrivingByDist = computeApproachProgress({
      routeShortName: '2920',
      stopName: 'Praça do Derby',
      etaSeconds: 80,
      distanceMeters: 75,
      initialEtaSeconds: 600,
      initialDistanceMeters: 2000,
      source: 'estimated_schedule',
    });
    expect(arrivingByDist.progressPercent).toBe(100);
    expect(arrivingByDist.isArriving).toBe(true);
  });
});
