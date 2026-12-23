import type { ShapePoint } from '@/domain/models/transit';

import { NEXT_SHIFT_START_SECONDS } from './itineraryBuilder';
import {
  discoverTopologyChains,
  findBalancedSpatialAccessStops,
  findSpatialAccessStops,
  type TopologyCandidateChain,
} from './patternGraph';
import {
  type ChainEvalCaches,
  evaluateChainTimetable,
  type EvaluatedChainResult,
  materializePatternItineraries,
  populateWinningShapes,
} from './patternTimetable';
import { rankAndDeduplicateItineraries } from './scoring';
import type {
  PlannedItinerary,
  RoutePlanRequest,
  RoutingDataSource,
  RoutingPatternNetwork,
} from './types';

function discoverForRadius(
  network: RoutingPatternNetwork,
  request: RoutePlanRequest,
  radiusMeters: number,
  maxStops: number,
  maxWalkMeters: number | null,
  maxTransfers: number,
  maxChains: number
): TopologyCandidateChain[] {
  const originStops = findSpatialAccessStops(network, request.origin.lat, request.origin.lon, radiusMeters, maxStops);
  const destStops = findSpatialAccessStops(network, request.destination.lat, request.destination.lon, radiusMeters, maxStops);
  if (originStops.length === 0 || destStops.length === 0) return [];
  return discoverTopologyChains({ network, originAccessStops: originStops, destAccessStops: destStops, maxWalkMeters, maxTransfers, maxChains });
}

function buildUnboundedChainPool(
  network: RoutingPatternNetwork,
  request: RoutePlanRequest,
  maxTransfers: number
): TopologyCandidateChain[] {
  // Faixa 1: caminhada curta (<= 1.0 km)
  const shortChains = discoverForRadius(network, request, 1000, 32, 1000, maxTransfers, 8);

  // Faixa 2: sem limite rígido equilibrado (paradas até 1 km + hubs TI/BRT/corredores até 3.5 km)
  const wideOpts = {
    maxWalkMeters: null,
    nearRadiusMeters: 1000,
    wideRadiusMeters: 3500,
    maxNearStops: 24,
    maxWideHubs: 10,
  };
  const originWide = findBalancedSpatialAccessStops(network, request.origin.lat, request.origin.lon, wideOpts);
  const destWide = findBalancedSpatialAccessStops(network, request.destination.lat, request.destination.lon, wideOpts);
  let wideChains: TopologyCandidateChain[] =
    originWide.length > 0 && destWide.length > 0
      ? discoverTopologyChains({ network, originAccessStops: originWide, destAccessStops: destWide, maxWalkMeters: null, maxTransfers, maxChains: 20 })
      : [];

  // Fallback para 5 km somente se ambas as faixas vierem vazias
  if (shortChains.length === 0 && wideChains.length === 0) {
    wideChains = discoverForRadius(network, request, 5000, 48, null, maxTransfers, 24);
  }

  // União preservando rotas de caminhada curta + variantes expressas (quando ganham >= 180s)
  const dedupedBySig = new Map<string, TopologyCandidateChain>();
  const extras: TopologyCandidateChain[] = [];
  for (const ch of shortChains) {
    if (!dedupedBySig.has(ch.signature)) dedupedBySig.set(ch.signature, ch);
  }
  for (const ch of wideChains) {
    const existing = dedupedBySig.get(ch.signature);
    if (!existing) {
      dedupedBySig.set(ch.signature, ch);
    } else if (existing.estimatedDurationSeconds - ch.estimatedDurationSeconds >= 180) {
      extras.push(ch);
    }
  }
  return [...Array.from(dedupedBySig.values()), ...extras].slice(0, 22);
}

export interface ActiveServiceContext {
  serviceIds: readonly string[];
  effectiveSeconds: number;
  isPostMidnightCarryover?: boolean;
}

interface EvaluateContext {
  request: RoutePlanRequest;
  dataSource: RoutingDataSource;
  shapeCache: Map<string, ShapePoint[]>;
  maxResults: number;
}

interface EvaluatedChainWithWait {
  result: EvaluatedChainResult;
  waitFromNow: number;
}

async function evaluateContextChains(
  chains: TopologyCandidateChain[],
  context: ActiveServiceContext,
  dataSource: RoutingDataSource
): Promise<EvaluatedChainWithWait[]> {
  const caches: ChainEvalCaches = {
    serviceKey: Array.from(context.serviceIds).sort().join('|'),
    depCache: new Map(),
    tripPairCache: new Map(),
  };
  const raw = await Promise.all(
    chains.map((chain) =>
      evaluateChainTimetable(chain, context.serviceIds, context.effectiveSeconds, dataSource, caches)
    )
  );
  const out: EvaluatedChainWithWait[] = [];
  for (const result of raw) {
    if (!result) continue;
    out.push({
      result,
      waitFromNow: Math.max(0, result.departureSeconds - context.effectiveSeconds),
    });
  }
  return out;
}

async function finalizeEvaluatedChains(
  evaluated: EvaluatedChainResult[],
  isNextShiftFallback: boolean,
  ctx: EvaluateContext
): Promise<PlannedItinerary[]> {
  if (evaluated.length === 0) return [];

  const built = await materializePatternItineraries(ctx.request, evaluated, { isNextShiftFallback });
  const ranked = rankAndDeduplicateItineraries(built, {
    onlySingleFare: ctx.request.onlySingleFare,
    maxResults: ctx.maxResults,
  });
  if (ranked.length === 0) return [];

  return populateWinningShapes(ranked, evaluated, ctx.dataSource, ctx.shapeCache);
}

function mergeContextEvaluations(
  batches: readonly EvaluatedChainWithWait[][]
): EvaluatedChainResult[] {
  const bestByKey = new Map<string, EvaluatedChainWithWait>();
  for (const batch of batches) {
    for (const item of batch) {
      const { chain } = item.result;
      const key = `${chain.signature}|${chain.originAccess.stop.stopId}|${chain.destAccess.stop.stopId}`;
      const existing = bestByKey.get(key);
      if (!existing || item.waitFromNow < existing.waitFromNow) {
        bestByKey.set(key, item);
      }
    }
  }
  return Array.from(bestByKey.values())
    .sort((a, b) => a.waitFromNow - b.waitFromNow)
    .map((item) => item.result);
}

async function evaluateAndRankChains(
  chains: TopologyCandidateChain[],
  activeContexts: readonly ActiveServiceContext[],
  nextShiftServiceIds: readonly string[],
  ctx: EvaluateContext
): Promise<PlannedItinerary[]> {
  if (chains.length === 0) return [];

  let evaluated: EvaluatedChainResult[];
  if (activeContexts.length === 1) {
    const single = await evaluateContextChains(chains, activeContexts[0]!, ctx.dataSource);
    evaluated = single.map((item) => item.result);
  } else {
    const batches = await Promise.all(
      activeContexts.map((context) => evaluateContextChains(chains, context, ctx.dataSource))
    );
    evaluated = mergeContextEvaluations(batches);
  }

  const nowResults = await finalizeEvaluatedChains(evaluated, false, ctx);
  if (nowResults.length > 0) return nowResults;

  // Fallback para próximo turno caso esteja fora do horário de operação (ex.: madrugada)
  if (nextShiftServiceIds.length > 0) {
    const nextShiftEval = await evaluateContextChains(
      chains.slice(0, 20),
      { serviceIds: nextShiftServiceIds, effectiveSeconds: NEXT_SHIFT_START_SECONDS },
      ctx.dataSource
    );
    return finalizeEvaluatedChains(
      nextShiftEval.map((item) => item.result),
      true,
      ctx
    );
  }
  return [];
}

export async function planWithPatternNetwork(
  request: RoutePlanRequest,
  dataSource: RoutingDataSource,
  activeContexts: readonly ActiveServiceContext[],
  nextShiftServiceIds: readonly string[]
): Promise<PlannedItinerary[]> {
  const network = await dataSource.getRoutePatternNetwork!();
  const maxWalkMeters =
    request.maxWalkKm !== null ? Math.max(100, Math.round(request.maxWalkKm * 1000)) : null;
  const maxTransfers = Math.max(0, Math.min(2, request.maxTransfers ?? 2));
  const ctx: EvaluateContext = {
    request,
    dataSource,
    shapeCache: new Map(),
    maxResults: request.maxResults ?? 10,
  };

  if (maxWalkMeters === null) {
    return evaluateAndRankChains(
      buildUnboundedChainPool(network, request, maxTransfers),
      activeContexts,
      nextShiftServiceIds,
      ctx
    );
  }

  const boundedChains = discoverForRadius(
    network,
    request,
    maxWalkMeters,
    36,
    maxWalkMeters,
    maxTransfers,
    28
  );
  return evaluateAndRankChains(boundedChains, activeContexts, nextShiftServiceIds, ctx);
}
