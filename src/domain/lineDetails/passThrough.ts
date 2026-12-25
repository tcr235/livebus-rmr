import type { PassThroughLine, PassThroughTripRow } from './types';

/**
 * Agrupa viagens origem→destino por linha/sentido e ordena pela próxima partida
 * (depois pelo tempo de trajeto). Linhas sem partidas restantes vão ao fim.
 */
export function rankPassThroughLines(rows: readonly PassThroughTripRow[]): PassThroughLine[] {
  const groups = new Map<string, PassThroughTripRow[]>();
  for (const row of rows) {
    const key = `${row.routeId}|${row.directionId}`;
    const list = groups.get(key);
    if (list) list.push(row);
    else groups.set(key, [row]);
  }

  const lines: PassThroughLine[] = [];
  for (const group of groups.values()) {
    const upcoming = group.filter((r) => r.waitSeconds >= 0);
    const next = upcoming.reduce<PassThroughTripRow | null>(
      (best, r) => (best === null || r.waitSeconds < best.waitSeconds ? r : best),
      null
    );
    const reference = next ?? group[0]!;
    const travelSeconds = next
      ? next.travelSeconds
      : Math.min(...group.map((r) => r.travelSeconds));
    lines.push({
      routeId: reference.routeId,
      routeShortName: reference.routeShortName,
      routeLongName: reference.routeLongName,
      directionId: reference.directionId,
      tripHeadsign: reference.tripHeadsign,
      nextDepartureSeconds: next?.departureSeconds ?? null,
      nextWaitSeconds: next?.waitSeconds ?? null,
      travelSeconds,
    });
  }

  return lines.sort((a, b) => {
    if ((a.nextWaitSeconds === null) !== (b.nextWaitSeconds === null)) {
      return a.nextWaitSeconds === null ? 1 : -1;
    }
    if (a.nextWaitSeconds !== null && b.nextWaitSeconds !== null) {
      if (a.nextWaitSeconds !== b.nextWaitSeconds) return a.nextWaitSeconds - b.nextWaitSeconds;
    }
    if (a.travelSeconds !== b.travelSeconds) return a.travelSeconds - b.travelSeconds;
    return a.routeShortName.localeCompare(b.routeShortName, 'pt-BR', { numeric: true });
  });
}
