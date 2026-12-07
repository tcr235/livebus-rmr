import type { BusLeg, PlannedItinerary, RouteHighlightTag } from './types';

export const TRANSFER_PENALTY_SECONDS = 12 * 60;
export const EXTRA_FARE_PENALTY_SECONDS = 10 * 60;
export const SINGLE_FARE_BONUS_SECONDS = 120;
export const WALK_PREFERENCE_WEIGHT = 0.25;

export function computeItineraryScore(itinerary: {
  totalDurationSeconds: number;
  totalWalkSeconds?: number;
  transfersCount: number;
  fareInfo: PlannedItinerary['fareInfo'];
}): number {
  const extraFares = Math.max(0, itinerary.fareInfo.fareCount - 1);
  const singleFareBonus = itinerary.fareInfo.isSingleFare ? SINGLE_FARE_BONUS_SECONDS : 0;
  const walkPenalty = Math.round((itinerary.totalWalkSeconds ?? 0) * WALK_PREFERENCE_WEIGHT);

  return (
    itinerary.totalDurationSeconds +
    walkPenalty +
    itinerary.transfersCount * TRANSFER_PENALTY_SECONDS +
    extraFares * EXTRA_FARE_PENALTY_SECONDS -
    singleFareBonus
  );
}

function routeChainSignature(itinerary: PlannedItinerary): string {
  return itinerary.legs
    .filter((l): l is BusLeg => l.kind === 'bus')
    .map((l) => `${l.routeId}:${l.directionId}`)
    .join('>');
}

export function rankAndDeduplicateItineraries(
  candidates: readonly PlannedItinerary[],
  options: { onlySingleFare?: boolean; maxResults?: number } = {}
): PlannedItinerary[] {
  const maxResults = options.maxResults ?? 10;
  const filtered = options.onlySingleFare
    ? candidates.filter((c) => c.fareInfo.isSingleFare)
    : [...candidates];

  if (filtered.length === 0) {
    return [];
  }

  const sorted = [...filtered].sort((a, b) => {
    if (a.scoreSeconds !== b.scoreSeconds) {
      return a.scoreSeconds - b.scoreSeconds;
    }
    if (a.totalDurationSeconds !== b.totalDurationSeconds) {
      return a.totalDurationSeconds - b.totalDurationSeconds;
    }
    return a.totalWalkMeters - b.totalWalkMeters;
  });

  const uniquePool: PlannedItinerary[] = [];
  const seenSignatures = new Set<string>();
  for (const item of sorted) {
    const sig = routeChainSignature(item);
    if (!sig || seenSignatures.has(sig)) {
      continue;
    }
    seenSignatures.add(sig);
    uniquePool.push({ ...item, highlights: [] });
  }

  if (uniquePool.length === 0) {
    return [];
  }

  let deduplicated: PlannedItinerary[];
  if (uniquePool.length <= maxResults) {
    deduplicated = uniquePool;
  } else {
    // Preserva vencedores Pareto (mais rápida, menos caminhada, mais econômica, menos baldeações)
    const selectedById = new Map<string, PlannedItinerary>();
    const pickBest = (cmp: (a: PlannedItinerary, b: PlannedItinerary) => number) => {
      let best = uniquePool[0]!;
      for (let i = 1; i < uniquePool.length; i += 1) {
        if (cmp(uniquePool[i]!, best) < 0) {
          best = uniquePool[i]!;
        }
      }
      if (selectedById.size < maxResults) {
        selectedById.set(best.id, best);
      }
    };

    pickBest((a, b) =>
      a.totalDurationSeconds !== b.totalDurationSeconds
        ? a.totalDurationSeconds - b.totalDurationSeconds
        : a.fareInfo.fareCount - b.fareInfo.fareCount
    );
    pickBest((a, b) =>
      a.totalWalkMeters !== b.totalWalkMeters
        ? a.totalWalkMeters - b.totalWalkMeters
        : a.totalDurationSeconds - b.totalDurationSeconds
    );
    pickBest((a, b) =>
      a.fareInfo.fareCount !== b.fareInfo.fareCount
        ? a.fareInfo.fareCount - b.fareInfo.fareCount
        : a.totalDurationSeconds - b.totalDurationSeconds
    );
    pickBest((a, b) =>
      a.transfersCount !== b.transfersCount
        ? a.transfersCount - b.transfersCount
        : a.totalDurationSeconds - b.totalDurationSeconds
    );

    // Garante mistura diversa em "Outras opções" incluindo opções de menor caminhada
    const remainingByWalk = [...uniquePool].sort((a, b) =>
      a.totalWalkMeters !== b.totalWalkMeters
        ? a.totalWalkMeters - b.totalWalkMeters
        : a.totalDurationSeconds - b.totalDurationSeconds
    );
    let walkAdded = 0;
    for (const item of remainingByWalk) {
      if (selectedById.size >= maxResults || walkAdded >= 3) break;
      if (!selectedById.has(item.id)) {
        selectedById.set(item.id, item);
        walkAdded += 1;
      }
    }

    for (const item of uniquePool) {
      if (selectedById.size >= maxResults) break;
      if (!selectedById.has(item.id)) {
        selectedById.set(item.id, item);
      }
    }

    deduplicated = Array.from(selectedById.values()).sort((a, b) => {
      if (a.scoreSeconds !== b.scoreSeconds) {
        return a.scoreSeconds - b.scoreSeconds;
      }
      if (a.totalDurationSeconds !== b.totalDurationSeconds) {
        return a.totalDurationSeconds - b.totalDurationSeconds;
      }
      return a.totalWalkMeters - b.totalWalkMeters;
    });
  }

  const minDuration = Math.min(...deduplicated.map((i) => i.totalDurationSeconds));
  const minBuses = Math.min(...deduplicated.map((i) => i.busCount));

  return deduplicated.map((item) => {
    const highlights: RouteHighlightTag[] = [];
    if (item.totalDurationSeconds === minDuration) {
      highlights.push('fastest');
    }
    if (item.busCount === 1) {
      highlights.push('direct');
    } else if (item.busCount === minBuses) {
      highlights.push('fewest_buses');
    }
    if (item.fareInfo.isSingleFare) {
      highlights.push('single_fare');
    }
    return {
      ...item,
      highlights,
    };
  });
}
