import type { DirectionTag } from '../gtfs/directionLabel';
import type { StopCategory } from '../models/transit';

/** Tipos de dia exibidos na ficha da linha (sem "Hoje": a ficha é um resumo da operação). */
export type HeadwayDayType = 'weekday' | 'saturday' | 'sunday';

export const HEADWAY_DAY_TYPES: readonly HeadwayDayType[] = ['weekday', 'saturday', 'sunday'];

export type HeadwayBandId = 'morningPeak' | 'offPeak' | 'eveningPeak' | 'lateNight';

export interface LineDirectionOption {
  directionId: number;
  directionTag: DirectionTag;
  headsign: string;
}

/** Parada de uma viagem representativa do sentido, com horário em segundos do dia de serviço. */
export interface LineStopEntry {
  stopId: string;
  stopName: string;
  stopCategory: StopCategory;
  stopSequence: number;
  arrivalSeconds: number;
}

export interface LineDetailsData {
  routeId: string;
  directionId: number;
  directions: LineDirectionOption[];
  stops: LineStopEntry[];
  /** Saídas (segundos desde 00:00 do dia de serviço, podem ser >= 86400) do primeiro ponto. */
  departuresByDayType: Record<HeadwayDayType, number[]>;
}

export interface LineStopProgress extends LineStopEntry {
  /** Tempo estimado desde a parada anterior (segundos); 0 na primeira. */
  secondsFromPrevious: number;
  /** Tempo estimado acumulado desde o início do sentido (segundos). */
  secondsFromStart: number;
}

export interface HeadwayBandSummary {
  bandId: HeadwayBandId;
  label: string;
  rangeLabel: string;
  tripCount: number;
  /** Intervalo médio em minutos (arredondado); null quando há menos de 2 saídas na faixa. */
  averageHeadwayMinutes: number | null;
}

export interface LineServiceSummary {
  tripCount: number;
  firstDepartureSeconds: number | null;
  lastDepartureSeconds: number | null;
  bands: HeadwayBandSummary[];
}

/** Viagem que liga origem → destino (origem antes do destino na mesma viagem). */
export interface PassThroughTripRow {
  tripId: string;
  routeId: string;
  routeShortName: string;
  routeLongName: string;
  directionId: number;
  tripHeadsign: string;
  departureSeconds: number;
  /** departureSeconds - segundos atuais do dia de serviço (negativo = já partiu). */
  waitSeconds: number;
  travelSeconds: number;
}

export interface PassThroughLine {
  routeId: string;
  routeShortName: string;
  routeLongName: string;
  directionId: number;
  tripHeadsign: string;
  /** Null quando não há mais partidas hoje. */
  nextDepartureSeconds: number | null;
  nextWaitSeconds: number | null;
  travelSeconds: number;
}

export interface PassThroughDestination {
  stopId: string;
  stopName: string;
  stopCategory: StopCategory;
  routeCount: number;
}
