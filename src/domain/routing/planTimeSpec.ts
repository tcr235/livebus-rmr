import {
  type DayType,
  DAY_TYPE_LABELS,
  daysBetweenYYYYMMDD,
  recifeDateFromServiceSeconds,
  resolveDayTypeDate,
} from '@/domain/gtfs/dayType';
import { formatSecondsToHHMM, getRecifeDateTimeParts } from '@/domain/gtfs/time';

import { planTransitRoutes } from './raptor';
import type { PlannedItinerary, RoutePlanRequest, RoutingDataSource } from './types';

export type PlanTimeMode = 'now' | 'depart' | 'arrive';

export interface PlanTimeSpec {
  mode: PlanTimeMode;
  dayType: DayType;
  /** Segundos desde 00:00 (America/Recife) do horário desejado; ignorado em `now`. */
  secondsOfDay: number;
}

export const DEFAULT_PLAN_TIME_SPEC: PlanTimeSpec = {
  mode: 'now',
  dayType: 'today',
  secondsOfDay: 8 * 3600,
};

export const TIME_STEP_SECONDS = 15 * 60;

/** Antecedências (min) das janelas de partida avaliadas no modo "Chegar até". */
export const ARRIVE_BY_LOOKBACK_MINUTES = [20, 45, 90, 150] as const;

const CARRYOVER_WINDOW_SECONDS = 5 * 3600;

export function normalizeSecondsOfDay(seconds: number): number {
  return ((Math.round(seconds) % 86400) + 86400) % 86400;
}

export function stepSecondsOfDay(seconds: number, deltaSteps: number): number {
  return normalizeSecondsOfDay(seconds + deltaSteps * TIME_STEP_SECONDS);
}

/** Arredonda para cima ao próximo múltiplo de 15 min (ponto de partida do seletor). */
export function roundUpToStep(seconds: number): number {
  return normalizeSecondsOfDay(Math.ceil(seconds / TIME_STEP_SECONDS) * TIME_STEP_SECONDS);
}

export function describePlanTimeSpec(spec: PlanTimeSpec): string {
  if (spec.mode === 'now') return 'Sair agora';
  const verb = spec.mode === 'depart' ? 'Sair às' : 'Chegar até';
  return `${verb} ${formatSecondsToHHMM(spec.secondsOfDay)} · ${DAY_TYPE_LABELS[spec.dayType]}`;
}

/**
 * Instante de referência (America/Recife) para a consulta, deslocado
 * `offsetSeconds` antes do horário-alvo. "Agora" ignora o tipo de dia.
 */
export function resolvePlanReferenceDate(
  spec: PlanTimeSpec,
  now: Date,
  offsetSeconds = 0
): Date {
  if (spec.mode === 'now') return now;
  const { dateStr } = resolveDayTypeDate(spec.dayType, now);
  return recifeDateFromServiceSeconds(dateStr, spec.secondsOfDay - offsetSeconds);
}

/**
 * Filtra itinerários que chegam até `targetSeconds` (no dia de serviço do alvo).
 * `referenceDate` é o instante usado como `now` do planejador; os segundos dos
 * itinerários estão no referencial do dia dessa referência (ou do dia anterior,
 * quando vierem do contexto pós-meia-noite >= 24:00:00).
 */
export function filterItinerariesArrivingBy(
  itineraries: readonly PlannedItinerary[],
  referenceDate: Date,
  targetDateStr: string,
  targetSeconds: number
): PlannedItinerary[] {
  const ref = getRecifeDateTimeParts(referenceDate);
  const dayDiff = daysBetweenYYYYMMDD(ref.dateStr, targetDateStr);
  return itineraries.filter((it) => {
    if (it.isNextShiftFallback) return false;
    const isCarryover =
      ref.secondsSinceMidnight < CARRYOVER_WINDOW_SECONDS && it.departureSeconds >= 86400;
    const arrivalInTargetFrame =
      it.arrivalSeconds - (isCarryover ? 86400 : 0) - dayDiff * 86400;
    return arrivalInTargetFrame <= targetSeconds;
  });
}

function itineraryKey(it: PlannedItinerary): string {
  const buses = it.legs
    .filter((leg) => leg.kind === 'bus')
    .map((leg) => `${leg.tripId}@${leg.boardSeconds}`)
    .join('>');
  return buses || it.id;
}

async function planArriveBy(
  request: RoutePlanRequest,
  dataSource: RoutingDataSource,
  spec: PlanTimeSpec
): Promise<PlannedItinerary[]> {
  const { dateStr: targetDateStr } = resolveDayTypeDate(spec.dayType, request.now);
  const batches = await Promise.all(
    ARRIVE_BY_LOOKBACK_MINUTES.map(async (minutes) => {
      const referenceDate = resolvePlanReferenceDate(spec, request.now, minutes * 60);
      const planned = await planTransitRoutes({ ...request, now: referenceDate }, dataSource);
      const ref = getRecifeDateTimeParts(referenceDate);
      const dayDiff = daysBetweenYYYYMMDD(ref.dateStr, targetDateStr);
      return filterItinerariesArrivingBy(planned, referenceDate, targetDateStr, spec.secondsOfDay).map(
        (it) => {
          const carry =
            ref.secondsSinceMidnight < CARRYOVER_WINDOW_SECONDS && it.departureSeconds >= 86400;
          const shift = (carry ? 86400 : 0) + dayDiff * 86400;
          return { it, absDeparture: it.departureSeconds - shift };
        }
      );
    })
  );

  const unique = new Map<string, { it: PlannedItinerary; absDeparture: number }>();
  for (const entry of batches.flat()) {
    const key = itineraryKey(entry.it);
    if (!unique.has(key)) unique.set(key, entry);
  }

  // Sai o mais tarde possível (menos espera na origem) e, em empate, o mais rápido.
  return Array.from(unique.values())
    .sort(
      (a, b) =>
        b.absDeparture - a.absDeparture || a.it.totalDurationSeconds - b.it.totalDurationSeconds
    )
    .slice(0, request.maxResults ?? 10)
    .map((entry) => entry.it);
}

/**
 * Planeja com o RAPTOR local conforme o modo temporal:
 * - `now`: comportamento atual;
 * - `depart`: janela de partida a partir de HH:MM no tipo de dia escolhido;
 * - `arrive`: apenas itinerários que chegam até HH:MM, priorizando a saída mais tardia.
 */
export async function planTransitRoutesForTimeSpec(
  request: RoutePlanRequest,
  dataSource: RoutingDataSource,
  spec: PlanTimeSpec
): Promise<PlannedItinerary[]> {
  if (spec.mode === 'now') {
    return planTransitRoutes(request, dataSource);
  }
  const planned =
    spec.mode === 'depart'
      ? await planTransitRoutes(
          { ...request, now: resolvePlanReferenceDate(spec, request.now) },
          dataSource
        )
      : await planArriveBy(request, dataSource, spec);
  const notice = `Horário programado · ${describePlanTimeSpec(spec)}`;
  return planned.map((it) => (it.scheduleNotice ? it : { ...it, scheduleNotice: notice }));
}
