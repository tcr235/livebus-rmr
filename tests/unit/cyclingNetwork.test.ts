import fs from 'node:fs';
import path from 'node:path';

import {
  classifyCyclingTags,
  type CyclingFeatureCollection,
  inspectCyclingNetworkStats,
  MAX_CONSECUTIVE_VERTEX_METERS,
  parseOverpassCyclingElements,
  sanitizeCyclingFeatures,
} from '../../scripts/fetch-cycling-network';

describe('Malha Cicloviária (fetch-cycling-network + GeoJSON)', () => {
  it('classifica corretamente ciclovias e ciclofaixas a partir de tags OSM', () => {
    expect(classifyCyclingTags({ highway: 'cycleway' })).toBe('ciclovia');
    expect(classifyCyclingTags({ highway: 'residential', cycleway: 'track' })).toBe('ciclovia');
    expect(classifyCyclingTags({ 'cycleway:right': 'separate' })).toBe('ciclovia');
    expect(classifyCyclingTags({ highway: 'primary', cycleway: 'lane' })).toBe('ciclofaixa');
    expect(classifyCyclingTags({ 'cycleway:both': 'shared_lane' })).toBe('ciclofaixa');
  });

  it('converte cada way individual do Overpass sem concatenar vias e descarta saltos > 250 m ou coords fora da RMR', () => {
    const parsed = parseOverpassCyclingElements([
      {
        type: 'way',
        id: 101,
        tags: { highway: 'cycleway', name: 'Ciclovia Válida' },
        geometry: [
          { lat: -8.054, lon: -34.899 },
          { lat: -8.0545, lon: -34.8985 },
          { lat: -8.055, lon: -34.898 },
        ],
      },
      {
        type: 'way',
        id: 102,
        tags: { highway: 'primary', cycleway: 'lane', name: 'Trecho Corrompido' },
        geometry: [
          { lat: -8.05, lon: -34.89 },
          { lat: -8.06, lon: -34.89 }, // > 1100m jump -> descartado
        ],
      },
      {
        type: 'way',
        id: 103,
        tags: { highway: 'cycleway', name: 'Fora da RMR' },
        geometry: [
          { lat: -23.55, lon: -46.63 },
          { lat: -23.551, lon: -46.631 },
        ],
      },
    ]);

    expect(parsed.features).toHaveLength(1);
    expect(parsed.features[0]!.id).toBe('osm-way-101');
    expect(parsed.features[0]!.properties.kind).toBe('ciclovia');
    expect(parsed.features[0]!.properties.name).toBe('Ciclovia Válida');
  });

  it('sanitizeCyclingFeatures divide linhas que saem do bbox e garante vértices dentro da RMR', () => {
    const sanitized = sanitizeCyclingFeatures([
      {
        type: 'Feature',
        id: 'split-test',
        geometry: {
          type: 'LineString',
          coordinates: [
            [-34.899, -8.054],
            [-34.8985, -8.0545],
            [-36.0, -8.0545], // fora do bbox
            [-34.88, -8.05],
            [-34.8795, -8.0505],
          ],
        },
        properties: { kind: 'ciclofaixa', name: 'Teste Split' },
      },
    ]);

    expect(sanitized).toHaveLength(2);
    expect(sanitized[0]!.id).toBe('split-test');
    expect(sanitized[1]!.id).toBe('split-test-part-1');
  });

  it('assets/geo/rmr-cycling-network.geojson possui apenas trechos válidos na RMR com salto <= 250 m', () => {
    const geoPath = path.resolve(process.cwd(), 'assets/geo/rmr-cycling-network.geojson');
    const bundledPath = path.resolve(process.cwd(), 'src/data/micromobility/cyclingNetwork.json');

    const raw = fs.readFileSync(geoPath, 'utf8');
    const bundled = fs.readFileSync(bundledPath, 'utf8');
    expect(bundled).toBe(raw);

    const data = JSON.parse(raw) as CyclingFeatureCollection;
    const stats = inspectCyclingNetworkStats(data);

    expect(stats.featureCount).toBeGreaterThanOrEqual(9);
    expect(stats.cicloviaCount).toBeGreaterThan(0);
    expect(stats.ciclofaixaCount).toBeGreaterThan(0);
    expect(stats.allCoordsInBbox).toBe(true);
    expect(stats.maxConsecutiveJumpMeters).toBeLessThanOrEqual(MAX_CONSECUTIVE_VERTEX_METERS);
  });
});
