export interface AnnouncementThrottleOptions {
  /** Intervalo mínimo entre anúncios comuns (ms). */
  minIntervalMs: number;
  /** Variação mínima de ETA (s) para anunciar "mudança". */
  etaDeltaSeconds: number;
  /** ETA (s) abaixo do qual a chegada é "iminente" (anunciada uma única vez por sessão). */
  arrivingSeconds: number;
}

export const DEFAULT_ANNOUNCEMENT_THROTTLE: AnnouncementThrottleOptions = {
  minIntervalMs: 20_000,
  etaDeltaSeconds: 120,
  arrivingSeconds: 60,
};

export interface EtaAnnouncementDecision {
  announce: boolean;
  reason: 'first' | 'arriving' | 'eta_change' | 'throttled' | 'unchanged';
}

/**
 * Throttle puro e determinístico para anúncios falados de ETA.
 * - Primeiro anúncio sai imediatamente.
 * - "Chegando" é anunciado uma vez, ignorando o intervalo mínimo (evento crítico).
 * - Mudanças de ETA só são faladas se passou o intervalo mínimo E a variação >= delta.
 */
export function createEtaAnnouncementThrottle(
  options: Partial<AnnouncementThrottleOptions> = {}
) {
  const opts = { ...DEFAULT_ANNOUNCEMENT_THROTTLE, ...options };
  let lastAnnouncedAt: number | null = null;
  let lastAnnouncedEta: number | null = null;
  let arrivingAnnounced = false;

  const record = (nowMs: number, etaSeconds: number) => {
    lastAnnouncedAt = nowMs;
    lastAnnouncedEta = etaSeconds;
  };

  return {
    evaluate(nowMs: number, etaSeconds: number): EtaAnnouncementDecision {
      if (lastAnnouncedAt === null || lastAnnouncedEta === null) {
        record(nowMs, etaSeconds);
        if (etaSeconds < opts.arrivingSeconds) arrivingAnnounced = true;
        return { announce: true, reason: 'first' };
      }
      if (etaSeconds < opts.arrivingSeconds) {
        if (arrivingAnnounced) return { announce: false, reason: 'unchanged' };
        arrivingAnnounced = true;
        record(nowMs, etaSeconds);
        return { announce: true, reason: 'arriving' };
      }
      // Voltou a ficar longe (ex.: troca de viagem): permite novo "chegando" depois.
      arrivingAnnounced = false;
      if (nowMs - lastAnnouncedAt < opts.minIntervalMs) {
        return { announce: false, reason: 'throttled' };
      }
      if (Math.abs(etaSeconds - lastAnnouncedEta) < opts.etaDeltaSeconds) {
        return { announce: false, reason: 'unchanged' };
      }
      record(nowMs, etaSeconds);
      return { announce: true, reason: 'eta_change' };
    },
    reset() {
      lastAnnouncedAt = null;
      lastAnnouncedEta = null;
      arrivingAnnounced = false;
    },
  };
}

export type EtaAnnouncementThrottle = ReturnType<typeof createEtaAnnouncementThrottle>;

/** Throttle simples por chave (ex.: estágio do alerta de desembarque): fala uma vez por mudança. */
export function createKeyedAnnouncementThrottle(minIntervalMs = 5_000) {
  const lastByKey = new Map<string, number>();
  return {
    shouldAnnounce(key: string, nowMs: number): boolean {
      const last = lastByKey.get(key);
      if (last !== undefined && nowMs - last < minIntervalMs) return false;
      lastByKey.set(key, nowMs);
      return true;
    },
    reset() {
      lastByKey.clear();
    },
  };
}
