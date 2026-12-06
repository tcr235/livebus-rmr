import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { buildRegularStopsGeoJson, buildTiBrtGeoJson } from '@/domain/geo/stopsGeoJson';
import type { Stop } from '@/domain/models/transit';

import { enrichPolylineWithOsrm, isShapeSparse } from '../../scripts/osrmShapeEnricher';

describe('OSRM Shape Enricher & MapLibre GeoJSON Split', () => {
  describe('isShapeSparse & enrichPolylineWithOsrm', () => {
    let cacheDir: string;

    beforeEach(() => {
      cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'busao-osrm-cache-'));
    });

    afterEach(() => {
      fs.rmSync(cacheDir, { recursive: true, force: true });
    });

    it('detecta corretamente polilinhas esparsas (>150m entre vértices) vs densas', () => {
      expect(isShapeSparse([{ lat: -8.0, lon: -34.9 }])).toBe(true);
      expect(
        isShapeSparse([
          { lat: -8.0, lon: -34.9 },
          { lat: -8.01, lon: -34.9 }, // ~1.11 km > 150m
        ])
      ).toBe(true);
      expect(
        isShapeSparse([
          { lat: -8.0, lon: -34.9 },
          { lat: -8.0005, lon: -34.9 }, // ~55m <= 150m
          { lat: -8.001, lon: -34.9 },
        ])
      ).toBe(false);
    });

    it('consulta OSRM, grava cache em disco e recalcula distTraveled por Haversine', async () => {
      const fetchFn = jest.fn(async () => ({
        ok: true,
        json: async () => ({
          code: 'Ok',
          routes: [
            {
              geometry: {
                coordinates: [
                  [-34.9, -8.0],
                  [-34.899, -8.002],
                  [-34.898, -8.005],
                ],
              },
            },
          ],
        }),
      }));

      const waypoints = [
        { lat: -8.0, lon: -34.9 },
        { lat: -8.005, lon: -34.898 },
      ];

      const first = await enrichPolylineWithOsrm(waypoints, {
        cacheDir,
        throttleMs: 0,
        fetchFn: fetchFn as unknown as typeof fetch,
      });

      expect(fetchFn).toHaveBeenCalledTimes(1);
      expect(first).toHaveLength(3);
      expect(first[0]?.distTraveled).toBe(0);
      expect(first[2]!.distTraveled).toBeGreaterThan(500);

      // Segunda chamada deve ler direto do cache em disco
      const second = await enrichPolylineWithOsrm(waypoints, {
        cacheDir,
        throttleMs: 0,
        fetchFn: fetchFn as unknown as typeof fetch,
      });
      expect(fetchFn).toHaveBeenCalledTimes(1);
      expect(second).toEqual(first);
    });

    it('faz fallback seguro para os waypoints originais quando OSRM falha', async () => {
      const fetchFn = jest.fn(async () => {
        throw new Error('offline');
      });

      const waypoints = [
        { lat: -8.0, lon: -34.9 },
        { lat: -8.01, lon: -34.9 },
      ];

      const fallback = await enrichPolylineWithOsrm(waypoints, {
        cacheDir,
        throttleMs: 0,
        fetchFn: fetchFn as unknown as typeof fetch,
      });

      expect(fallback).toHaveLength(2);
      expect(fallback[0]?.distTraveled).toBe(0);
      expect(fallback[1]!.distTraveled).toBeGreaterThan(1000);
    });
  });

  describe('Conversão completa de paradas para regular-stops-source e ti-brt-source', () => {
    it('converte 100% das paradas comuns sem truncamento e separa TI/BRT', () => {
      const stops: Stop[] = [
        {
          stopId: 'TI_1',
          stopCode: null,
          stopName: 'TI Rio Doce',
          stopLat: -7.96,
          stopLon: -34.84,
          locationType: 1,
          parentStation: null,
          stopCategory: 'ti',
        },
        {
          stopId: 'BRT_1',
          stopCode: 'B1',
          stopName: 'Estação BRT Tacaruna',
          stopLat: -8.03,
          stopLon: -34.87,
          locationType: 0,
          parentStation: null,
          stopCategory: 'brt',
        },
        ...Array.from({ length: 1500 }, (_, i) => ({
          stopId: `S_${i}`,
          stopCode: null,
          stopName: `Parada ${i}`,
          stopLat: -8.05 - i * 0.00001,
          stopLon: -34.89,
          locationType: 0,
          parentStation: null,
          stopCategory: 'stop' as const,
        })),
      ];

      const regularGeo = buildRegularStopsGeoJson(stops);
      const tiBrtGeo = buildTiBrtGeoJson(stops);

      expect(regularGeo.features).toHaveLength(1500);
      expect(regularGeo.features.every((f) => f.properties.category === 'stop')).toBe(true);
      expect(tiBrtGeo.features).toHaveLength(2);
      expect(tiBrtGeo.features.map((f) => f.properties.stopId)).toEqual(['TI_1', 'BRT_1']);
    });
  });
});
