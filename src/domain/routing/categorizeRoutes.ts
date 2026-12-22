import type { PlannedItinerary } from './types';

export type RouteCategoryKey =
  | 'fastest'
  | 'least_walking'
  | 'cheapest'
  | 'fewest_transfers';

export type RouteCategoryFilter = 'all' | RouteCategoryKey | 'multimodal_bike';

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
  bonusBike: PlannedItinerary[];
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
  const aBikeCost = a.isMultimodalBike ? 1 : 0;
  const bBikeCost = b.isMultimodalBike ? 1 : 0;
  if (aBikeCost !== bBikeCost) {
    return aBikeCost - bBikeCost;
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
 * Organiza os itinerários em destaques por categoria, rotas restantes de ônibus
 * e seção bônus Ônibus + Bike (promovendo automaticamente quando uma rota multimodal vence categoria).
 */
export function categorizeRoutes(itineraries: readonly PlannedItinerary[]): CategorizedRoutesResult {
  if (itineraries.length === 0) {
    return {
      highlighted: [],
      remaining: [],
      bonusBike: [],
      winnersByCategory: {
        fastest: null,
        least_walking: null,
        cheapest: null,
        fewest_transfers: null,
      },
    };
  }

  const busOnly = itineraries.filter((it) => !it.isMultimodalBike);
  const bikeRoutes = itineraries.filter((it) => Boolean(it.isMultimodalBike));

  const busFastest = pickWinner(busOnly, compareFastest);
  const busLeastWalk = pickWinner(busOnly, compareLeastWalking);
  const busCheapest = pickWinner(busOnly, compareCheapest);
  const busFewestTransfers = pickWinner(busOnly, compareFewestTransfers);

  const bikeFastest = pickWinner(bikeRoutes, compareFastest);
  const bikeLeastWalk = pickWinner(bikeRoutes, compareLeastWalking);
  const bikeCheapest = pickWinner(bikeRoutes, compareCheapest);

  // Promoção merecida: Ônibus + Bike só substitui destaque se superar estritamente as rotas de ônibus (ou não houver ônibus)
  const winnersByCategory: Record<RouteCategoryKey, PlannedItinerary | null> = {
    fastest:
      !busFastest ||
      (bikeFastest && bikeFastest.totalDurationSeconds < busFastest.totalDurationSeconds)
        ? bikeFastest ?? busFastest
        : busFastest,
    least_walking:
      !busLeastWalk ||
      (bikeLeastWalk && bikeLeastWalk.totalWalkMeters < busLeastWalk.totalWalkMeters)
        ? bikeLeastWalk ?? busLeastWalk
        : busLeastWalk,
    cheapest:
      !busCheapest ||
      (bikeCheapest && bikeCheapest.fareInfo.fareCount < busCheapest.fareInfo.fareCount)
        ? bikeCheapest ?? busCheapest
        : busCheapest,
    fewest_transfers: busFewestTransfers ?? pickWinner(itineraries, compareFewestTransfers),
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

  const remaining = busOnly
    .filter((item) => !cardById.has(item.id))
    .sort(compareBalanced);

  const bonusBike = bikeRoutes
    .filter((item) => !cardById.has(item.id))
    .sort(compareBalanced);

  return {
    highlighted,
    remaining,
    bonusBike,
    winnersByCategory,
  };
}

export function filterCategorizedRoutes(
  result: CategorizedRoutesResult,
  filter: RouteCategoryFilter
): {
  highlighted: CategorizedRouteCard[];
  remaining: PlannedItinerary[];
  bonusBike: PlannedItinerary[];
} {
  if (filter === 'all') {
    return {
      highlighted: result.highlighted,
      remaining: result.remaining,
      bonusBike: result.bonusBike,
    };
  }

  if (filter === 'multimodal_bike') {
    const promotedBikes = result.highlighted.filter((c) => Boolean(c.itinerary.isMultimodalBike));
    return {
      highlighted: promotedBikes,
      remaining: [],
      bonusBike: result.bonusBike,
    };
  }

  const winner = result.winnersByCategory[filter];
  if (!winner) {
    return { highlighted: [], remaining: [], bonusBike: [] };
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
    bonusBike: [],
  };
}
