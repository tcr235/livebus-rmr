import type { ActiveTripWithStops, TransitRepository } from '@/data/db/transitRepository';
import type { FocusSelection, ShapePoint, Stop, TrafficFactor } from '@/domain/models/transit';
import { EstimatedTrackingProvider } from '@/domain/tracking/estimatedProvider';
import type { TrafficFactorProvider } from '@/domain/tracking/types';

describe('EstimatedTrackingProvider', () => {
  const stopTarget: Stop = {
    stopId: 'S3',
    stopCode: 'P03',
    stopName: 'Estação BRT Derby',
    stopLat: -8.0535,
    stopLon: -34.8976,
    locationType: 0,
    stopCategory: 'brt',
  };

  const selection: FocusSelection = {
    stop: stopTarget,
    routeId: 'R2920',
    routeShortName: '2920',
    routeLongName: 'TI Rio Doce / TI CDU',
    tripHeadsign: 'TI CDU',
    shapeId: 'SH1',
    directionId: 0,
  };

  const shape: ShapePoint[] = [
    { shapeId: 'SH1', lat: -7.9619, lon: -34.8414, sequence: 1, distTraveled: 0 },
    { shapeId: 'SH1', lat: -8.0156, lon: -34.8685, sequence: 2, distTraveled: 6500 },
    { shapeId: 'SH1', lat: -8.0535, lon: -34.8976, sequence: 3, distTraveled: 11800 },
  ];

  const stopCoords = new Map([
    ['S1', { lat: -7.9619, lon: -34.8414 }],
    ['S2', { lat: -8.0156, lon: -34.8685 }],
    ['S3', { lat: -8.0535, lon: -34.8976 }],
  ]);

  function makeTrip(tripId: string, baseSec: number): ActiveTripWithStops {
    return {
      trip: {
        tripId,
        routeId: 'R2920',
        serviceId: 'WEEKDAY',
        tripHeadsign: 'TI CDU',
        directionId: 0,
        shapeId: 'SH1',
      },
      effectiveNowSeconds: 36600,
      targetStopTime: {
        tripId,
        stopId: 'S3',
        arrivalSeconds: baseSec + 1200,
        departureSeconds: baseSec + 1200,
        stopSequence: 3,
        shapeDistTraveled: 11800,
      },
      stopTimes: [
        { tripId, stopId: 'S1', arrivalSeconds: baseSec, departureSeconds: baseSec, stopSequence: 1, shapeDistTraveled: 0 },
        { tripId, stopId: 'S2', arrivalSeconds: baseSec + 600, departureSeconds: baseSec + 600, stopSequence: 2, shapeDistTraveled: 6500 },
        { tripId, stopId: 'S3', arrivalSeconds: baseSec + 1200, departureSeconds: baseSec + 1200, stopSequence: 3, shapeDistTraveled: 11800 },
      ],
      stopCoords,
    };
  }

  it('retorna no máximo os 2 veículos mais próximos ordenados por ETA com selo transparente', async () => {
    const fakeRepo = {
      getActiveTripsForRouteAndStop: jest.fn(async () => [
        makeTrip('T_FAR', 36400),
        makeTrip('T_NEAR', 35700),
        makeTrip('T_MID', 36000),
      ]),
      getShapePoints: jest.fn(async () => shape),
    } as unknown as TransitRepository;

    const trafficProvider: TrafficFactorProvider = {
      getTrafficFactor: async (): Promise<TrafficFactor> => ({
        level: 'moderate',
        factor: 1.18,
        delaySeconds: 180,
        source: 'heuristic',
        label: 'Trânsito moderado',
      }),
    };

    const provider = new EstimatedTrackingProvider(fakeRepo, trafficProvider);
    const buses = await provider.getTrackedBuses({
      selection,
      now: new Date('2026-12-07T13:10:00.000Z'),
    });

    expect(buses).toHaveLength(2);
    expect(buses[0]?.tripId).toBe('T_NEAR');
    expect(buses[1]?.tripId).toBe('T_MID');
    expect(buses[0]!.etaSeconds).toBeLessThan(buses[1]!.etaSeconds);
    expect(buses[0]?.source).toBe('estimated_traffic');
    expect(buses[0]?.sourceLabel).toBe('Estimado · Tabela + Trânsito');
    expect(buses[0]?.trafficLabel).toBe('Trânsito moderado');
  });

  it('usa selo Estimado · Tabela quando não há atraso de trânsito', async () => {
    const fakeRepo = {
      getActiveTripsForRouteAndStop: jest.fn(async () => [makeTrip('T_ONLY', 35800)]),
      getShapePoints: jest.fn(async () => shape),
    } as unknown as TransitRepository;

    const trafficProvider: TrafficFactorProvider = {
      getTrafficFactor: async (): Promise<TrafficFactor> => ({
        level: 'fluid',
        factor: 1.0,
        delaySeconds: 0,
        source: 'heuristic',
        label: 'Trânsito fluido',
      }),
    };

    const provider = new EstimatedTrackingProvider(fakeRepo, trafficProvider);
    const buses = await provider.getTrackedBuses({
      selection,
      now: new Date('2026-12-07T13:10:00.000Z'),
    });

    expect(buses).toHaveLength(1);
    expect(buses[0]?.source).toBe('estimated_schedule');
    expect(buses[0]?.sourceLabel).toBe('Estimado · Tabela');
  });
});
