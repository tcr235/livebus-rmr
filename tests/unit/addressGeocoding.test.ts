import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { NodeSqliteExecutor } from '@/data/db/nodeSqliteAdapter';
import { RMR_BBOX } from '@/data/db/schema';
import { TransitRepository } from '@/data/db/transitRepository';
import { parseAddressQuery } from '@/data/geocoding/addressParser';
import { HybridGeocodingProvider } from '@/data/geocoding/hybridGeocodingProvider';

import { ingestGtfsZipToSqlite } from '../../scripts/gtfs-ingest-lib';
import { generateSeedZip } from '../../scripts/gtfs-seed-dev';

describe('parseAddressQuery e HybridGeocodingProvider (números e reverseGeocode)', () => {
  let tempDir: string;
  let exec: NodeSqliteExecutor;
  let transitRepo: TransitRepository;

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'busao-rmr-geo-'));
    const zipPath = path.join(tempDir, 'seed.zip');
    const dbPath = path.join(tempDir, 'transit.db');

    await generateSeedZip(zipPath, { useOsrm: false });
    await ingestGtfsZipToSqlite(zipPath, dbPath, {
      bbox: RMR_BBOX,
      sourceLabel: 'geo-test',
      enrichSparseShapes: false,
    });

    exec = new NodeSqliteExecutor(dbPath, { readonly: true });
    transitRepo = new TransitRepository(exec);
  });

  afterAll(async () => {
    await exec.closeAsync();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('interpreta diferentes formatos de endereço com número sem confundir linhas/TIs', () => {
    const p1 = parseAddressQuery('Rua Pereira Simões, 822');
    expect(p1.street).toBe('Rua Pereira Simões');
    expect(p1.houseNumber).toBe('822');
    expect(p1.normalizedFullQuery).toBe('Rua Pereira Simões, 822');
    expect(p1.streetOnlyQuery).toBe('Rua Pereira Simões');

    const p2 = parseAddressQuery('Av. Conde da Boa Vista 500');
    expect(p2.street).toBe('Av. Conde da Boa Vista');
    expect(p2.houseNumber).toBe('500');
    expect(p2.normalizedFullQuery).toBe('Avenida Conde da Boa Vista, 500');
    expect(p2.streetOnlyQuery).toBe('Avenida Conde da Boa Vista');

    const p3 = parseAddressQuery('Av. Caxangá nº 1200');
    expect(p3.street).toBe('Av. Caxangá');
    expect(p3.houseNumber).toBe('1200');

    const p4 = parseAddressQuery('R. do Espinheiro n 45 - Espinheiro');
    expect(p4.street).toBe('R. do Espinheiro');
    expect(p4.houseNumber).toBe('45');
    expect(p4.neighborhood).toBe('Espinheiro');
    expect(p4.normalizedFullQuery).toBe('Rua do Espinheiro, 45, Espinheiro');
    expect(p4.streetOnlyQuery).toBe('Rua do Espinheiro, Espinheiro');

    const p5 = parseAddressQuery('Estr. do Arraial, 1200 - Casa Amarela, Recife');
    expect(p5.street).toBe('Estr. do Arraial');
    expect(p5.houseNumber).toBe('1200');
    expect(p5.neighborhood).toBe('Casa Amarela');
    expect(p5.city).toBe('Recife');

    // Não confunde nomes de TI/linhas com números prediais
    expect(parseAddressQuery('TI Rio Doce').houseNumber).toBeNull();
    expect(parseAddressQuery('2920').houseNumber).toBeNull();
    expect(parseAddressQuery('Linha 2920').houseNumber).toBeNull();
    expect(parseAddressQuery('PE 15').houseNumber).toBeNull();
  });

  it('retorna match exato quando Nominatim/Photon devolvem house_number', async () => {
    const mockFetch = jest.fn(async (url: string) => {
      if (url.includes('nominatim.openstreetmap.org/search')) {
        return {
          ok: true,
          json: async () => [
            {
              place_id: 101,
              lat: '-7.9942',
              lon: '-34.8415',
              address: {
                road: 'Rua Pereira Simões',
                house_number: '822',
                suburb: 'Bairro Novo',
                city: 'Olinda',
              },
            },
          ],
        };
      }
      return {
        ok: true,
        json: async () => ({ features: [] }),
      };
    }) as unknown as typeof fetch;

    const provider = new HybridGeocodingProvider(transitRepo, { fetchFn: mockFetch });
    const results = await provider.search('Rua Pereira Simões, 822', 6);

    expect(results.length).toBeGreaterThanOrEqual(1);
    expect(results[0]!.label).toBe('Rua Pereira Simões, 822');
    expect(results[0]!.subtitle).toBe('Bairro Novo · Olinda');
    expect(results[0]!.houseNumber).toBe('822');
    expect(results[0]!.isApproximateNumber).toBe(false);
    expect(results[0]!.lat).toBeCloseTo(-7.9942, 4);
  });

  it('faz fallback aproximado na via mantendo o número digitado quando OSM não possui housenumber', async () => {
    const calledUrls: string[] = [];
    const mockFetch = jest.fn(async (url: string) => {
      calledUrls.push(url);
      if (url.includes('nominatim.openstreetmap.org/search')) {
        return { ok: true, json: async () => [] };
      }
      if (url.includes('photon.komoot.io/api/') && url.includes('822')) {
        return { ok: true, json: async () => ({ features: [] }) };
      }
      if (url.includes('photon.komoot.io/api/')) {
        return {
          ok: true,
          json: async () => ({
            features: [
              {
                geometry: { coordinates: [-34.841, -7.993] },
                properties: {
                  osm_id: 555,
                  street: 'Rua Pereira Simões',
                  district: 'Bairro Novo',
                  city: 'Olinda',
                },
              },
            ],
          }),
        };
      }
      return { ok: false, json: async () => ({}) };
    }) as unknown as typeof fetch;

    const provider = new HybridGeocodingProvider(transitRepo, { fetchFn: mockFetch });
    const results = await provider.search('Rua Pereira Simões, 822 - Bairro Novo, Olinda', 6);

    expect(calledUrls.some((u) => u.includes('822'))).toBe(true);
    expect(calledUrls.some((u) => !u.includes('822') && u.includes('Rua%20Pereira'))).toBe(true);

    expect(results.length).toBeGreaterThanOrEqual(1);
    expect(results[0]!.label).toBe('Rua Pereira Simões, 822');
    expect(results[0]!.houseNumber).toBe('822');
    expect(results[0]!.isApproximateNumber).toBe(true);
    expect(results[0]!.approximateHint).toMatch(/Número aproximado/i);
  });

  it('cancela consulta limpa via AbortSignal sem lançar erro', async () => {
    const controller = new AbortController();
    controller.abort();

    const mockFetch = jest.fn() as unknown as typeof fetch;
    const provider = new HybridGeocodingProvider(transitRepo, { fetchFn: mockFetch });
    const results = await provider.search('Av Conde da Boa Vista 500', 6, {
      signal: controller.signal,
    });

    expect(results).toEqual([]);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('executa reverseGeocode via Photon, fallback Nominatim e fallback offline para parada/coordenadas', async () => {
    // 1. Photon reverse
    const photonFetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({
        features: [
          {
            properties: {
              street: 'Av. Conde da Boa Vista',
              housenumber: '500',
              district: 'Boa Vista',
              city: 'Recife',
            },
          },
        ],
      }),
    })) as unknown as typeof fetch;

    const pPhoton = new HybridGeocodingProvider(transitRepo, { fetchFn: photonFetch });
    const rev1 = await pPhoton.reverseGeocode(-8.0591, -34.8895);
    expect(rev1.label).toBe('Av. Conde da Boa Vista, 500');
    expect(rev1.subtitle).toBe('Boa Vista · Recife');

    // 2. Photon falha -> Nominatim reverse responde
    const nomFetch = jest.fn(async (url: string) => {
      if (url.includes('photon.komoot.io/reverse')) {
        throw new Error('photon down');
      }
      return {
        ok: true,
        json: async () => ({
          address: {
            road: 'Rua do Espinheiro',
            house_number: '110',
            suburb: 'Espinheiro',
            city: 'Recife',
          },
        }),
      };
    }) as unknown as typeof fetch;

    const pNom = new HybridGeocodingProvider(transitRepo, { fetchFn: nomFetch });
    const rev2 = await pNom.reverseGeocode(-8.041, -34.894);
    expect(rev2.label).toBe('Rua do Espinheiro, 110');
    expect(rev2.subtitle).toBe('Espinheiro · Recife');

    // 3. Offline perto da Praça do Derby (seed) -> "Próximo a ..."
    const offlineFetch = jest.fn(async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch;

    const pOffline = new HybridGeocodingProvider(transitRepo, { fetchFn: offlineFetch });
    const revNear = await pOffline.reverseGeocode(-8.0546, -34.899);
    expect(revNear.source).toBe('map_pin');
    expect(revNear.label).toMatch(/Próximo a/i);

    // 4. Offline longe de qualquer parada (>600m) -> coordenadas limpas
    const revFar = await pOffline.reverseGeocode(-8.17, -35.02);
    expect(revFar.source).toBe('map_pin');
    expect(revFar.label).toMatch(/Ponto no mapa/);
  });

  it('formata POIs (Shopping Recife, UFPE/CIn) com nome no título e rua no subtítulo, mesclando duplicatas < 50 m', async () => {
    const poiFetch = jest.fn(async (url: string) => {
      if (url.includes('photon.komoot.io/api/')) {
        if (url.includes('Shopping')) {
          return {
            ok: true,
            json: async () => ({
              features: [
                {
                  geometry: { coordinates: [-34.9044, -8.1189] },
                  properties: {
                    osm_id: 700,
                    name: 'Shopping Recife',
                    street: 'Rua Padre Carapuceiro',
                    housenumber: '777',
                    district: 'Boa Viagem',
                    city: 'Recife',
                  },
                },
              ],
            }),
          };
        }
        return {
          ok: true,
          json: async () => ({
            features: [
              {
                geometry: { coordinates: [-34.951, -8.055] },
                properties: {
                  osm_id: 800,
                  name: 'Centro de Informática (CIn/UFPE)',
                  street: 'Avenida Jornalista Aníbal Fernandes',
                  district: 'Cidade Universitária',
                  city: 'Recife',
                },
              },
            ],
          }),
        };
      }
      // Nominatim retorna mesmo ponto (< 20m) apenas com rua+número (sem POI distinto) -> dedup deve preservar o POI do Photon
      return {
        ok: true,
        json: async () => [
          {
            place_id: 701,
            lat: '-8.11895',
            lon: '-34.90445',
            address: {
              road: 'Rua Padre Carapuceiro',
              house_number: '777',
              suburb: 'Boa Viagem',
              city: 'Recife',
            },
          },
        ],
      };
    }) as unknown as typeof fetch;

    const provider = new HybridGeocodingProvider(transitRepo, { fetchFn: poiFetch });

    const shoppingResults = await provider.search('Shopping Recife', 6);
    expect(shoppingResults[0]!.label).toBe('Shopping Recife');
    expect(shoppingResults[0]!.subtitle).toContain('Rua Padre Carapuceiro, 777');
    expect(shoppingResults[0]!.subtitle).toContain('Boa Viagem');
    // Duplicata do Nominatim dentro de < 50m foi fundida mantendo o POI
    const aroundShopping = shoppingResults.filter(
      (r) => Math.abs(r.lat - -8.1189) < 0.001 && Math.abs(r.lon - -34.9044) < 0.001
    );
    expect(aroundShopping).toHaveLength(1);

    // Sigla curta "CIn" funciona com viés Recife e título do local
    const cinResults = await provider.search('CIn', 6);
    expect(cinResults[0]!.label).toBe('Centro de Informática (CIn/UFPE)');
    expect(cinResults[0]!.subtitle).toContain('Cidade Universitária');
  });
});
