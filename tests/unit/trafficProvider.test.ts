import { CachedTrafficProvider } from '@/data/traffic/cachedTrafficProvider';
import { RecifeTrafficHeuristicProvider } from '@/domain/tracking/trafficHeuristic';

describe('TrafficFactorProvider (Heurística RMR & Cache TTL)', () => {
  describe('RecifeTrafficHeuristicProvider', () => {
    const provider = new RecifeTrafficHeuristicProvider();

    it('retorna trânsito intenso nas janelas de pico da manhã e tarde em dias úteis', async () => {
      // Segunda-feira 07:30-03:00 === 10:30Z
      const morningPeak = new Date('2026-12-07T10:30:00.000Z');
      const mRes = await provider.getTrafficFactor({ now: morningPeak });
      expect(mRes.level).toBe('intense');
      expect(mRes.delaySeconds).toBeGreaterThan(0);

      // Segunda-feira 17:45-03:00 === 20:45Z
      const eveningPeak = new Date('2026-12-07T20:45:00.000Z');
      const eRes = await provider.getTrafficFactor({ now: eveningPeak });
      expect(eRes.level).toBe('intense');
      expect(eRes.delaySeconds).toBeGreaterThan(0);
    });

    it('retorna moderado no almoço em dia útil e fluido no domingo/madrugada', async () => {
      // Segunda 12:15-03:00 === 15:15Z
      const lunch = new Date('2026-12-07T15:15:00.000Z');
      expect((await provider.getTrafficFactor({ now: lunch })).level).toBe('moderate');

      // Domingo 14:00-03:00 === 17:00Z
      const sunday = new Date('2026-12-06T17:00:00.000Z');
      const sRes = await provider.getTrafficFactor({ now: sunday });
      expect(sRes.level).toBe('fluid');
      expect(sRes.delaySeconds).toBe(0);

      // Terça 02:00-03:00 === 05:00Z
      const lateNight = new Date('2026-12-08T05:00:00.000Z');
      expect((await provider.getTrafficFactor({ now: lateNight })).level).toBe('fluid');
    });
  });

  describe('CachedTrafficProvider', () => {
    it('usa heurística diretamente quando não há API key configurada', async () => {
      const fetchFn = jest.fn();
      const provider = new CachedTrafficProvider({
        apiKey: '',
        apiUrl: '',
        fetchFn: fetchFn as unknown as typeof fetch,
      });

      const res = await provider.getTrafficFactor({
        lat: -8.05,
        lon: -34.89,
        now: new Date('2026-12-07T10:30:00.000Z'),
      });

      expect(fetchFn).not.toHaveBeenCalled();
      expect(res.source).toBe('heuristic');
      expect(res.level).toBe('intense');
    });

    it('respeita cache em memória com TTL de 2 minutos e expira após 120s', async () => {
      let currentTimeMs = 1_000_000;
      const fetchFn = jest.fn(async () => ({
        ok: true,
        json: async () => ({ level: 'moderate', factor: 1.25, delaySeconds: 180 }),
      }));

      const provider = new CachedTrafficProvider({
        apiKey: 'secret-test-key',
        apiUrl: 'https://traffic.example.test/factor',
        ttlMs: 120_000,
        fetchFn: fetchFn as unknown as typeof fetch,
        nowMs: () => currentTimeMs,
      });

      const now = new Date('2026-12-07T10:30:00.000Z');
      const first = await provider.getTrafficFactor({ lat: -8.051, lon: -34.891, now });
      expect(first.source).toBe('external_api');
      expect(first.delaySeconds).toBe(180);
      expect(fetchFn).toHaveBeenCalledTimes(1);

      // Dentro do TTL (60s depois) -> cache hit
      currentTimeMs += 60_000;
      await provider.getTrafficFactor({ lat: -8.052, lon: -34.892, now });
      expect(fetchFn).toHaveBeenCalledTimes(1);

      // Após TTL (> 120s) -> nova chamada
      currentTimeMs += 61_000;
      await provider.getTrafficFactor({ lat: -8.052, lon: -34.892, now });
      expect(fetchFn).toHaveBeenCalledTimes(2);
    });

    it('faz fallback para heurística quando a API externa falha', async () => {
      const fetchFn = jest.fn(async () => {
        throw new Error('Network timeout');
      });

      const provider = new CachedTrafficProvider({
        apiKey: 'secret-test-key',
        apiUrl: 'https://traffic.example.test/factor',
        fetchFn: fetchFn as unknown as typeof fetch,
      });

      const res = await provider.getTrafficFactor({
        lat: -8.05,
        lon: -34.89,
        now: new Date('2026-12-07T10:30:00.000Z'),
      });

      expect(res.source).toBe('heuristic');
      expect(res.level).toBe('intense');
    });
  });
});
