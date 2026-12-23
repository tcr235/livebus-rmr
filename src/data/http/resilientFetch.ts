export const DEFAULT_HTTP_TIMEOUT_MS = 4000;
export const DEFAULT_MAX_RETRIES = 2;
export const DEFAULT_BACKOFF_BASE_MS = 200;
export const DEFAULT_BACKOFF_MAX_MS = 1500;
export const DEFAULT_BACKOFF_JITTER_RATIO = 0.2;
export const DEFAULT_RETRY_STATUSES = [408, 429, 502, 503, 504] as const;

export class HttpStatusError extends Error {
  readonly status: number;
  readonly url: string;
  readonly retryAfterMs: number | null;

  constructor(status: number, url: string, retryAfterMs: number | null = null) {
    super(`HTTP ${status}`);
    this.name = 'HttpStatusError';
    this.status = status;
    this.url = url;
    this.retryAfterMs = retryAfterMs;
  }
}

export class HttpTimeoutError extends Error {
  readonly timeoutMs: number;
  readonly url: string;

  constructor(timeoutMs: number, url: string) {
    super(`Request timed out after ${timeoutMs}ms`);
    this.name = 'HttpTimeoutError';
    this.timeoutMs = timeoutMs;
    this.url = url;
  }
}

export interface ResilientRetryOptions {
  maxRetries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  jitterRatio?: number;
  retryOnStatuses?: readonly number[];
  retryOnTimeout?: boolean;
  retryOnNetworkError?: boolean;
  sleepFn?: (ms: number, signal?: AbortSignal) => Promise<void>;
  randomFn?: () => number;
}

export interface ResilientFetchOptions extends ResilientRetryOptions {
  fetchFn?: typeof fetch;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  timeoutMs?: number;
  nowFn?: () => number;
}

export function createAbortError(message = 'Aborted'): Error {
  const err = new Error(message);
  err.name = 'AbortError';
  return err;
}

export function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === 'AbortError';
}

export function parseRetryAfterMs(headers: unknown, nowMs = Date.now()): number | null {
  if (!headers || typeof headers !== 'object') {
    return null;
  }
  const getter = (headers as { get?: unknown }).get;
  if (typeof getter !== 'function') {
    return null;
  }
  const raw = (getter as (name: string) => unknown).call(headers, 'retry-after');
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed) * 1000;
  }
  const targetMs = Date.parse(trimmed);
  if (!Number.isFinite(targetMs)) {
    return null;
  }
  return Math.max(0, targetMs - nowMs);
}

export function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(createAbortError());
  }
  if (ms <= 0) {
    return Promise.resolve();
  }

  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(createAbortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export function computeBackoffDelayMs(
  attempt: number,
  params: {
    baseDelayMs: number;
    maxDelayMs: number;
    jitterRatio: number;
    retryAfterMs?: number | null;
    randomFn?: () => number;
  }
): number {
  const maxDelayMs = Math.max(0, params.maxDelayMs);
  if (params.retryAfterMs !== null && params.retryAfterMs !== undefined && Number.isFinite(params.retryAfterMs)) {
    return Math.min(maxDelayMs, Math.max(0, Math.round(params.retryAfterMs)));
  }

  const baseDelayMs = Math.max(0, params.baseDelayMs);
  const jitterRatio = Math.max(0, params.jitterRatio);
  const randomValue = (params.randomFn ?? Math.random)();
  const exp = Math.min(maxDelayMs, baseDelayMs * 2 ** Math.max(0, attempt));
  const jitter = exp * jitterRatio * Math.max(0, Math.min(1, randomValue));
  return Math.min(maxDelayMs, Math.max(0, Math.round(exp + jitter)));
}

/**
 * Executa requisição HTTP JSON com timeout explícito via `AbortController`,
 * cancelamento cooperativo por `AbortSignal` externo e backoff exponencial leve.
 * Falha rápido em erros 4xx não transitórios, offline (por padrão) e cancelamento externo.
 */
export async function fetchJsonWithResilience<T = unknown>(
  url: string,
  options: ResilientFetchOptions = {}
): Promise<T> {
  if (options.signal?.aborted) {
    throw createAbortError();
  }

  const fetchFn = options.fetchFn ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_HTTP_TIMEOUT_MS;
  const maxRetries = Math.max(0, options.maxRetries ?? DEFAULT_MAX_RETRIES);
  const baseDelayMs = options.baseDelayMs ?? DEFAULT_BACKOFF_BASE_MS;
  const maxDelayMs = options.maxDelayMs ?? DEFAULT_BACKOFF_MAX_MS;
  const jitterRatio = options.jitterRatio ?? DEFAULT_BACKOFF_JITTER_RATIO;
  const retryStatuses = options.retryOnStatuses ?? DEFAULT_RETRY_STATUSES;
  const retryOnTimeout = options.retryOnTimeout ?? false;
  const retryOnNetworkError = options.retryOnNetworkError ?? false;
  const sleepFn = options.sleepFn ?? abortableSleep;
  const nowFn = options.nowFn ?? Date.now;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    if (options.signal?.aborted) {
      throw createAbortError();
    }

    const attemptController = new AbortController();
    let timedOut = false;

    const onExternalAbort = () => {
      attemptController.abort();
    };
    options.signal?.addEventListener('abort', onExternalAbort, { once: true });

    const timer = setTimeout(() => {
      timedOut = true;
      attemptController.abort();
    }, timeoutMs);

    try {
      const init: RequestInit = options.headers
        ? { headers: options.headers, signal: attemptController.signal }
        : { signal: attemptController.signal };

      const response = await fetchFn(url, init);
      if (!response.ok) {
        const status = typeof response.status === 'number' ? response.status : 0;
        const retryAfterMs = parseRetryAfterMs(
          (response as { headers?: unknown }).headers,
          nowFn()
        );
        throw new HttpStatusError(status, url, retryAfterMs);
      }

      return (await response.json()) as T;
    } catch (err) {
      if (options.signal?.aborted) {
        throw createAbortError();
      }

      const normalizedErr = timedOut ? new HttpTimeoutError(timeoutMs, url) : err;
      const canRetry = attempt < maxRetries;
      const shouldRetry =
        canRetry &&
        ((normalizedErr instanceof HttpStatusError &&
          retryStatuses.includes(normalizedErr.status)) ||
          (normalizedErr instanceof HttpTimeoutError && retryOnTimeout) ||
          (!(normalizedErr instanceof HttpStatusError) &&
            !(normalizedErr instanceof HttpTimeoutError) &&
            !isAbortError(normalizedErr) &&
            retryOnNetworkError));

      if (!shouldRetry) {
        throw normalizedErr;
      }

      const retryAfterMs =
        normalizedErr instanceof HttpStatusError ? normalizedErr.retryAfterMs : null;
      const delayMs = computeBackoffDelayMs(attempt, {
        baseDelayMs,
        maxDelayMs,
        jitterRatio,
        retryAfterMs,
        randomFn: options.randomFn,
      });

      await sleepFn(delayMs, options.signal);
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onExternalAbort);
    }
  }

  throw createAbortError('Unexpected retry termination');
}
