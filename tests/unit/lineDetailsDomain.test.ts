import {
  computeHeadwayByBand,
  formatHeadway,
  headwayBandForSeconds,
  summarizeLineService,
} from '@/domain/lineDetails/headway';
import { rankPassThroughLines } from '@/domain/lineDetails/passThrough';
import { buildStopProgress, formatMinutes } from '@/domain/lineDetails/stopProgress';
import type { LineStopEntry, PassThroughTripRow } from '@/domain/lineDetails/types';

const h = (hours: number, minutes = 0) => hours * 3600 + minutes * 60;

function every(startSec: number, endSec: number, stepMin: number): number[] {
  const out: number[] = [];
  for (let t = startSec; t <= endSec; t += stepMin * 60) out.push(t);
  return out;
}

describe('headway por faixa horária', () => {
  it('classifica segundos em faixas, incluindo >= 24:00:00 como madrugada', () => {
    expect(headwayBandForSeconds(h(5, 59))).toBe('lateNight');
    expect(headwayBandForSeconds(h(6))).toBe('morningPeak');
    expect(headwayBandForSeconds(h(8, 59))).toBe('morningPeak');
    expect(headwayBandForSeconds(h(9))).toBe('offPeak');
    expect(headwayBandForSeconds(h(16, 59))).toBe('offPeak');
    expect(headwayBandForSeconds(h(17))).toBe('eveningPeak');
    expect(headwayBandForSeconds(h(20))).toBe('lateNight');
    expect(headwayBandForSeconds(h(24, 15))).toBe('lateNight');
    expect(headwayBandForSeconds(h(25, 30))).toBe('lateNight');
  });

  it('calcula intervalo médio por faixa com frequências distintas', () => {
    const departures = [
      ...every(h(6), h(8, 50), 10), // pico manhã: 10 min
      ...every(h(9), h(16, 45), 20), // entrepico: 20 min
      ...every(h(17), h(19, 45), 15), // pico noite: 15 min
    ];
    const bands = computeHeadwayByBand(departures);
    const byId = Object.fromEntries(bands.map((b) => [b.bandId, b]));
    expect(byId.morningPeak!.averageHeadwayMinutes).toBe(10);
    expect(byId.offPeak!.averageHeadwayMinutes).toBe(20);
    expect(byId.eveningPeak!.averageHeadwayMinutes).toBe(15);
    expect(byId.lateNight!.averageHeadwayMinutes).toBeNull();
    expect(byId.lateNight!.tripCount).toBe(0);
  });

  it('trata horários >= 24:00:00 no mesmo trecho da noite sem misturar com a madrugada inicial', () => {
    // 04:30, 05:00 (madrugada início) e 22:00, 23:00, 24:00, 25:00 (noite do mesmo dia de serviço)
    const departures = [h(4, 30), h(5), h(22), h(23), h(24), h(25)];
    const late = computeHeadwayByBand(departures).find((b) => b.bandId === 'lateNight')!;
    expect(late.tripCount).toBe(6);
    // gaps: 30 (início) + 60 + 60 + 60 (noite) => média 52,5 => 53; o salto 05:00 → 22:00 é ignorado
    expect(late.averageHeadwayMinutes).toBe(53);

    const onlyAfterMidnight = computeHeadwayByBand([h(24, 10), h(24, 40), h(25, 10)]).find(
      (b) => b.bandId === 'lateNight'
    )!;
    expect(onlyAfterMidnight.averageHeadwayMinutes).toBe(30);
  });

  it('exige ao menos duas saídas na faixa e ignora duplicatas', () => {
    const bands = computeHeadwayByBand([h(10), h(10), h(10, 30)]);
    expect(bands.find((b) => b.bandId === 'offPeak')!.averageHeadwayMinutes).toBe(30);
    const single = computeHeadwayByBand([h(7)]);
    expect(single.find((b) => b.bandId === 'morningPeak')!.averageHeadwayMinutes).toBeNull();
    expect(formatHeadway(null)).toBe('sem dados');
    expect(formatHeadway(12)).toBe('a cada 12 min');
  });

  it('resume primeiro/último ônibus preservando horário pós-meia-noite', () => {
    const summary = summarizeLineService([h(25, 30), h(4, 30), h(12)]);
    expect(summary.tripCount).toBe(3);
    expect(summary.firstDepartureSeconds).toBe(h(4, 30));
    expect(summary.lastDepartureSeconds).toBe(h(25, 30));
    expect(summarizeLineService([]).firstDepartureSeconds).toBeNull();
    expect(summarizeLineService([]).bands).toHaveLength(4);
  });
});

describe('tempo acumulado entre paradas', () => {
  const stop = (i: number, arrivalSeconds: number): LineStopEntry => ({
    stopId: `S${i}`,
    stopName: `Parada ${i}`,
    stopCategory: 'stop',
    stopSequence: i,
    arrivalSeconds,
  });

  it('calcula tempo desde a anterior e acumulado, inclusive cruzando 24:00:00', () => {
    const progress = buildStopProgress([
      stop(1, h(23, 50)),
      stop(2, h(24, 0)),
      stop(3, h(24, 12)),
    ]);
    expect(progress.map((p) => p.secondsFromPrevious)).toEqual([0, 600, 720]);
    expect(progress.map((p) => p.secondsFromStart)).toEqual([0, 600, 1320]);
    expect(formatMinutes(1320)).toBe('22 min');
  });

  it('não produz tempos negativos com dados inconsistentes e aceita lista vazia', () => {
    const progress = buildStopProgress([stop(1, 1000), stop(2, 900)]);
    expect(progress[1]!.secondsFromPrevious).toBe(0);
    expect(buildStopProgress([])).toEqual([]);
  });
});

describe('ranking do filtro Passa por', () => {
  const row = (
    over: Partial<PassThroughTripRow> & Pick<PassThroughTripRow, 'routeId' | 'waitSeconds'>
  ): PassThroughTripRow => ({
    tripId: `${over.routeId}-${over.waitSeconds}`,
    routeShortName: over.routeId,
    routeLongName: `Linha ${over.routeId}`,
    directionId: 0,
    tripHeadsign: 'Destino',
    departureSeconds: 40000 + over.waitSeconds,
    travelSeconds: 900,
    ...over,
  });

  it('ordena pela próxima partida e usa o tempo de trajeto como desempate', () => {
    const lines = rankPassThroughLines([
      row({ routeId: 'B', waitSeconds: 600, travelSeconds: 1200 }),
      row({ routeId: 'B', waitSeconds: 1500, travelSeconds: 1300 }),
      row({ routeId: 'A', waitSeconds: 300, travelSeconds: 1800 }),
      row({ routeId: 'C', waitSeconds: 600, travelSeconds: 700 }),
    ]);
    expect(lines.map((l) => l.routeShortName)).toEqual(['A', 'C', 'B']);
    expect(lines[2]!.travelSeconds).toBe(1200);
    expect(lines[0]!.nextWaitSeconds).toBe(300);
  });

  it('ignora partidas passadas e põe linhas sem mais partidas ao fim', () => {
    const lines = rankPassThroughLines([
      row({ routeId: 'Z', waitSeconds: -120, travelSeconds: 500 }),
      row({ routeId: 'Z', waitSeconds: -60, travelSeconds: 400 }),
      row({ routeId: 'Y', waitSeconds: 3000, travelSeconds: 2000 }),
    ]);
    expect(lines.map((l) => l.routeShortName)).toEqual(['Y', 'Z']);
    expect(lines[1]!.nextDepartureSeconds).toBeNull();
    expect(lines[1]!.nextWaitSeconds).toBeNull();
    expect(lines[1]!.travelSeconds).toBe(400);
  });

  it('separa sentidos da mesma linha e retorna vazio sem viagens', () => {
    const lines = rankPassThroughLines([
      row({ routeId: 'A', directionId: 0, waitSeconds: 100 }),
      row({ routeId: 'A', directionId: 1, waitSeconds: 200 }),
    ]);
    expect(lines).toHaveLength(2);
    expect(rankPassThroughLines([])).toEqual([]);
  });
});
