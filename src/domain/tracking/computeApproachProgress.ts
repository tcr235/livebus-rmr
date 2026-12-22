import type { TrackedBus } from '@/domain/models/transit';

export interface ApproachProgressInput {
  routeShortName: string;
  stopName: string;
  etaSeconds: number;
  distanceMeters: number;
  initialEtaSeconds?: number | null;
  initialDistanceMeters?: number | null;
  source: TrackedBus['source'];
  trafficLabel?: string;
}

export interface ApproachProgressState {
  progressPercent: number;
  etaMinutes: number;
  etaLabel: string;
  distanceLabel: string;
  statusText: string;
  lineLabel: string;
  sourceShortLabel: 'Estimado' | 'Tempo Real';
  isArriving: boolean;
}

function formatDistanceLabel(meters: number): string {
  const safeMeters = Math.max(0, Math.round(meters));
  if (safeMeters >= 1000) {
    return `${(safeMeters / 1000).toFixed(1).replace('.', ',')} km`;
  }
  return `${safeMeters} m`;
}

/**
 * Calcula progresso contínuo [5..100] de aproximação do ônibus até a parada selecionada.
 */
export function computeApproachProgress(
  input: ApproachProgressInput
): ApproachProgressState {
  const safeEta = Math.max(0, input.etaSeconds);
  const safeDist = Math.max(0, input.distanceMeters);
  const etaMinutes = Math.max(0, Math.round(safeEta / 60));
  const distanceLabel = formatDistanceLabel(safeDist);
  const sourceShortLabel: 'Estimado' | 'Tempo Real' =
    input.source === 'realtime' ? 'Tempo Real' : 'Estimado';
  const lineLabel = `Linha ${input.routeShortName}`;

  if (safeEta < 60 || safeDist < 100) {
    return {
      progressPercent: 100,
      etaMinutes: safeEta < 30 ? 0 : 1,
      etaLabel: 'Chegando',
      distanceLabel,
      statusText: 'Ônibus na parada',
      lineLabel,
      sourceShortLabel,
      isArriving: true,
    };
  }

  let ratio = 0.05;
  const initDist = input.initialDistanceMeters ?? 0;
  const initEta = input.initialEtaSeconds ?? 0;

  if (initDist > 120) {
    const remainingRatio = Math.min(1, Math.max(0, safeDist / initDist));
    ratio = 1 - remainingRatio;
  } else if (initEta > 60) {
    const remainingRatio = Math.min(1, Math.max(0, safeEta / initEta));
    ratio = 1 - remainingRatio;
  }

  const progressPercent = Math.min(99, Math.max(5, Math.round(ratio * 100)));
  const etaLabel = `${Math.max(1, etaMinutes)} min`;
  const trafficPart = input.trafficLabel ? ` · ${input.trafficLabel}` : '';
  const statusText = `A ${etaLabel} · ${distanceLabel}${trafficPart}`;

  return {
    progressPercent,
    etaMinutes: Math.max(1, etaMinutes),
    etaLabel,
    distanceLabel,
    statusText,
    lineLabel,
    sourceShortLabel,
    isArriving: false,
  };
}
