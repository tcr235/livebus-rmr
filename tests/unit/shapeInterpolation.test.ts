import { initialBearingDegrees } from '@/domain/geo/haversine';
import { interpolateTripPosition } from '@/domain/geo/shapeInterpolation';
import type { ShapePoint, StopTime } from '@/domain/models/transit';

describe('Shape Interpolation & Bearing Engine', () => {
  const stopCoords = new Map<string, { lat: number; lon: number }>([
    ['S1', { lat: -8.0, lon: -34.9 }],
    ['S2', { lat: -8.0, lon: -34.89 }],
    ['S3', { lat: -8.01, lon: -34.89 }],
  ]);

  const shapeWithDist: ShapePoint[] = [
    { shapeId: 'SH1', lat: -8.0, lon: -34.9, sequence: 1, distTraveled: 0 },
    { shapeId: 'SH1', lat: -8.0, lon: -34.89, sequence: 2, distTraveled: 1100 },
    { shapeId: 'SH1', lat: -8.01, lon: -34.89, sequence: 3, distTraveled: 2210 },
  ];

  const shapeWithoutDist: ShapePoint[] = shapeWithDist.map((pt) => ({
    ...pt,
    distTraveled: null,
  }));

  const stopTimesWithDist: StopTime[] = [
    { tripId: 'T1', stopId: 'S1', arrivalSeconds: 36000, departureSeconds: 36000, stopSequence: 1, shapeDistTraveled: 0 },
    { tripId: 'T1', stopId: 'S2', arrivalSeconds: 36300, departureSeconds: 36300, stopSequence: 2, shapeDistTraveled: 1100 },
    { tripId: 'T1', stopId: 'S3', arrivalSeconds: 36600, departureSeconds: 36600, stopSequence: 3, shapeDistTraveled: 2210 },
  ];

  const stopTimesWithoutDist: StopTime[] = stopTimesWithDist.map((st) => ({
    ...st,
    shapeDistTraveled: null,
  }));

  it('interpola exatamente ao longo de shape_dist_traveled aplicando atraso de trânsito', () => {
    // 10:02:30 (36150) sem atraso seria 50% do trecho S1->S2; com 60s de atraso, tEff = 36090 (30%)
    const pos = interpolateTripPosition({
      stopTimes: stopTimesWithDist,
      stopCoords,
      shape: shapeWithDist,
      targetStopSequence: 3,
      tNowSeconds: 36150,
      delaySeconds: 60,
    });

    expect(pos).not.toBeNull();
    expect(pos!.status).toBe('in_transit');
    expect(pos!.lon).toBeCloseTo(-34.897, 4);
    expect(pos!.lat).toBeCloseTo(-8.0, 5);
    expect(pos!.bearing).toBeGreaterThan(85);
    expect(pos!.bearing).toBeLessThan(95);
    expect(pos!.etaSeconds).toBe(36600 + 60 - 36150);
  });

  it('projeta e interpola corretamente quando shape_dist_traveled é nulo', () => {
    // 10:07:30 (36450), atraso 0 -> 50% entre S2 (-8.00, -34.89) e S3 (-8.01, -34.89) -> rumo Sul (~180°)
    const pos = interpolateTripPosition({
      stopTimes: stopTimesWithoutDist,
      stopCoords,
      shape: shapeWithoutDist,
      targetStopSequence: 3,
      tNowSeconds: 36450,
      delaySeconds: 0,
    });

    expect(pos).not.toBeNull();
    expect(pos!.lat).toBeCloseTo(-8.005, 4);
    expect(pos!.lon).toBeCloseTo(-34.89, 4);
    expect(pos!.bearing).toBeGreaterThan(175);
    expect(pos!.bearing).toBeLessThan(185);
  });

  it('mantém veículo visível no terminal inicial com status awaiting_departure antes da saída', () => {
    const pos = interpolateTripPosition({
      stopTimes: stopTimesWithDist,
      stopCoords,
      shape: shapeWithDist,
      targetStopSequence: 3,
      tNowSeconds: 35700,
      delaySeconds: 0,
    });

    expect(pos).not.toBeNull();
    expect(pos!.status).toBe('awaiting_departure');
    expect(pos!.progress).toBe(0);
    expect(pos!.lat).toBeCloseTo(-8.0, 5);
    expect(pos!.lon).toBeCloseTo(-34.9, 5);
    expect(pos!.etaSeconds).toBe(900);
  });

  it('trata paradas consecutivas com o mesmo timestamp sem NaN ou divisão por zero', () => {
    const sameTimestampStops: StopTime[] = [
      { tripId: 'T2', stopId: 'S1', arrivalSeconds: 36000, departureSeconds: 36000, stopSequence: 1, shapeDistTraveled: 0 },
      { tripId: 'T2', stopId: 'S2', arrivalSeconds: 36000, departureSeconds: 36000, stopSequence: 2, shapeDistTraveled: 1100 },
      { tripId: 'T2', stopId: 'S3', arrivalSeconds: 36300, departureSeconds: 36300, stopSequence: 3, shapeDistTraveled: 2210 },
    ];

    const pos = interpolateTripPosition({
      stopTimes: sameTimestampStops,
      stopCoords,
      shape: shapeWithDist,
      targetStopSequence: 3,
      tNowSeconds: 36000,
      delaySeconds: 0,
    });

    expect(pos).not.toBeNull();
    expect(Number.isFinite(pos!.lat)).toBe(true);
    expect(Number.isFinite(pos!.lon)).toBe(true);
    expect(Number.isFinite(pos!.bearing)).toBe(true);
  });

  it('suporta viagem da madrugada cruzando meia-noite (00:20 em serviço 24:20)', () => {
    const postMidnightStops: StopTime[] = [
      { tripId: 'TN', stopId: 'S1', arrivalSeconds: 24 * 3600 + 600, departureSeconds: 24 * 3600 + 600, stopSequence: 1, shapeDistTraveled: 0 },
      { tripId: 'TN', stopId: 'S2', arrivalSeconds: 24 * 3600 + 1800, departureSeconds: 24 * 3600 + 1800, stopSequence: 2, shapeDistTraveled: 1100 },
    ];

    const pos = interpolateTripPosition({
      stopTimes: postMidnightStops,
      stopCoords,
      shape: shapeWithDist,
      targetStopSequence: 2,
      tNowSeconds: 24 * 3600 + 1200, // 00:20 do dia seguinte === 24:20
      delaySeconds: 0,
    });

    expect(pos).not.toBeNull();
    expect(pos!.lon).toBeCloseTo(-34.895, 4);
    expect(pos!.etaSeconds).toBe(600);
  });

  it('calcula bearing cardinal corretamente (Norte=0, Leste~90, Sul=180, Oeste~270)', () => {
    expect(initialBearingDegrees(-8.0, -34.9, -7.99, -34.9)).toBeCloseTo(0, 0);
    expect(initialBearingDegrees(-8.0, -34.9, -8.0, -34.89)).toBeCloseTo(90, 0);
    expect(initialBearingDegrees(-8.0, -34.9, -8.01, -34.9)).toBeCloseTo(180, 0);
    expect(initialBearingDegrees(-8.0, -34.9, -8.0, -34.91)).toBeCloseTo(270, 0);
  });
});
