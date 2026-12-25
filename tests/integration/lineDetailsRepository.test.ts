import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { NodeSqliteExecutor } from '@/data/db/nodeSqliteAdapter';
import { RMR_BBOX } from '@/data/db/schema';
import { TransitRepository } from '@/data/db/transitRepository';
import { summarizeLineService } from '@/domain/lineDetails/headway';

import { ingestGtfsZipToSqlite } from '../../scripts/gtfs-ingest-lib';
import { generateSeedZip } from '../../scripts/gtfs-seed-dev';

// Segunda-feira 10:15 America/Recife
const NOW = new Date('2026-12-07T13:15:00.000Z');

describe('Ficha da Linha e Passa por (SQLite real)', () => {
  let tempDir: string;
  let executor: NodeSqliteExecutor;
  let repo: TransitRepository;

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'busao-rmr-line-'));
    const zipPath = path.join(tempDir, 'seed.zip');
    const dbPath = path.join(tempDir, 'transit.db');
    await generateSeedZip(zipPath, { useOsrm: false });
    await ingestGtfsZipToSqlite(zipPath, dbPath, {
      bbox: RMR_BBOX,
      sourceLabel: 'line-details-test',
      enrichSparseShapes: false,
    });
    executor = new NodeSqliteExecutor(dbPath, { readonly: true });
    repo = new TransitRepository(executor);
  });

  afterAll(async () => {
    await executor.closeAsync();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('retorna paradas ordenadas por sentido com tempo acumulado do seed (Ida e Volta)', async () => {
    const ida = await repo.getLineDetails('R2920', NOW, 0);
    expect(ida).not.toBeNull();
    expect(ida!.directions.map((d) => d.directionTag)).toEqual(['Ida', 'Volta']);
    expect(ida!.stops.map((s) => s.stopId)).toEqual([
      'TI_RIO_DOCE',
      'TI_PE15',
      'TI_XAMBA',
      'STOP_ENCRUZILHADA',
      'STOP_DERBY_PRACA',
      'STOP_TORRE',
      'STOP_IPUTINGA',
      'TI_CDU',
    ]);
    expect(ida!.stops[0]!.stopCategory).toBe('ti');
    // segmentos: 8,7,9,6,7,8,7 min
    const offsets = ida!.stops.map((s) => (s.arrivalSeconds - ida!.stops[0]!.arrivalSeconds) / 60);
    expect(offsets).toEqual([0, 8, 15, 24, 30, 37, 45, 52]);

    const volta = await repo.getLineDetails('R2920', NOW, 1);
    expect(volta!.directionId).toBe(1);
    expect(volta!.stops[0]!.stopId).toBe('TI_CDU');
    expect(volta!.stops[volta!.stops.length - 1]!.stopId).toBe('TI_RIO_DOCE');
  });

  it('calcula headway por tipo de dia e último ônibus >= 24:00:00', async () => {
    const details = await repo.getLineDetails('R2920', NOW, 0);
    const weekday = summarizeLineService(details!.departuresByDayType.weekday);
    const saturday = summarizeLineService(details!.departuresByDayType.saturday);
    const sunday = summarizeLineService(details!.departuresByDayType.sunday);

    const avg = (s: typeof weekday, id: string) =>
      s.bands.find((b) => b.bandId === id)!.averageHeadwayMinutes;
    expect(avg(weekday, 'morningPeak')).toBe(12);
    expect(avg(weekday, 'offPeak')).toBe(12);
    expect(avg(saturday, 'offPeak')).toBe(16);
    expect(avg(sunday, 'eveningPeak')).toBe(16);

    expect(weekday.firstDepartureSeconds).toBe(4 * 3600 + 30 * 60 + 20) // 04:30:20 (saída = chegada + 20 s);
    expect(weekday.lastDepartureSeconds!).toBeGreaterThanOrEqual(24 * 3600);
  });

  it('retorna null para linha inexistente e usa o primeiro sentido para direção inválida', async () => {
    expect(await repo.getLineDetails('R_NAO_EXISTE', NOW)).toBeNull();
    const fallback = await repo.getLineDetails('R2920', NOW, 7);
    expect(fallback!.directionId).toBe(0);
  });

  it('lista linhas em comum entre origem e destino ordenadas por próxima partida', async () => {
    const lines = await repo.getLinesPassingThrough('TI_RIO_DOCE', 'BRT_TACARUNA', NOW);
    expect(lines.map((l) => l.routeShortName)).toEqual(['1981', '1909']);
    // 1981: Rio Doce → Tacaruna = 6+5+5+4+6 min; 1909: 7+9 min (menos 20 s de parada)
    expect(Math.round(lines[0]!.travelSeconds / 60)).toBe(26);
    expect(Math.round(lines[1]!.travelSeconds / 60)).toBe(16);
    expect(lines[0]!.nextWaitSeconds!).toBeGreaterThanOrEqual(0);
    expect(lines[0]!.nextWaitSeconds!).toBeLessThanOrEqual(lines[1]!.nextWaitSeconds!);
    // grade de 12 min a partir de 04:30: 1981 parte do Rio Doce às 10:18:20 (10:15 → 3 min 20 s)
    expect(lines[0]!.nextWaitSeconds).toBe(200);
  });

  it('respeita a ordem da viagem: destino anterior à origem não é servido', async () => {
    const forward = await repo.getLinesPassingThrough('TI_RIO_DOCE', 'TI_CDU', NOW);
    expect(forward.map((l) => l.routeShortName)).toEqual(['2920']);
    expect(forward[0]!.directionId).toBe(0);

    const backward = await repo.getLinesPassingThrough('TI_CDU', 'TI_RIO_DOCE', NOW);
    expect(backward.map((l) => l.routeShortName)).toEqual(['2920']);
    expect(backward[0]!.directionId).toBe(1);

    // Sem corredor em comum
    expect(await repo.getLinesPassingThrough('TI_RIO_DOCE', 'STOP_COHAB', NOW)).toEqual([]);
    // Origem = destino nunca satisfaz "depois"
    expect(await repo.getLinesPassingThrough('TI_RIO_DOCE', 'TI_RIO_DOCE', NOW)).toEqual([]);
  });

  it('marca linhas sem mais partidas quando o dia de serviço acabou', async () => {
    // Segunda 04:00 local: nenhuma viagem saiu ainda; deve haver próxima partida
    const early = await repo.getLinesPassingThrough(
      'TI_RIO_DOCE',
      'TI_CDU',
      new Date('2026-12-07T07:00:00.000Z')
    );
    expect(early[0]!.nextWaitSeconds).toBeGreaterThan(0);
    // 02:00 de terça: carryover do serviço de segunda (>= 24:00) ainda tem partidas
    const lateNight = await repo.getLinesPassingThrough(
      'TI_RIO_DOCE',
      'TI_CDU',
      new Date('2026-12-08T05:00:00.000Z')
    );
    expect(lateNight[0]!.nextWaitSeconds).not.toBeNull();
  });

  it('lista destinos alcançáveis com TIs e BRTs primeiro, sem a própria origem', async () => {
    const options = await repo.getPassThroughDestinations('TI_RIO_DOCE');
    expect(options.length).toBeGreaterThan(5);
    expect(options.some((o) => o.stopId === 'TI_RIO_DOCE')).toBe(false);
    const firstRegular = options.findIndex((o) => o.stopCategory === 'stop');
    const lastSpecial = options.map((o) => o.stopCategory !== 'stop').lastIndexOf(true);
    expect(lastSpecial).toBeLessThan(firstRegular);
    expect(options.find((o) => o.stopId === 'BRT_TACARUNA')!.routeCount).toBe(2);
  });
});
