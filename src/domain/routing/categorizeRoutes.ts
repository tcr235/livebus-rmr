import type { PlannedItinerary } from './types';

export type RouteCategoryKey =
  | 'fastest'
  | 'least_walking'
  | 'cheapest'
  | 'fewest_transfers';

export type RouteCategoryFilter = 'all' | RouteCategoryKey;

export interface RouteCategoryMeta {
  key: RouteCategoryKey;
  label: string;
  shortLabel: string;
}

export interface CategorizedRouteCard {
  itinerary: PlannedItinerary;
  categories: RouteCategoryKey[];
}

export interface CategorizedRoutesResult {
  highlighted: CategorizedRouteCard[];
  remaining: PlannedItinerary[];
  winnersByCategory: Record<RouteCategoryKey, PlannedItinerary | null>;
}

export const ROUTE_CATEGORY_ORDER: readonly RouteCategoryKey[] = [
  'fastest',
  'least_walking',
  'cheapest',
  'fewest_transfers',
] as const;

export const ROUTE_CATEGORY_META: Record<RouteCategoryKey, RouteCategoryMeta> = {
  fastest: {
    key: 'fastest',
    label: 'Mais rápida',
    shortLabel: 'Mais rápida',
  },
  least_walking: {
    key: 'least_walking',
    label: 'Menos caminhada',
    shortLabel: 'Menos caminhada',
  },
  cheapest: {
    key: 'cheapest',
    label: 'Mais econômica',
    shortLabel: 'Mais econômica',
  },
  fewest_transfers: {
    key: 'fewest_transfers',
    label: 'Menos baldeações',
    shortLabel: 'Menos baldeações',
  },
};

function compareFastest(a: PlannedItinerary, b: PlannedItinerary): number {
  if (a.totalDurationSeconds !== b.totalDurationSeconds) {
    return a.totalDurationSeconds - b.totalDurationSeconds;
  }
  if (a.fareInfo.fareCount !== b.fareInfo.fareCount) {
    return a.fareInfo.fareCount - b.fareInfo.fareCount;
  }
  if (a.totalWalkMeters !== b.totalWalkMeters) {
    return a.totalWalkMeters - b.totalWalkMeters;
  }
  return a.scoreSeconds - b.scoreSeconds;
}

function compareLeastWalking(a: PlannedItinerary, b: PlannedItinerary): number {
  if (a.totalWalkMeters !== b.totalWalkMeters) {
    return a.totalWalkMeters - b.totalWalkMeters;
  }
  if (a.totalDurationSeconds !== b.totalDurationSeconds) {
    return a.totalDurationSeconds - b.totalDurationSeconds;
  }
  return a.scoreSeconds - b.scoreSeconds;
}

function fareKindPriority(kind: PlannedItinerary['fareInfo']['kind']): number {
  switch (kind) {
    case 'direct':
      return 0;
    case 'physical_ti':
      return 1;
    case 'temporal_vem':
      return 2;
    case 'no_integration':
    default:
      return 3;
  }
}

function compareCheapest(a: PlannedItinerary, b: PlannedItinerary): number {
  if (a.fareInfo.fareCount !== b.fareInfo.fareCount) {
    return a.fareInfo.fareCount - b.fareInfo.fareCount;
  }
  if (a.fareInfo.isSingleFare !== b.fareInfo.isSingleFare) {
    return a.fareInfo.isSingleFare ? -1 : 1;
  }
  const kindDiff = fareKindPriority(a.fareInfo.kind) - fareKindPriority(b.fareInfo.kind);
  if (kindDiff !== 0) {
    return kindDiff;
  }
  if (a.totalDurationSeconds !== b.totalDurationSeconds) {
    return a.totalDurationSeconds - b.totalDurationSeconds;
  }
  return a.totalWalkMeters - b.totalWalkMeters;
}

function compareFewestTransfers(a: PlannedItinerary, b: PlannedItinerary): number {
  if (a.transfersCount !== b.transfersCount) {
    return a.transfersCount - b.transfersCount;
  }
  if (a.busCount !== b.busCount) {
    return a.busCount - b.busCount;
  }
  if (a.totalDurationSeconds !== b.totalDurationSeconds) {
    return a.totalDurationSeconds - b.totalDurationSeconds;
  }
  return a.totalWalkMeters - b.totalWalkMeters;
}

function compareBalanced(a: PlannedItinerary, b: PlannedItinerary): number {
  if (a.scoreSeconds !== b.scoreSeconds) {
    return a.scoreSeconds - b.scoreSeconds;
  }
  if (a.totalDurationSeconds !== b.totalDurationSeconds) {
    return a.totalDurationSeconds - b.totalDurationSeconds;
  }
  return a.totalWalkMeters - b.totalWalkMeters;
}

function pickWinner(
  itineraries: readonly PlannedItinerary[],
  comparator: (a: PlannedItinerary, b: PlannedItinerary) => number
): PlannedItinerary | null {
  if (itineraries.length === 0) {
    return null;
  }
  let best = itineraries[0]!;
  for (let i = 1; i < itineraries.length; i += 1) {
    const candidate = itineraries[i]!;
    if (comparator(candidate, best) < 0) {
      best = candidate;
    }
  }
  return best;
}

/**
 * Organiza os itinerários em destaques por categoria (sem duplicar a mesma rota)
 * e lista restante ordenada por score equilibrado.
 */
export function categorizeRoutes(itineraries: readonly PlannedItinerary[]): CategorizedRoutesResult {
  if (itineraries.length === 0) {
    return {
      highlighted: [],
      remaining: [],
      winnersByCategory: {
        fastest: null,
        least_walking: null,
        cheapest: null,
        fewest_transfers: null,
      },
    };
  }

  const winnersByCategory: Record<RouteCategoryKey, PlannedItinerary | null> = {
    fastest: pickWinner(itineraries, compareFastest),
    least_walking: pickWinner(itineraries, compareLeastWalking),
    cheapest: pickWinner(itineraries, compareCheapest),
    fewest_transfers: pickWinner(itineraries, compareFewestTransfers),
  };

  const highlighted: CategorizedRouteCard[] = [];
  const cardById = new Map<string, CategorizedRouteCard>();

  for (const cat of ROUTE_CATEGORY_ORDER) {
    const winner = winnersByCategory[cat];
    if (!winner) continue;
    const existing = cardById.get(winner.id);
    if (existing) {
      if (!existing.categories.includes(cat)) {
        existing.categories.push(cat);
      }
    } else {
      const card: CategorizedRouteCard = {
        itinerary: winner,
        categories: [cat],
      };
      cardById.set(winner.id, card);
      highlighted.push(card);
    }
  }

  const remaining = itineraries
    .filter((item) => !cardById.has(item.id))
    .sort(compareBalanced);

  return {
    highlighted,
    remaining,
    winnersByCategory,
  };
}

export function filterCategorizedRoutes(
  result: CategorizedRoutesResult,
  filter: RouteCategoryFilter
): { highlighted: CategorizedRouteCard[]; remaining: PlannedItinerary[] } {
  if (filter === 'all') {
    return {
      highlighted: result.highlighted,
      remaining: result.remaining,
    };
  }

  const winner = result.winnersByCategory[filter];
  if (!winner) {
    return { highlighted: [], remaining: [] };
  }

  const highlightedCard = result.highlighted.find((card) => card.itinerary.id === winner.id);
  return {
    highlighted: [
      {
        itinerary: winner,
        categories: highlightedCard ? highlightedCard.categories : [filter],
      },
    ],
    remaining: [],
  };
}
