import type { Stop } from '@/domain/models/transit';

import { isPhysicalTiTransfer } from './fareIntegration';
import { EXTRA_FARE_PENALTY_SECONDS, TRANSFER_PENALTY_SECONDS } from './scoring';
import type { RoutePattern, RoutingPatternNetwork } from './types';
import { estimateWalkMetrics } from './walking';

export const FOOTPATH_TRANSFER_RADIUS_METERS = 450;
const CELL_DEG = 0.0045; // ~500m

export interface SpatialAccessStop {
  stop: Stop;
  walkMeters: number;
  walkSeconds: number;
}

export interface TopologyLeg {
  pattern: RoutePattern;
  boardStop: Stop;
  boardPos: number;
  alightStop: Stop;
  alightPos: number;
}

export interface TopologyTransfer {
  fromStop: Stop;
  toStop: Stop;
  walkMeters: number;
  walkSeconds: number;
  isInsideTi: boolean;
}

export interface TopologyCandidateChain {
  signature: string;
  originAccess: SpatialAccessStop;
  destAccess: SpatialAccessStop;
  legs: TopologyLeg[];
  transfers: TopologyTransfer[];
  totalWalkMeters: number;
  estimatedDurationSeconds: number;
  estimatedScore: number;
}

interface PatternOccurrence {
  patternIdx: number;
  stopPos: number;
}

interface PatternIndex {
  network: RoutingPatternNetwork;
  grid: Map<string, Stop[]>;
  stopToOccurrences: Map<string, PatternOccurrence[]>;
  siblingsByParent: Map<string, Stop[]>;
  neighborTransfersCache: Map<string, TopologyTransfer[]>;
}

const indexCache = new WeakMap<RoutingPatternNetwork, PatternIndex>();

function cellKey(lat: number, lon: number): string {
  return `${Math.floor(lat / CELL_DEG)}:${Math.floor(lon / CELL_DEG)}`;
}

function getOrBuildIndex(network: RoutingPatternNetwork): PatternIndex {
  const cached = indexCache.get(network);
  if (cached) return cached;

  const grid = new Map<string, Stop[]>();
  const siblingsByParent = new Map<string, Stop[]>();

  for (const stop of network.stopsById.values()) {
    const key = cellKey(stop.stopLat, stop.stopLon);
    const cellList = grid.get(key) ?? [];
    cellList.push(stop);
    grid.set(key, cellList);

    if (stop.parentStation || stop.locationType === 1 || stop.stopCategory === 'ti' || stop.stopCategory === 'brt') {
      const parentKey = stop.parentStation ?? stop.stopId;
      const sibs = siblingsByParent.get(parentKey) ?? [];
      sibs.push(stop);
      siblingsByParent.set(parentKey, sibs);
    }
  }

  const stopToOccurrences = new Map<string, PatternOccurrence[]>();
  for (let pIdx = 0; pIdx < network.patterns.length; pIdx += 1) {
    const pattern = network.patterns[pIdx]!;
    for (let pos = 0; pos < pattern.stopIds.length; pos += 1) {
      const stopId = pattern.stopIds[pos]!;
      const occ = stopToOccurrences.get(stopId) ?? [];
      occ.push({ patternIdx: pIdx, stopPos: pos });
      stopToOccurrences.set(stopId, occ);
    }
  }

  const built: PatternIndex = {
    network,
    grid,
    stopToOccurrences,
    siblingsByParent,
    neighborTransfersCache: new Map(),
  };
  indexCache.set(network, built);
  return built;
}

export function findSpatialAccessStops(
  network: RoutingPatternNetwork,
  lat: number,
  lon: number,
  radiusMeters: number,
  maxStops = 35
): SpatialAccessStop[] {
  const index = getOrBuildIndex(network);
  const cellSpan = Math.max(1, Math.ceil(radiusMeters / 450));
  const baseLatCell = Math.floor(lat / CELL_DEG);
  const baseLonCell = Math.floor(lon / CELL_DEG);

  const raw: SpatialAccessStop[] = [];
  for (let dLat = -cellSpan; dLat <= cellSpan; dLat += 1) {
    for (let dLon = -cellSpan; dLon <= cellSpan; dLon += 1) {
      const cell = index.grid.get(`${baseLatCell + dLat}:${baseLonCell + dLon}`);
      if (!cell) continue;
      for (const stop of cell) {
        const metrics = estimateWalkMetrics(lat, lon, stop.stopLat, stop.stopLon);
        if (metrics.distanceMeters <= radiusMeters) {
          raw.push({ stop, walkMeters: metrics.distanceMeters, walkSeconds: metrics.durationSeconds });
        }
      }
    }
  }

  raw.sort((a, b) => a.walkMeters - b.walkMeters);

  const selected = new Map<string, SpatialAccessStop>();
  for (const item of raw.slice(0, maxStops)) {
    selected.set(item.stop.stopId, item);
  }

  // Garante todas as plataformas filhas de TIs/BRTs encontrados
  for (const item of Array.from(selected.values())) {
    const parentKey = item.stop.parentStation ?? item.stop.stopId;
    for (const sib of index.siblingsByParent.get(parentKey) ?? []) {
      if (!selected.has(sib.stopId)) {
        selected.set(sib.stopId, {
          stop: sib,
          walkMeters: item.walkMeters,
          walkSeconds: item.walkSeconds,
        });
      }
    }
  }

  return Array.from(selected.values()).sort((a, b) => a.walkMeters - b.walkMeters);
}

/**
 * Garante equilíbrio entre paradas imediatamente próximas ao usuário (<= 1 km)
 * e grandes terminais/corredores mais distantes quando `maxWalkMeters === null`,
 * evitando que paradas distantes expulsem as paradas menores da rua.
 */
export function findBalancedSpatialAccessStops(
  network: RoutingPatternNetwork,
  lat: number,
  lon: number,
  options: {
    maxWalkMeters: number | null;
    nearRadiusMeters?: number;
    wideRadiusMeters?: number;
    maxNearStops?: number;
    maxWideHubs?: number;
  }
): SpatialAccessStop[] {
  if (options.maxWalkMeters !== null) {
    return findSpatialAccessStops(network, lat, lon, options.maxWalkMeters, 36);
  }

  const index = getOrBuildIndex(network);
  const nearRadius = options.nearRadiusMeters ?? 1000;
  const wideRadius = options.wideRadiusMeters ?? 3500;
  const maxNearStops = options.maxNearStops ?? 36;
  const maxWideHubs = options.maxWideHubs ?? 12;

  const nearStops = findSpatialAccessStops(network, lat, lon, nearRadius, maxNearStops);
  const wideAll = findSpatialAccessStops(network, lat, lon, wideRadius, 90);

  const combined = new Map<string, SpatialAccessStop>();
  for (const item of nearStops) {
    combined.set(item.stop.stopId, item);
  }

  // Se houver menos de 12 paradas dentro de 1 km, garante no mínimo as 12 mais próximas no raio amplo
  if (combined.size < 12) {
    for (const item of wideAll) {
      if (combined.size >= 12) break;
      if (!combined.has(item.stop.stopId)) {
        combined.set(item.stop.stopId, item);
      }
    }
  }

  // Adiciona hubs relevantes (TI, BRT ou pontos com >= 4 linhas) no raio amplo
  let addedHubs = 0;
  for (const item of wideAll) {
    if (addedHubs >= maxWideHubs) break;
    if (combined.has(item.stop.stopId)) continue;
    const occCount = index.stopToOccurrences.get(item.stop.stopId)?.length ?? 0;
    const isHub =
      item.stop.stopCategory === 'ti' ||
      item.stop.stopCategory === 'brt' ||
      occCount >= 4;
    if (isHub) {
      combined.set(item.stop.stopId, item);
      addedHubs += 1;
    }
  }

  return Array.from(combined.values()).sort((a, b) => a.walkMeters - b.walkMeters);
}

function getTransferNeighbors(index: PatternIndex, stop: Stop): TopologyTransfer[] {
  const cached = index.neighborTransfersCache.get(stop.stopId);
  if (cached) return cached;

  const byTarget = new Map<string, TopologyTransfer>();

  // 1. Transferência dentro do mesmo TI/BRT (walkMeters = 0)
  const parentKey = stop.parentStation ?? stop.stopId;
  for (const sib of index.siblingsByParent.get(parentKey) ?? []) {
    if (sib.stopId === stop.stopId) continue;
    byTarget.set(sib.stopId, {
      fromStop: stop,
      toStop: sib,
      walkMeters: 0,
      walkSeconds: 0,
      isInsideTi: true,
    });
  }

  // 2. Mesma parada
  byTarget.set(stop.stopId, {
    fromStop: stop,
    toStop: stop,
    walkMeters: 0,
    walkSeconds: 0,
    isInsideTi: stop.stopCategory === 'ti' || stop.stopCategory === 'brt',
  });

  // 3. Paradas próximas a pé (footpaths <= 450m)
  const baseLatCell = Math.floor(stop.stopLat / CELL_DEG);
  const baseLonCell = Math.floor(stop.stopLon / CELL_DEG);
  const nearby: TopologyTransfer[] = [];

  for (let dLat = -1; dLat <= 1; dLat += 1) {
    for (let dLon = -1; dLon <= 1; dLon += 1) {
      const cell = index.grid.get(`${baseLatCell + dLat}:${baseLonCell + dLon}`);
      if (!cell) continue;
      for (const candidate of cell) {
        if (candidate.stopId === stop.stopId || byTarget.has(candidate.stopId)) continue;
        const m = estimateWalkMetrics(stop.stopLat, stop.stopLon, candidate.stopLat, candidate.stopLon);
        if (m.distanceMeters <= FOOTPATH_TRANSFER_RADIUS_METERS) {
          nearby.push({
            fromStop: stop,
            toStop: candidate,
            walkMeters: m.distanceMeters,
            walkSeconds: m.durationSeconds,
            isInsideTi: isPhysicalTiTransfer(stop, candidate, m.distanceMeters),
          });
        }
      }
    }
  }

  nearby.sort((a, b) => a.walkMeters - b.walkMeters);
  for (const item of nearby.slice(0, 12)) {
    byTarget.set(item.toStop.stopId, item);
  }

  const list = Array.from(byTarget.values());
  index.neighborTransfersCache.set(stop.stopId, list);
  return list;
}

export function discoverTopologyChains(params: {
  network: RoutingPatternNetwork;
  originAccessStops: readonly SpatialAccessStop[];
  destAccessStops: readonly SpatialAccessStop[];
  maxWalkMeters: number | null;
  maxTransfers: number;
  maxChains?: number;
}): TopologyCandidateChain[] {
  const { network, originAccessStops, destAccessStops, maxWalkMeters, maxTransfers } = params;
  const maxChains = params.maxChains ?? 28;
  if (originAccessStops.length === 0 || destAccessStops.length === 0) {
    return [];
  }

  const index = getOrBuildIndex(network);
  const destMap = new Map<string, SpatialAccessStop>();
  for (const d of destAccessStops) {
    destMap.set(d.stop.stopId, d);
  }

  // Padrões que embarcam na origem (melhor parada de embarque por patternIdx)
  const originByPattern = new Map<number, { access: SpatialAccessStop; pos: number }>();
  for (const orig of originAccessStops) {
    for (const occ of index.stopToOccurrences.get(orig.stop.stopId) ?? []) {
      const cur = originByPattern.get(occ.patternIdx);
      if (
        !cur ||
        orig.walkSeconds < cur.access.walkSeconds ||
        (orig.walkSeconds === cur.access.walkSeconds && occ.stopPos < cur.pos)
      ) {
        originByPattern.set(occ.patternIdx, { access: orig, pos: occ.stopPos });
      }
    }
  }

  // Padrões que desembarcam no destino (melhor parada de desembarque por patternIdx)
  const destByPattern = new Map<number, { access: SpatialAccessStop; pos: number }>();
  for (const dest of destAccessStops) {
    for (const occ of index.stopToOccurrences.get(dest.stop.stopId) ?? []) {
      if (occ.stopPos === 0) continue; // precisa haver embarque anterior
      const cur = destByPattern.get(occ.patternIdx);
      if (
        !cur ||
        dest.walkSeconds < cur.access.walkSeconds ||
        (dest.walkSeconds === cur.access.walkSeconds && occ.stopPos > cur.pos)
      ) {
        destByPattern.set(occ.patternIdx, { access: dest, pos: occ.stopPos });
      }
    }
  }

  const bestBySignature = new Map<string, TopologyCandidateChain>();
  const shortestWalkBySignature = new Map<string, TopologyCandidateChain>();
  const registerChain = (chain: TopologyCandidateChain) => {
    if (maxWalkMeters !== null && chain.totalWalkMeters > maxWalkMeters) return;
    const prev = bestBySignature.get(chain.signature);
    if (!prev || chain.estimatedScore < prev.estimatedScore) {
      bestBySignature.set(chain.signature, chain);
    }
    const prevWalk = shortestWalkBySignature.get(chain.signature);
    if (
      !prevWalk ||
      chain.totalWalkMeters < prevWalk.totalWalkMeters ||
      (chain.totalWalkMeters === prevWalk.totalWalkMeters &&
        chain.estimatedDurationSeconds < prevWalk.estimatedDurationSeconds)
    ) {
      shortestWalkBySignature.set(chain.signature, chain);
    }
  };

  // Passo A: Rotas Diretas (0 baldeações)
  for (const [pIdx, origEntry] of originByPattern.entries()) {
    const destEntry = destByPattern.get(pIdx);
    if (!destEntry || destEntry.pos <= origEntry.pos) continue;

    const pattern = network.patterns[pIdx]!;
    const rideSec = Math.max(
      120,
      (pattern.avgOffsetSeconds[destEntry.pos] ?? 0) - (pattern.avgOffsetSeconds[origEntry.pos] ?? 0)
    );
    const totalWalkMeters = origEntry.access.walkMeters + destEntry.access.walkMeters;
    const estDuration = origEntry.access.walkSeconds + destEntry.access.walkSeconds + rideSec;

    registerChain({
      signature: `${pattern.routeId}:${pattern.directionId}`,
      originAccess: origEntry.access,
      destAccess: destEntry.access,
      legs: [
        {
          pattern,
          boardStop: origEntry.access.stop,
          boardPos: origEntry.pos,
          alightStop: destEntry.access.stop,
          alightPos: destEntry.pos,
        },
      ],
      transfers: [],
      totalWalkMeters,
      estimatedDurationSeconds: estDuration,
      estimatedScore: estDuration + Math.round((origEntry.access.walkSeconds + destEntry.access.walkSeconds) * 0.25),
    });
  }

  // Índice reverso: quais padrões alcançam o destino podem embarcar em cada stopId?
  const destBoardablesByStop = new Map<
    string,
    { patternIdx: number; boardPos: number; destAccess: SpatialAccessStop; destPos: number }[]
  >();
  if (maxTransfers >= 1) {
    for (const [pIdx, destEntry] of destByPattern.entries()) {
      const pattern = network.patterns[pIdx]!;
      for (let bPos = 0; bPos < destEntry.pos; bPos += 1) {
        const stopId = pattern.stopIds[bPos]!;
        const list = destBoardablesByStop.get(stopId) ?? [];
        list.push({
          patternIdx: pIdx,
          boardPos: bPos,
          destAccess: destEntry.access,
          destPos: destEntry.pos,
        });
        destBoardablesByStop.set(stopId, list);
      }
    }

    // Passo B: 1 baldeação (2 ônibus) — cruzamento direto entre p1 e destBoardables via TI/450m footpath
    for (const [p1Idx, origEntry] of originByPattern.entries()) {
      const p1 = network.patterns[p1Idx]!;
      const origWalkMeters = origEntry.access.walkMeters;
      const origWalkSec = origEntry.access.walkSeconds;
      const origStopId = origEntry.access.stop.stopId;
      const origOffset = p1.avgOffsetSeconds[origEntry.pos] ?? 0;
      const p1SigPrefix = `${p1.routeId}:${p1.directionId}>`;

      for (let aPos = origEntry.pos + 1; aPos < p1.stopIds.length; aPos += 1) {
        const alightStop = network.stopsById.get(p1.stopIds[aPos]!);
        if (!alightStop) continue;

        const p1RideSec = Math.max(120, (p1.avgOffsetSeconds[aPos] ?? 0) - origOffset);
        const xfers = getTransferNeighbors(index, alightStop);

        for (let xi = 0; xi < xfers.length; xi += 1) {
          const xfer = xfers[xi]!;
          const candidates2 = destBoardablesByStop.get(xfer.toStop.stopId);
          if (!candidates2) continue;

          for (let ci = 0; ci < candidates2.length; ci += 1) {
            const c2 = candidates2[ci]!;
            const p2 = network.patterns[c2.patternIdx]!;
            if (p2.routeId === p1.routeId) continue;
            if (c2.destAccess.stop.stopId === origStopId) continue;

            const totalWalkMeters = origWalkMeters + xfer.walkMeters + c2.destAccess.walkMeters;
            if (maxWalkMeters !== null && totalWalkMeters > maxWalkMeters) continue;

            const p2RideSec = Math.max(
              120,
              (p2.avgOffsetSeconds[c2.destPos] ?? 0) - (p2.avgOffsetSeconds[c2.boardPos] ?? 0)
            );
            const totalWalkSec = origWalkSec + xfer.walkSeconds + c2.destAccess.walkSeconds;
            const estDuration = totalWalkSec + p1RideSec + p2RideSec + 360;
            const isTi = xfer.isInsideTi;
            const farePenalty =
              isTi || p1RideSec + 360 <= 7200 ? 0 : EXTRA_FARE_PENALTY_SECONDS;
            const estScore =
              estDuration +
              TRANSFER_PENALTY_SECONDS +
              farePenalty +
              Math.round(totalWalkSec * 0.25);

            const sig = `${p1SigPrefix}${p2.routeId}:${p2.directionId}`;
            const prevScore = bestBySignature.get(sig);
            const beatsScore = !prevScore || estScore < prevScore.estimatedScore;
            const prevWalk = shortestWalkBySignature.get(sig);
            const beatsWalk =
              !prevWalk ||
              totalWalkMeters < prevWalk.totalWalkMeters ||
              (totalWalkMeters === prevWalk.totalWalkMeters &&
                estDuration < prevWalk.estimatedDurationSeconds);
            if (!beatsScore && !beatsWalk) continue;

            const chain: TopologyCandidateChain = {
              signature: sig,
              originAccess: origEntry.access,
              destAccess: c2.destAccess,
              legs: [
                {
                  pattern: p1,
                  boardStop: origEntry.access.stop,
                  boardPos: origEntry.pos,
                  alightStop,
                  alightPos: aPos,
                },
                {
                  pattern: p2,
                  boardStop: xfer.toStop,
                  boardPos: c2.boardPos,
                  alightStop: c2.destAccess.stop,
                  alightPos: c2.destPos,
                },
              ],
              transfers: [xfer],
              totalWalkMeters,
              estimatedDurationSeconds: estDuration,
              estimatedScore: estScore,
            };
            if (beatsScore) bestBySignature.set(sig, chain);
            if (beatsWalk) shortestWalkBySignature.set(sig, chain);
          }
        }
      }
    }
  }

  // Passo C: 2 baldeações (3 ônibus) apenas se houver menos de 4 opções até aqui
  if (maxTransfers >= 2 && bestBySignature.size < 4) {
    // Coleta hubs de 1º salto (TI/BRT ou paradas bem conectadas) com menor tempo a partir da origem
    const midHubs = new Map<
      string,
      { leg1: TopologyLeg; originAccess: SpatialAccessStop; estTime: number }
    >();
    for (const [p1Idx, origEntry] of originByPattern.entries()) {
      const p1 = network.patterns[p1Idx]!;
      for (let aPos = origEntry.pos + 1; aPos < p1.stopIds.length; aPos += 1) {
        const alightStop = network.stopsById.get(p1.stopIds[aPos]!);
        if (!alightStop) continue;
        const occCount = index.stopToOccurrences.get(alightStop.stopId)?.length ?? 0;
        if (alightStop.stopCategory === 'stop' && occCount < 3) continue;

        const estTime =
          origEntry.access.walkSeconds +
          Math.max(120, (p1.avgOffsetSeconds[aPos] ?? 0) - (p1.avgOffsetSeconds[origEntry.pos] ?? 0));
        const prev = midHubs.get(alightStop.stopId);
        if (!prev || estTime < prev.estTime) {
          midHubs.set(alightStop.stopId, {
            leg1: {
              pattern: p1,
              boardStop: origEntry.access.stop,
              boardPos: origEntry.pos,
              alightStop,
              alightPos: aPos,
            },
            originAccess: origEntry.access,
            estTime,
          });
        }
      }
    }

    const topMidHubs = Array.from(midHubs.values())
      .sort((a, b) => {
        const aBoost = a.leg1.alightStop.stopCategory === 'ti' ? -600 : 0;
        const bBoost = b.leg1.alightStop.stopCategory === 'ti' ? -600 : 0;
        return a.estTime + aBoost - (b.estTime + bBoost);
      })
      .slice(0, 40);

    for (const hub of topMidHubs) {
      for (const xfer1 of getTransferNeighbors(index, hub.leg1.alightStop)) {
        for (const occ2 of index.stopToOccurrences.get(xfer1.toStop.stopId) ?? []) {
          const p2 = network.patterns[occ2.patternIdx]!;
          if (p2.routeId === hub.leg1.pattern.routeId) continue;

          for (let a2Pos = occ2.stopPos + 1; a2Pos < p2.stopIds.length; a2Pos += 1) {
            const alight2 = network.stopsById.get(p2.stopIds[a2Pos]!);
            if (!alight2) continue;

            for (const xfer2 of getTransferNeighbors(index, alight2)) {
              const candidates3 = destBoardablesByStop.get(xfer2.toStop.stopId);
              if (!candidates3) continue;

              for (const c3 of candidates3) {
                const p3 = network.patterns[c3.patternIdx]!;
                if (p3.routeId === p2.routeId) continue;
                if (c3.destAccess.stop.stopId === hub.originAccess.stop.stopId) continue;

                const totalWalkMeters =
                  hub.originAccess.walkMeters +
                  xfer1.walkMeters +
                  xfer2.walkMeters +
                  c3.destAccess.walkMeters;
                if (maxWalkMeters !== null && totalWalkMeters > maxWalkMeters) continue;

                const p2Ride = Math.max(
                  120,
                  (p2.avgOffsetSeconds[a2Pos] ?? 0) - (p2.avgOffsetSeconds[occ2.stopPos] ?? 0)
                );
                const p3Ride = Math.max(
                  120,
                  (p3.avgOffsetSeconds[c3.destPos] ?? 0) - (p3.avgOffsetSeconds[c3.boardPos] ?? 0)
                );
                const totalWalkSec =
                  hub.originAccess.walkSeconds +
                  xfer1.walkSeconds +
                  xfer2.walkSeconds +
                  c3.destAccess.walkSeconds;
                const estDuration = hub.estTime + xfer1.walkSeconds + p2Ride + xfer2.walkSeconds + p3Ride + c3.destAccess.walkSeconds + 720;
                const nonTiTransfers = (xfer1.isInsideTi ? 0 : 1) + (xfer2.isInsideTi ? 0 : 1);
                const farePenalty =
                  nonTiTransfers === 0 || (nonTiTransfers === 1 && estDuration <= 7200)
                    ? 0
                    : EXTRA_FARE_PENALTY_SECONDS;

                const estScore =
                  estDuration +
                  2 * TRANSFER_PENALTY_SECONDS +
                  farePenalty +
                  Math.round(totalWalkSec * 0.25);
                const sig = `${hub.leg1.pattern.routeId}:${hub.leg1.pattern.directionId}>${p2.routeId}:${p2.directionId}>${p3.routeId}:${p3.directionId}`;
                const prevScore = bestBySignature.get(sig);
                const beatsScore = !prevScore || estScore < prevScore.estimatedScore;
                const prevWalk = shortestWalkBySignature.get(sig);
                const beatsWalk =
                  !prevWalk ||
                  totalWalkMeters < prevWalk.totalWalkMeters ||
                  (totalWalkMeters === prevWalk.totalWalkMeters &&
                    estDuration < prevWalk.estimatedDurationSeconds);
                if (!beatsScore && !beatsWalk) continue;

                const chain: TopologyCandidateChain = {
                  signature: sig,
                  originAccess: hub.originAccess,
                  destAccess: c3.destAccess,
                  legs: [
                    hub.leg1,
                    {
                      pattern: p2,
                      boardStop: xfer1.toStop,
                      boardPos: occ2.stopPos,
                      alightStop: alight2,
                      alightPos: a2Pos,
                    },
                    {
                      pattern: p3,
                      boardStop: xfer2.toStop,
                      boardPos: c3.boardPos,
                      alightStop: c3.destAccess.stop,
                      alightPos: c3.destPos,
                    },
                  ],
                  transfers: [xfer1, xfer2],
                  totalWalkMeters,
                  estimatedDurationSeconds: estDuration,
                  estimatedScore: estScore,
                };
                if (beatsScore) bestBySignature.set(sig, chain);
                if (beatsWalk) shortestWalkBySignature.set(sig, chain);
              }
            }
          }
        }
      }
    }
  }

  const poolMap = new Map<string, TopologyCandidateChain>();
  const chainInstanceKey = (ch: TopologyCandidateChain) =>
    `${ch.signature}|${ch.originAccess.stop.stopId}|${ch.destAccess.stop.stopId}`;

  for (const ch of bestBySignature.values()) {
    poolMap.set(chainInstanceKey(ch), ch);
  }
  for (const ch of shortestWalkBySignature.values()) {
    const scoreBest = bestBySignature.get(ch.signature);
    if (!scoreBest || scoreBest.totalWalkMeters - ch.totalWalkMeters >= 150) {
      poolMap.set(chainInstanceKey(ch), ch);
    }
  }

  const allChains = Array.from(poolMap.values());
  if (allChains.length <= maxChains) {
    return allChains.sort((a, b) => a.estimatedScore - b.estimatedScore);
  }

  const selected = new Map<string, TopologyCandidateChain>();
  const addTop = (ordered: TopologyCandidateChain[], limit: number) => {
    let added = 0;
    for (const ch of ordered) {
      if (selected.size >= maxChains || added >= limit) break;
      const key = chainInstanceKey(ch);
      if (!selected.has(key)) {
        selected.set(key, ch);
        added += 1;
      }
    }
  };

  const byScore = [...allChains].sort((a, b) => a.estimatedScore - b.estimatedScore);
  const byWalk = [...allChains].sort((a, b) =>
    a.totalWalkMeters !== b.totalWalkMeters
      ? a.totalWalkMeters - b.totalWalkMeters
      : a.estimatedDurationSeconds - b.estimatedDurationSeconds
  );
  const byTransfers = [...allChains].sort((a, b) =>
    a.legs.length !== b.legs.length
      ? a.legs.length - b.legs.length
      : a.estimatedDurationSeconds - b.estimatedDurationSeconds
  );
  const isSingleFareEstimate = (ch: TopologyCandidateChain) => {
    if (ch.legs.length <= 1) return true;
    const nonTiTransfers = ch.transfers.filter((t) => !t.isInsideTi).length;
    return nonTiTransfers === 0 || (nonTiTransfers === 1 && ch.estimatedDurationSeconds <= 7200);
  };
  const byEconomical = [...allChains].sort((a, b) => {
    const aSingle = isSingleFareEstimate(a) ? 0 : 1;
    const bSingle = isSingleFareEstimate(b) ? 0 : 1;
    if (aSingle !== bSingle) return aSingle - bSingle;
    if (a.legs.length !== b.legs.length) return a.legs.length - b.legs.length;
    return a.estimatedDurationSeconds - b.estimatedDurationSeconds;
  });

  // Preserva diversidade Pareto garantindo fatia dedicada às menores caminhadas
  const scoreQuota = Math.min(10, Math.max(2, Math.floor(maxChains * 0.5)));
  const walkQuota = Math.min(10, Math.max(2, Math.floor(maxChains * 0.5)));
  const transferQuota = Math.min(5, Math.max(1, Math.floor(maxChains * 0.2)));
  const economicalQuota = Math.min(5, Math.max(1, Math.floor(maxChains * 0.2)));

  addTop(byScore, scoreQuota);
  addTop(byWalk, walkQuota);
  addTop(byTransfers, transferQuota);
  addTop(byEconomical, economicalQuota);
  addTop(byScore, maxChains);

  return Array.from(selected.values()).sort((a, b) => a.estimatedScore - b.estimatedScore);
}
