import type { Stop } from '@/domain/models/transit';

import type { BusLeg, FareIntegrationInfo } from './types';

export const TEMPORAL_INTEGRATION_LIMIT_SECONDS = 7200; // 2 horas (120 min)

export function isPhysicalTiTransfer(
  alightStop: Stop,
  boardStop: Stop,
  walkMeters: number
): boolean {
  const isTiOrBrt = (cat: Stop['stopCategory']) => cat === 'ti' || cat === 'brt';
  if (!isTiOrBrt(alightStop.stopCategory) || !isTiOrBrt(boardStop.stopCategory)) {
    return false;
  }

  if (alightStop.stopId === boardStop.stopId) {
    return true;
  }
  if (
    alightStop.parentStation &&
    boardStop.parentStation &&
    alightStop.parentStation === boardStop.parentStation
  ) {
    return true;
  }
  if (
    alightStop.parentStation === boardStop.stopId ||
    boardStop.parentStation === alightStop.stopId
  ) {
    return true;
  }

  return walkMeters <= 180;
}

export function classifyFareIntegration(
  busLegs: readonly BusLeg[],
  transferWalkMeters: readonly number[]
): FareIntegrationInfo {
  if (busLegs.length <= 1) {
    return {
      kind: 'direct',
      fareCount: 1,
      isSingleFare: true,
      badgeLabel: '1 passagem · Direto',
      badgeTone: 'success',
      note: null,
    };
  }

  let fareCount = 1;
  let windowStartBoardSeconds = busLegs[0]!.boardSeconds;
  let temporalUsedInWindow = 0;
  let usedTemporal = false;
  let usedPhysicalTi = false;

  for (let i = 0; i < busLegs.length - 1; i += 1) {
    const legA = busLegs[i]!;
    const legB = busLegs[i + 1]!;
    const walkMeters = transferWalkMeters[i] ?? 0;

    if (isPhysicalTiTransfer(legA.alightStop, legB.boardStop, walkMeters)) {
      usedPhysicalTi = true;
      continue;
    }

    const distinctLines =
      legA.routeId !== legB.routeId && legA.routeShortName !== legB.routeShortName;
    const withinWindow =
      legB.boardSeconds - windowStartBoardSeconds <= TEMPORAL_INTEGRATION_LIMIT_SECONDS;

    if (distinctLines && withinWindow && temporalUsedInWindow < 1) {
      temporalUsedInWindow += 1;
      usedTemporal = true;
    } else {
      fareCount += 1;
      windowStartBoardSeconds = legB.boardSeconds;
      temporalUsedInWindow = 0;
    }
  }

  if (fareCount === 1 && !usedTemporal && usedPhysicalTi) {
    return {
      kind: 'physical_ti',
      fareCount: 1,
      isSingleFare: true,
      badgeLabel: '1 passagem · Integração física (TI)',
      badgeTone: 'success',
      note: 'Integração gratuita dentro do Terminal Integrado / Estação BRT.',
    };
  }

  if (fareCount === 1 && usedTemporal) {
    return {
      kind: 'temporal_vem',
      fareCount: 1,
      isSingleFare: true,
      badgeLabel: '1 passagem · Integração temporal (VEM)',
      badgeTone: 'info',
      note: 'Válida com cartão VEM em até 2h entre embarques de linhas distintas.',
    };
  }

  return {
    kind: 'no_integration',
    fareCount,
    isSingleFare: false,
    badgeLabel: `Sem integração · ${fareCount} passagens`,
    badgeTone: 'warning',
    note:
      temporalUsedInWindow >= 1
        ? 'Excede o limite de 1 integração temporal ou envolve reembarque na mesma linha.'
        : 'Trechos sem cobertura de integração tarifária única.',
  };
}
