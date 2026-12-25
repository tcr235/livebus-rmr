import {
  buildArrivalSpokenLabel,
  buildEtaAnnouncement,
  buildFocusSpokenLabel,
  formatSpokenClock,
  formatSpokenDuration,
  formatSpokenDeparture,
  toSpokenSource,
} from '@/domain/accessibility/spokenLabels';
import {
  createEtaAnnouncementThrottle,
  createKeyedAnnouncementThrottle,
} from '@/domain/accessibility/announcementThrottle';
import { buildAccessibleStopList } from '@/domain/accessibility/visibleStopList';
import type { Stop } from '@/domain/models/transit';
import { clampFontScale, scaleFontSize } from '@/theme/tokens';

describe('spokenLabels', () => {
  it('formata o rótulo do exemplo da tarefa', () => {
    expect(buildArrivalSpokenLabel({ routeShortName: '2920', etaSeconds: 240 })).toBe(
      'Linha 2920, sai em 4 minutos, estimado por tabela'
    );
  });

  it('trata singular, horas e menos de 1 minuto', () => {
    expect(formatSpokenDuration(60)).toBe('1 minuto');
    expect(formatSpokenDuration(3600)).toBe('1 hora');
    expect(formatSpokenDuration(3900)).toBe('1 hora e 5 minutos');
    expect(formatSpokenDuration(7260)).toBe('2 horas e 1 minuto');
    expect(formatSpokenDeparture(30)).toBe('sai agora');
  });

  it('distingue Estimado de Tempo Real', () => {
    expect(
      buildArrivalSpokenLabel({ routeShortName: '1', etaSeconds: 300, source: 'realtime' })
    ).toBe('Linha 1, sai em 5 minutos, tempo real');
    expect(toSpokenSource('realtime')).toBe('realtime');
    expect(toSpokenSource('estimated_traffic')).toBe('estimated');
    expect(toSpokenSource('estimated_schedule')).toBe('estimated');
  });

  it('fala horários de madrugada (>= 24:00:00) como dia seguinte', () => {
    expect(formatSpokenClock('24:15:00')).toBe('00:15 da madrugada, dia seguinte');
    expect(formatSpokenClock('25:30')).toBe('01:30 da madrugada, dia seguinte');
    expect(formatSpokenClock('08:05:00')).toBe('08:05');
    expect(
      buildArrivalSpokenLabel({ routeShortName: '2920', etaSeconds: 600, scheduledTime: '24:15:00' })
    ).toContain('horário previsto 00:15 da madrugada, dia seguinte');
  });

  it('monta resumo do Modo Foco e anúncio de ETA com a origem', () => {
    expect(
      buildFocusSpokenLabel({
        routeShortName: '2920',
        stopName: 'TI Rio Doce',
        etaSeconds: 180,
        source: 'estimated',
      })
    ).toBe('Acompanhando linha 2920 até TI Rio Doce, chega em 3 minutos, estimado por tabela');
    expect(
      buildFocusSpokenLabel({
        routeShortName: '2920',
        stopName: 'TI Rio Doce',
        etaSeconds: null,
        source: 'estimated',
      })
    ).toContain('sem veículo ativo');
    expect(
      buildEtaAnnouncement({ routeShortName: '2920', stopName: 'X', etaSeconds: 20, source: 'realtime' })
    ).toBe('Linha 2920 chegando em X, tempo real');
  });
});

describe('createEtaAnnouncementThrottle', () => {
  it('anuncia o primeiro, ignora mudanças pequenas e respeita o intervalo mínimo', () => {
    const t = createEtaAnnouncementThrottle({ minIntervalMs: 20_000, etaDeltaSeconds: 120 });
    expect(t.evaluate(0, 600)).toEqual({ announce: true, reason: 'first' });
    expect(t.evaluate(2_000, 500).reason).toBe('throttled');
    expect(t.evaluate(25_000, 560).reason).toBe('unchanged');
    expect(t.evaluate(30_000, 420)).toEqual({ announce: true, reason: 'eta_change' });
  });

  it('anuncia "chegando" uma única vez, mesmo dentro do intervalo', () => {
    const t = createEtaAnnouncementThrottle();
    t.evaluate(0, 300);
    expect(t.evaluate(1_000, 40)).toEqual({ announce: true, reason: 'arriving' });
    expect(t.evaluate(3_000, 30).announce).toBe(false);
    expect(t.evaluate(5_000, 20).announce).toBe(false);
  });

  it('reset reinicia o estado', () => {
    const t = createEtaAnnouncementThrottle();
    t.evaluate(0, 300);
    t.reset();
    expect(t.evaluate(1, 300).reason).toBe('first');
  });

  it('keyed throttle bloqueia repetição da mesma chave', () => {
    const k = createKeyedAnnouncementThrottle(5_000);
    expect(k.shouldAnnounce('a', 0)).toBe(true);
    expect(k.shouldAnnounce('a', 1_000)).toBe(false);
    expect(k.shouldAnnounce('b', 1_000)).toBe(true);
    expect(k.shouldAnnounce('a', 6_000)).toBe(true);
  });
});

describe('buildAccessibleStopList e escala de fonte', () => {
  const mk = (id: string, lat: number, cat: Stop['stopCategory'] = 'stop'): Stop => ({
    stopId: id,
    stopCode: null,
    stopName: `Parada ${id}`,
    stopLat: lat,
    stopLon: -34.88,
    locationType: 0,
    stopCategory: cat,
  });

  it('ordena por distância, filtra por raio e gera rótulo falado', () => {
    const list = buildAccessibleStopList(
      [mk('far', -8.2), mk('b', -8.0485), mk('a', -8.0477, 'ti')],
      { lat: -8.0476, lon: -34.88 }
    );
    expect(list.map((i) => i.stop.stopId)).toEqual(['a', 'b']);
    expect(list[0]?.spokenLabel).toMatch(/^Terminal Integrado Parada a, a \d+ metros$/);
  });

  it('limita a escala de fonte a 200%', () => {
    expect(clampFontScale(3)).toBe(2);
    expect(clampFontScale(0.5)).toBe(1);
    expect(scaleFontSize(14, 2)).toBe(28);
    expect(scaleFontSize(14, 5)).toBe(28);
  });
});
