import type { TrackingSource } from '@/domain/models/transit';

/** Origem da informação falada: telemetria real ou estimativa por tabela/trânsito. */
export type SpokenSource = 'realtime' | 'estimated';

export function toSpokenSource(source: TrackingSource | 'realtime' | 'estimated'): SpokenSource {
  return source === 'realtime' ? 'realtime' : 'estimated';
}

export function spokenSourceLabel(source: SpokenSource): string {
  return source === 'realtime' ? 'tempo real' : 'estimado por tabela';
}

function plural(value: number, singular: string, pluralForm: string): string {
  return `${value} ${value === 1 ? singular : pluralForm}`;
}

/** "4 minutos", "1 minuto", "1 hora e 5 minutos". Valores < 1 min viram "menos de 1 minuto". */
export function formatSpokenDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  if (safe < 60) return 'menos de 1 minuto';
  const totalMinutes = Math.round(safe / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return plural(minutes, 'minuto', 'minutos');
  if (minutes === 0) return plural(hours, 'hora', 'horas');
  return `${plural(hours, 'hora', 'horas')} e ${plural(minutes, 'minuto', 'minutos')}`;
}

/** Frase "sai em 4 minutos" / "sai agora". */
export function formatSpokenDeparture(etaSeconds: number): string {
  if (etaSeconds < 60) return 'sai agora';
  return `sai em ${formatSpokenDuration(etaSeconds)}`;
}

/**
 * Horário GTFS falado. Horas >= 24 pertencem ao dia de serviço anterior e são
 * faladas como madrugada do dia seguinte ("24:15:00" -> "00:15 da madrugada, dia seguinte").
 */
export function formatSpokenClock(gtfsTime: string): string {
  const match = /^(\d{1,3}):(\d{2})(?::\d{2})?$/.exec(gtfsTime.trim());
  if (!match) return gtfsTime;
  const hours = Number(match[1]);
  const minutes = match[2];
  if (hours >= 24) {
    const wrapped = String(hours % 24).padStart(2, '0');
    return `${wrapped}:${minutes} da madrugada, dia seguinte`;
  }
  return `${String(hours).padStart(2, '0')}:${minutes}`;
}

export interface ArrivalSpokenInput {
  routeShortName: string;
  etaSeconds: number;
  source?: SpokenSource;
  tripHeadsign?: string;
  scheduledTime?: string;
}

/** Ex.: "Linha 2920, sai em 4 minutos, estimado por tabela". */
export function buildArrivalSpokenLabel(input: ArrivalSpokenInput): string {
  const parts = [
    `Linha ${input.routeShortName}`,
    formatSpokenDeparture(input.etaSeconds),
    spokenSourceLabel(input.source ?? 'estimated'),
  ];
  if (input.tripHeadsign) parts.push(`sentido ${input.tripHeadsign}`);
  if (input.scheduledTime) parts.push(`horário previsto ${formatSpokenClock(input.scheduledTime)}`);
  return parts.join(', ');
}

export interface FocusSpokenInput {
  routeShortName: string;
  stopName: string;
  etaSeconds: number | null;
  source: SpokenSource;
  awaitingDeparture?: boolean;
}

/** Resumo falado do Modo Foco; sempre distingue 'estimado' de 'tempo real'. */
export function buildFocusSpokenLabel(input: FocusSpokenInput): string {
  const head = `Acompanhando linha ${input.routeShortName} até ${input.stopName}`;
  if (input.etaSeconds === null) return `${head}, sem veículo ativo`;
  const eta =
    input.etaSeconds < 60
      ? 'chegando agora'
      : `${input.awaitingDeparture ? 'sai' : 'chega'} em ${formatSpokenDuration(input.etaSeconds)}`;
  return `${head}, ${eta}, ${spokenSourceLabel(input.source)}`;
}

/** Texto de anúncio de aproximação/mudança de ETA no Modo Foco. */
export function buildEtaAnnouncement(input: Omit<FocusSpokenInput, 'etaSeconds'> & { etaSeconds: number }): string {
  const base =
    input.etaSeconds < 60
      ? `Linha ${input.routeShortName} chegando em ${input.stopName}`
      : `Linha ${input.routeShortName} ${input.awaitingDeparture ? 'sai' : 'chega'} em ${formatSpokenDuration(input.etaSeconds)}`;
  return `${base}, ${spokenSourceLabel(input.source)}`;
}

export function buildDistanceSpokenLabel(meters: number): string {
  const safe = Math.max(0, Math.round(meters));
  if (safe >= 1000) return `${(safe / 1000).toFixed(1).replace('.', ',')} quilômetros`;
  return `${safe} metros`;
}
