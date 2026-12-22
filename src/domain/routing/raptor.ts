import { cleanStopNameForDirection } from '@/domain/gtfs/directionLabel';
import {
  buildShapeCumulativeDistances,
  projectStopOntoShape,
} from '@/domain/geo/shapeInterpolation';
import { formatSecondsToHHMM, getRecifeServiceContexts, shiftYYYYMMDD } from '@/domain/gtfs/time';
import type { DayOfWeekKey, ShapePoint, Stop, StopTime } from '@/domain/models/transit';

import { classifyFareIntegration, isPhysicalTiTransfer } from './fareIntegration';
import {
  discoverTopologyChains,
  findBalancedSpatialAccessStops,
  findSpatialAccessStops,
  type SpatialAccessStop,
  type TopologyCandidateChain,
} from './patternGraph';
import { computeItineraryScore, rankAndDeduplicateItineraries } from './scoring';
import type {
  BusLeg,
  ItineraryLeg,
  PlannedItinerary,
  RoutePlanRequest,
  RoutingDataSource,
  RoutingDepartureCandidate,
  RoutingTripDetails,
  WalkLeg,
} from './types';
import { boundingBoxAroundPoint, estimateWalkMetrics } from './walking';

export const DEPARTURE_LOOKAHEAD_SECONDS = 3 * 3600; // 3 horas
export const PROGRESSIVE_WALK_RADII_METERS = [1500, 3000, 5000] as const;

const MAX_FALLBACK_ACCESS_STOPS = 32;
const MAX_TRANSFER_WALK_METERS = 450;
const MIN_TI_TRANSFER_WAIT_SECONDS = 120;
const MIN_STREET_TRANSFER_WAIT_SECONDS = 150;
const NEXT_SHIFT_START_SECONDS = 4 * 3600 + 30 * 60; // 04:30 AM
const NEXT_SHIFT_NOTICE =
  'Sem ônibus neste horário · Próximas partidas no próximo turno (a partir de 04:30)';

function sliceShapeGeometry(
  shape: readonly ShapePoint[],
  boardStop: Stop,
  alightStop: Stop,
  stopTimes: readonly StopTime[],
  stopsById: ReadonlyMap<string, Stop>,
  boardSeq: number,
  alightSeq: number
): { lat: number; lon: number }[] {
  if (shape.length >= 2) {
    const cumDist = buildShapeCumulativeDistances(shape);
    const boardProj = projectStopOntoShape(
      { lat: boardStop.stopLat, lon: boardStop.stopLon },
      shape,
      cumDist,
      0
    );
    const alightProj = projectStopOntoShape(
      { lat: alightStop.stopLat, lon: alightStop.stopLon },
      shape,
      cumDist,
      boardProj.index
    );

    if (alightProj.index > boardProj.index) {
      return shape
        .slice(boardProj.index, alightProj.index + 1)
        .map((pt) => ({ lat: pt.lat, lon: pt.lon }));
    }
  }

  const fallbackCoords: { lat: number; lon: number }[] = [];
  for (const st of stopTimes) {
    if (st.stopSequence >= boardSeq && st.stopSequence <= alightSeq) {
      const s = stopsById.get(st.stopId);
      if (s) {
        fallbackCoords.push({ lat: s.stopLat, lon: s.stopLon });
      }
    }
  }

  if (fallbackCoords.length >= 2) {
    return fallbackCoords;
  }

  return [
    { lat: boardStop.stopLat, lon: boardStop.stopLon },
    { lat: alightStop.stopLat, lon: alightStop.stopLon },
  ];
}

interface RawEvaluatedLeg {
  dep: RoutingDepartureCandidate;
  boardStop: Stop;
  alightStop: Stop;
  boardSeconds: number;
  alightSeconds: number;
  boardSeq: number;
  alightSeq: number;
  stopCount: number;
  stopTimes: StopTime[];
  stopsById: ReadonlyMap<string, Stop>;
}

interface ChainEvalCaches {
  serviceKey: string;
  depCache: Map<string, Promise<RoutingDepartureCandidate | null>>;
  tripPairCache: Map<
    string,
    Promise<{
      alightSeconds: number;
      alightStopSequence: number;
      stopTimes: StopTime[];
      stopsById: Map<string, Stop>;
    } | null>
  >;
}

async function evaluateChainTimetable(
  chain: TopologyCandidateChain,
  serviceIds: readonly string[],
  startTimeSeconds: number,
  dataSource: RoutingDataSource,
  caches?: ChainEvalCaches
): Promise<{
  chain: TopologyCandidateChain;
  evaluatedLegs: RawEvaluatedLeg[];
  departureSeconds: number;
  arrivalSeconds: number;
} | null> {
  if (!dataSource.getNextDepartureForRouteStop || !dataSource.getTripStopTimesForPair) {
    return null;
  }

  const getNextDep = dataSource.getNextDepartureForRouteStop.bind(dataSource);
  const getTripPair = dataSource.getTripStopTimesForPair.bind(dataSource);

  const evaluatedLegs: RawEvaluatedLeg[] = [];
  let cursorTime = startTimeSeconds + chain.originAccess.walkSeconds;

  for (let i = 0; i < chain.legs.length; i += 1) {
    const tLeg = chain.legs[i]!;
    if (i > 0) {
      const xfer = chain.transfers[i - 1]!;
      const minWait = xfer.isInsideTi
        ? MIN_TI_TRANSFER_WAIT_SECONDS
        : Math.max(MIN_STREET_TRANSFER_WAIT_SECONDS, xfer.walkSeconds + 60);
      cursorTime += minWait;
    }

    let dep: RoutingDepartureCandidate | null;
    if (caches) {
      const depKey = `${tLeg.pattern.routeId}|${tLeg.pattern.directionId}|${tLeg.boardStop.stopId}|${Math.floor(cursorTime / 60)}|${caches.serviceKey}`;
      let pendingDep = caches.depCache.get(depKey);
      if (!pendingDep) {
        pendingDep = getNextDep({
          routeId: tLeg.pattern.routeId,
          directionId: tLeg.pattern.directionId,
          stopId: tLeg.boardStop.stopId,
          serviceIds,
          minDepartureSeconds: cursorTime,
          maxDepartureSeconds: cursorTime + DEPARTURE_LOOKAHEAD_SECONDS,
        });
        caches.depCache.set(depKey, pendingDep);
      }
      dep = await pendingDep;
    } else {
      dep = await getNextDep({
        routeId: tLeg.pattern.routeId,
        directionId: tLeg.pattern.directionId,
        stopId: tLeg.boardStop.stopId,
        serviceIds,
        minDepartureSeconds: cursorTime,
        maxDepartureSeconds: cursorTime + DEPARTURE_LOOKAHEAD_SECONDS,
      });
    }
    if (!dep) {
      return null;
    }

    let tripPair: {
      alightSeconds: number;
      alightStopSequence: number;
      stopTimes: StopTime[];
      stopsById: Map<string, Stop>;
    } | null;
    if (caches) {
      const pairKey = `${dep.tripId}|${dep.boardStopSequence}|${tLeg.alightStop.stopId}`;
      let pendingPair = caches.tripPairCache.get(pairKey);
      if (!pendingPair) {
        pendingPair = getTripPair({
          tripId: dep.tripId,
          boardStopSequence: dep.boardStopSequence,
          alightStopId: tLeg.alightStop.stopId,
        });
        caches.tripPairCache.set(pairKey, pendingPair);
      }
      tripPair = await pendingPair;
    } else {
      tripPair = await getTripPair({
        tripId: dep.tripId,
        boardStopSequence: dep.boardStopSequence,
        alightStopId: tLeg.alightStop.stopId,
      });
    }
    if (!tripPair) {
      return null;
    }

    const stopCount = tripPair.stopTimes.filter(
      (st) => st.stopSequence > dep.boardStopSequence && st.stopSequence <= tripPair.alightStopSequence
    ).length;

    evaluatedLegs.push({
      dep,
      boardStop: tLeg.boardStop,
      alightStop: tLeg.alightStop,
      boardSeconds: dep.departureSeconds,
      alightSeconds: tripPair.alightSeconds,
      boardSeq: dep.boardStopSequence,
      alightSeq: tripPair.alightStopSequence,
      stopCount: Math.max(1, stopCount),
      stopTimes: tripPair.stopTimes,
      stopsById: tripPair.stopsById,
    });

    cursorTime = tripPair.alightSeconds;
  }

  if (evaluatedLegs.length === 0) {
    return null;
  }

  const firstLeg = evaluatedLegs[0]!;
  const lastLeg = evaluatedLegs[evaluatedLegs.length - 1]!;
  const departureSeconds = Math.max(
    startTimeSeconds,
    firstLeg.boardSeconds - chain.originAccess.walkSeconds
  );
  const arrivalSeconds = lastLeg.alightSeconds + chain.destAccess.walkSeconds;

  return {
    chain,
    evaluatedLegs,
    departureSeconds,
    arrivalSeconds,
  };
}

async function materializePatternItineraries(
  request: RoutePlanRequest,
  evaluated: NonNullable<Awaited<ReturnType<typeof evaluateChainTimetable>>>[],
  options: { isNextShiftFallback: boolean }
): Promise<PlannedItinerary[]> {
  const built: PlannedItinerary[] = [];

  for (let idx = 0; idx < evaluated.length; idx += 1) {
    const item = evaluated[idx]!;
    const { chain, evaluatedLegs, departureSeconds, arrivalSeconds } = item;
    const legs: ItineraryLeg[] = [];
    const busLegs: BusLeg[] = [];
    const transferWalkMeters: number[] = [];

    let totalWalkSeconds = chain.originAccess.walkSeconds + chain.destAccess.walkSeconds;

    if (chain.originAccess.walkMeters > 0) {
      const originWalk: WalkLeg = {
        kind: 'walk',
        fromLabel: request.origin.label,
        toLabel: cleanStopNameForDirection(chain.originAccess.stop.stopName),
        fromLat: request.origin.lat,
        fromLon: request.origin.lon,
        toLat: chain.originAccess.stop.stopLat,
        toLon: chain.originAccess.stop.stopLon,
        distanceMeters: chain.originAccess.walkMeters,
        durationSeconds: chain.originAccess.walkSeconds,
        isTransfer: false,
      };
      legs.push(originWalk);
    }

    for (let i = 0; i < evaluatedLegs.length; i += 1) {
      const raw = evaluatedLegs[i]!;
      if (i > 0) {
        const xfer = chain.transfers[i - 1]!;
        transferWalkMeters.push(xfer.walkMeters);
        totalWalkSeconds += xfer.walkSeconds;
        legs.push({
          kind: 'walk',
          fromLabel: cleanStopNameForDirection(xfer.fromStop.stopName),
          toLabel: cleanStopNameForDirection(xfer.toStop.stopName),
          fromLat: xfer.fromStop.stopLat,
          fromLon: xfer.fromStop.stopLon,
          toLat: xfer.toStop.stopLat,
          toLon: xfer.toStop.stopLon,
          distanceMeters: xfer.walkMeters,
          durationSeconds: xfer.isInsideTi ? MIN_TI_TRANSFER_WAIT_SECONDS : xfer.walkSeconds,
          isTransfer: true,
          isInsideTi: xfer.isInsideTi,
        });
      }

      const busLeg: BusLeg = {
        kind: 'bus',
        routeId: raw.dep.routeId,
        routeShortName: raw.dep.routeShortName,
        routeLongName: raw.dep.routeLongName,
        tripId: raw.dep.tripId,
        directionId: raw.dep.directionId,
        directionTag: raw.dep.directionId === 1 ? 'Volta' : 'Ida',
        tripHeadsign: raw.dep.tripHeadsign || cleanStopNameForDirection(raw.alightStop.stopName),
        shapeId: raw.dep.shapeId,
        boardStop: raw.boardStop,
        alightStop: raw.alightStop,
        boardSeconds: raw.boardSeconds,
        alightSeconds: raw.alightSeconds,
        boardTime: formatSecondsToHHMM(raw.boardSeconds),
        alightTime: formatSecondsToHHMM(raw.alightSeconds),
        durationSeconds: Math.max(60, raw.alightSeconds - raw.boardSeconds),
        stopCount: raw.stopCount,
        geometry: [],
      };
      legs.push(busLeg);
      busLegs.push(busLeg);
    }

    if (chain.destAccess.walkMeters > 0) {
      legs.push({
        kind: 'walk',
        fromLabel: cleanStopNameForDirection(chain.destAccess.stop.stopName),
        toLabel: request.destination.label,
        fromLat: chain.destAccess.stop.stopLat,
        fromLon: chain.destAccess.stop.stopLon,
        toLat: request.destination.lat,
        toLon: request.destination.lon,
        distanceMeters: chain.destAccess.walkMeters,
        durationSeconds: chain.destAccess.walkSeconds,
        isTransfer: false,
      });
    }

    const totalDurationSeconds = Math.max(60, arrivalSeconds - departureSeconds);
    const transfersCount = Math.max(0, busLegs.length - 1);
    const fareInfo = classifyFareIntegration(busLegs, transferWalkMeters);
    const scoreSeconds = computeItineraryScore({
      totalDurationSeconds,
      totalWalkSeconds,
      transfersCount,
      fareInfo,
    });

    built.push({
      id: `${busLegs.map((b) => `${b.routeShortName}-${b.directionId}`).join('_')}_${idx}`,
      legs,
      totalDurationSeconds,
      totalWalkMeters: chain.totalWalkMeters,
      totalWalkSeconds,
      busCount: busLegs.length,
      transfersCount,
      departureSeconds,
      arrivalSeconds,
      departureTime: formatSecondsToHHMM(departureSeconds),
      arrivalTime: formatSecondsToHHMM(arrivalSeconds),
      fareInfo,
      scoreSeconds,
      highlights: [],
      isNextShiftFallback: options.isNextShiftFallback,
      scheduleNotice: options.isNextShiftFallback ? NEXT_SHIFT_NOTICE : null,
    });
  }

  return built;
}

async function populateWinningShapes(
  winners: readonly PlannedItinerary[],
  evaluated: NonNullable<Awaited<ReturnType<typeof evaluateChainTimetable>>>[],
  dataSource: RoutingDataSource,
  shapeCache: Map<string, ShapePoint[]>
): Promise<PlannedItinerary[]> {
  const evalByIndex = new Map<number, RawEvaluatedLeg[]>();
  evaluated.forEach((ev, idx) => evalByIndex.set(idx, ev.evaluatedLegs));

  const neededShapes = new Set<string>();
  for (const w of winners) {
    for (const leg of w.legs) {
      if (leg.kind === 'bus' && leg.shapeId && !shapeCache.has(leg.shapeId)) {
        neededShapes.add(leg.shapeId);
      }
    }
  }
  await Promise.all(
    Array.from(neededShapes).map(async (shapeId) => {
      shapeCache.set(shapeId, await dataSource.getShapePoints(shapeId));
    })
  );

  return winners.map((w) => {
    const rawIdxStr = w.id.split('_').pop() ?? '0';
    const rawLegs = evalByIndex.get(Number(rawIdxStr)) ?? [];
    let busPos = 0;

    return {
      ...w,
      legs: w.legs.map((leg) => {
        if (leg.kind !== 'bus') return leg;
        const raw = rawLegs[busPos++];
        const shapePts = leg.shapeId ? (shapeCache.get(leg.shapeId) ?? []) : [];
        const geometry = sliceShapeGeometry(
          shapePts,
          leg.boardStop,
          leg.alightStop,
          raw?.stopTimes ?? [],
          raw?.stopsById ?? new Map<string, Stop>(),
          raw?.boardSeq ?? 0,
          raw?.alightSeq ?? 0
        );
        return { ...leg, geometry };
      }),
    };
  });
}

async function planWithPatternNetwork(
  request: RoutePlanRequest,
  dataSource: RoutingDataSource,
  serviceIds: readonly string[],
  nowSeconds: number,
  nextShiftServiceIds: readonly string[]
): Promise<PlannedItinerary[]> {
  const network = await dataSource.getRoutePatternNetwork!();
  const maxWalkMeters =
    request.maxWalkKm !== null ? Math.max(100, Math.round(request.maxWalkKm * 1000)) : null;
  const maxTransfers = Math.max(0, Math.min(2, request.maxTransfers ?? 2));
  const maxResults = request.maxResults ?? 10;

  const shapeCache = new Map<string, ShapePoint[]>();

  const buildUnboundedChainPool = (): TopologyCandidateChain[] => {
    const shortChains: TopologyCandidateChain[] = [];

    // Faixa 1: caminhada curta (<= 1.0 km)
    const originShort = findSpatialAccessStops(network, request.origin.lat, request.origin.lon, 1000, 32);
    const destShort = findSpatialAccessStops(network, request.destination.lat, request.destination.lon, 1000, 32);
    if (originShort.length > 0 && destShort.length > 0) {
      shortChains.push(
        ...discoverTopologyChains({
          network,
          originAccessStops: originShort,
          destAccessStops: destShort,
          maxWalkMeters: 1000,
          maxTransfers,
          maxChains: 8,
        })
      );
    }

    // Faixa 2: sem limite rígido equilibrado (paradas até 1 km + hubs TI/BRT/corredores até 3.5 km)
    const wideChains: TopologyCandidateChain[] = [];
    const originWide = findBalancedSpatialAccessStops(network, request.origin.lat, request.origin.lon, {
      maxWalkMeters: null,
      nearRadiusMeters: 1000,
      wideRadiusMeters: 3500,
      maxNearStops: 24,
      maxWideHubs: 10,
    });
    const destWide = findBalancedSpatialAccessStops(
      network,
      request.destination.lat,
      request.destination.lon,
      {
        maxWalkMeters: null,
        nearRadiusMeters: 1000,
        wideRadiusMeters: 3500,
        maxNearStops: 24,
        maxWideHubs: 10,
      }
    );
    if (originWide.length > 0 && destWide.length > 0) {
      wideChains.push(
        ...discoverTopologyChains({
          network,
          originAccessStops: originWide,
          destAccessStops: destWide,
          maxWalkMeters: null,
          maxTransfers,
          maxChains: 20,
        })
      );
    }

    // Fallback para 5 km somente se ambas as faixas vierem vazias
    if (shortChains.length === 0 && wideChains.length === 0) {
      const origin5k = findSpatialAccessStops(network, request.origin.lat, request.origin.lon, 5000, 48);
      const dest5k = findSpatialAccessStops(network, request.destination.lat, request.destination.lon, 5000, 48);
      if (origin5k.length > 0 && dest5k.length > 0) {
        wideChains.push(
          ...discoverTopologyChains({
            network,
            originAccessStops: origin5k,
            destAccessStops: dest5k,
            maxWalkMeters: null,
            maxTransfers,
            maxChains: 24,
          })
        );
      }
    }

    // União preservando rotas de caminhada curta + variantes expressas (quando ganham >= 180s)
    const dedupedBySig = new Map<string, TopologyCandidateChain>();
    const extras: TopologyCandidateChain[] = [];
    for (const ch of shortChains) {
      if (!dedupedBySig.has(ch.signature)) {
        dedupedBySig.set(ch.signature, ch);
      }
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
  };

  const evaluateAndRankChains = async (
    chains: TopologyCandidateChain[]
  ): Promise<PlannedItinerary[]> => {
    if (chains.length === 0) {
      return [];
    }

    const nowCaches: ChainEvalCaches = {
      serviceKey: Array.from(serviceIds).sort().join('|'),
      depCache: new Map(),
      tripPairCache: new Map(),
    };
    const evaluatedNow = (
      await Promise.all(
        chains.map((chain) =>
          evaluateChainTimetable(chain, serviceIds, nowSeconds, dataSource, nowCaches)
        )
      )
    ).filter((item): item is NonNullable<typeof item> => item !== null);

    if (evaluatedNow.length > 0) {
      const built = await materializePatternItineraries(request, evaluatedNow, {
        isNextShiftFallback: false,
      });
      const ranked = rankAndDeduplicateItineraries(built, {
        onlySingleFare: request.onlySingleFare,
        maxResults,
      });
      if (ranked.length > 0) {
        return populateWinningShapes(ranked, evaluatedNow, dataSource, shapeCache);
      }
    }

    // Fallback para próximo turno caso esteja fora do horário de operação (ex.: madrugada)
    if (nextShiftServiceIds.length > 0) {
      const nextShiftCaches: ChainEvalCaches = {
        serviceKey: Array.from(nextShiftServiceIds).sort().join('|'),
        depCache: new Map(),
        tripPairCache: new Map(),
      };
      const evaluatedNextShift = (
        await Promise.all(
          chains
            .slice(0, 20)
            .map((chain) =>
              evaluateChainTimetable(
                chain,
                nextShiftServiceIds,
                NEXT_SHIFT_START_SECONDS,
                dataSource,
                nextShiftCaches
              )
            )
        )
      ).filter((item): item is NonNullable<typeof item> => item !== null);

      if (evaluatedNextShift.length > 0) {
        const builtNext = await materializePatternItineraries(
          request,
          evaluatedNextShift,
          { isNextShiftFallback: true }
        );
        const rankedNext = rankAndDeduplicateItineraries(builtNext, {
          onlySingleFare: request.onlySingleFare,
          maxResults,
        });
        if (rankedNext.length > 0) {
          return populateWinningShapes(rankedNext, evaluatedNextShift, dataSource, shapeCache);
        }
      }
    }

    return [];
  };

  if (maxWalkMeters === null) {
    const unifiedChains = buildUnboundedChainPool();
    return evaluateAndRankChains(unifiedChains);
  }

  const originAccessStops = findSpatialAccessStops(
    network,
    request.origin.lat,
    request.origin.lon,
    maxWalkMeters,
    36
  );
  const destAccessStops = findSpatialAccessStops(
    network,
    request.destination.lat,
    request.destination.lon,
    maxWalkMeters,
    36
  );

  if (originAccessStops.length === 0 || destAccessStops.length === 0) {
    return [];
  }

  const boundedChains = discoverTopologyChains({
    network,
    originAccessStops,
    destAccessStops,
    maxWalkMeters,
    maxTransfers,
    maxChains: 28,
  });

  return evaluateAndRankChains(boundedChains);
}

// ---------- Fallback RAPTOR para fontes leves sem grafo de padrões (mocks unitários) ----------

interface FallbackLabel {
  round: number;
  stop: Stop;
  arrivalSeconds: number;
  totalWalkMeters: number;
  totalWalkSeconds: number;
  prevLabel: FallbackLabel | null;
  boardStop: Stop | null;
  boardSeconds: number;
  departureCandidate: RoutingDepartureCandidate | null;
  boardStopSequence: number;
  alightStopSequence: number;
  transferWalkMeters: number;
  transferWalkSeconds: number;
  isTransferInsideTi: boolean;
  initialAccess: SpatialAccessStop;
}

function pickFallbackAccessStops(
  lat: number,
  lon: number,
  candidates: readonly Stop[],
  radiusMeters: number
): Map<string, SpatialAccessStop> {
  const ranked: SpatialAccessStop[] = [];
  for (const stop of candidates) {
    const m = estimateWalkMetrics(lat, lon, stop.stopLat, stop.stopLon);
    if (m.distanceMeters <= radiusMeters) {
      ranked.push({ stop, walkMeters: m.distanceMeters, walkSeconds: m.durationSeconds });
    }
  }
  ranked.sort((a, b) => a.walkMeters - b.walkMeters);
  const selected = new Map<string, SpatialAccessStop>();
  for (const item of ranked.slice(0, MAX_FALLBACK_ACCESS_STOPS)) {
    selected.set(item.stop.stopId, item);
  }
  return selected;
}

function attachSiblingPlatforms(
  accessMap: Map<string, SpatialAccessStop>,
  siblings: readonly Stop[]
): void {
  const byParent = new Map<string, SpatialAccessStop>();
  for (const acc of accessMap.values()) {
    const key = acc.stop.parentStation ?? acc.stop.stopId;
    const existing = byParent.get(key);
    if (!existing || acc.walkMeters < existing.walkMeters) {
      byParent.set(key, acc);
    }
  }
  for (const sib of siblings) {
    if (accessMap.has(sib.stopId)) continue;
    const key = sib.parentStation ?? sib.stopId;
    const parentAcc = byParent.get(key);
    if (parentAcc) {
      accessMap.set(sib.stopId, {
        stop: sib,
        walkMeters: parentAcc.walkMeters,
        walkSeconds: parentAcc.walkSeconds,
      });
    }
  }
}

async function planWithLegacyRaptor(
  request: RoutePlanRequest,
  dataSource: RoutingDataSource,
  serviceIds: readonly string[],
  startSeconds: number,
  isNextShiftFallback: boolean
): Promise<PlannedItinerary[]> {
  const maxWalkMeters =
    request.maxWalkKm !== null ? Math.max(100, Math.round(request.maxWalkKm * 1000)) : null;
  const maxRounds = Math.max(1, Math.min(3, (request.maxTransfers ?? 2) + 1));
  const maxResults = request.maxResults ?? 10;

  const radiiToTry =
    maxWalkMeters !== null ? [maxWalkMeters] : [1000, 3500, 5000];
  const allUnboundedCandidates: PlannedItinerary[] = [];

  for (const radius of radiiToTry) {
    if (maxWalkMeters === null && radius > 3500 && allUnboundedCandidates.length > 0) {
      break;
    }
    const originBox = boundingBoxAroundPoint(request.origin.lat, request.origin.lon, radius);
    const destBox = boundingBoxAroundPoint(
      request.destination.lat,
      request.destination.lon,
      radius
    );
    const [rawOriginStops, rawDestStops] = await Promise.all([
      dataSource.getStopsInBoundingBox(originBox),
      dataSource.getStopsInBoundingBox(destBox),
    ]);
    const originAccessMap = pickFallbackAccessStops(
      request.origin.lat,
      request.origin.lon,
      rawOriginStops,
      radius
    );
    const destAccessMap = pickFallbackAccessStops(
      request.destination.lat,
      request.destination.lon,
      rawDestStops,
      radius
    );

    if (originAccessMap.size === 0 || destAccessMap.size === 0) continue;

    const [originSiblings, destSiblings] = await Promise.all([
      dataSource.getSiblingStationStops(Array.from(originAccessMap.keys())),
      dataSource.getSiblingStationStops(Array.from(destAccessMap.keys())),
    ]);
    attachSiblingPlatforms(originAccessMap, originSiblings);
    attachSiblingPlatforms(destAccessMap, destSiblings);

    const tripDetailsCache = new Map<string, RoutingTripDetails>();
    const shapeCache = new Map<string, ShapePoint[]>();

    let frontierEntries = new Map<
      string,
      {
        stop: Stop;
        earliestTimeSeconds: number;
        walkMeters: number;
        walkSeconds: number;
        prevLabel: FallbackLabel | null;
        transferWalkMeters: number;
        transferWalkSeconds: number;
        isTransferInsideTi: boolean;
        initialAccess: SpatialAccessStop;
      }
    >();

    for (const acc of originAccessMap.values()) {
      frontierEntries.set(acc.stop.stopId, {
        stop: acc.stop,
        earliestTimeSeconds: startSeconds + acc.walkSeconds,
        walkMeters: acc.walkMeters,
        walkSeconds: acc.walkSeconds,
        prevLabel: null,
        transferWalkMeters: 0,
        transferWalkSeconds: 0,
        isTransferInsideTi: false,
        initialAccess: acc,
      });
    }

    const destinationLeafs: FallbackLabel[] = [];
    const bestArrivalAtStop = new Map<string, number>();

    for (let round = 1; round <= maxRounds; round += 1) {
      if (frontierEntries.size === 0) break;

      const minDep = Math.min(...Array.from(frontierEntries.values()).map((f) => f.earliestTimeSeconds));
      const departures = await dataSource.getUpcomingDeparturesFromStops({
        stopIds: Array.from(frontierEntries.keys()),
        serviceIds,
        minDepartureSeconds: minDep,
        maxDepartureSeconds: minDep + DEPARTURE_LOOKAHEAD_SECONDS,
      });
      if (departures.length === 0) break;

      const bestTripPerRouteDir = new Map<
        string,
        { dep: RoutingDepartureCandidate; frontier: NonNullable<ReturnType<typeof frontierEntries.get>> }
      >();

      for (const dep of departures) {
        const f = frontierEntries.get(dep.boardStopId);
        if (!f || dep.departureSeconds < f.earliestTimeSeconds) continue;
        if (f.prevLabel?.departureCandidate?.routeId === dep.routeId) continue;
        const key = `${dep.routeId}:${dep.directionId}`;
        const existing = bestTripPerRouteDir.get(key);
        if (!existing || dep.departureSeconds < existing.dep.departureSeconds) {
          bestTripPerRouteDir.set(key, { dep, frontier: f });
        }
      }
      if (bestTripPerRouteDir.size === 0) break;

      const missingTripIds = Array.from(bestTripPerRouteDir.values())
        .map((x) => x.dep.tripId)
        .filter((id) => !tripDetailsCache.has(id));
      if (missingTripIds.length > 0) {
        const loaded = await dataSource.getTripStopTimesWithStops(missingTripIds);
        for (const [k, v] of loaded.entries()) tripDetailsCache.set(k, v);
      }

      const reachedInRound = new Map<string, FallbackLabel>();
      for (const { dep, frontier } of bestTripPerRouteDir.values()) {
        const details = tripDetailsCache.get(dep.tripId);
        if (!details) continue;
        for (const st of details.stopTimes) {
          if (st.stopSequence <= dep.boardStopSequence || st.arrivalSeconds < dep.departureSeconds) {
            continue;
          }
          const alightStop = details.stopsById.get(st.stopId);
          if (!alightStop) continue;

          const label: FallbackLabel = {
            round,
            stop: alightStop,
            arrivalSeconds: st.arrivalSeconds,
            totalWalkMeters: frontier.walkMeters,
            totalWalkSeconds: frontier.walkSeconds,
            prevLabel: frontier.prevLabel,
            boardStop: frontier.stop,
            boardSeconds: dep.departureSeconds,
            departureCandidate: dep,
            boardStopSequence: dep.boardStopSequence,
            alightStopSequence: st.stopSequence,
            transferWalkMeters: frontier.transferWalkMeters,
            transferWalkSeconds: frontier.transferWalkSeconds,
            isTransferInsideTi: frontier.isTransferInsideTi,
            initialAccess: frontier.initialAccess,
          };

          const destAcc = destAccessMap.get(alightStop.stopId);
          if (
            destAcc &&
            (maxWalkMeters === null || label.totalWalkMeters + destAcc.walkMeters <= maxWalkMeters)
          ) {
            destinationLeafs.push(label);
          }

          const prevBest = bestArrivalAtStop.get(alightStop.stopId);
          const curRound = reachedInRound.get(alightStop.stopId);
          if (
            (prevBest === undefined || st.arrivalSeconds < prevBest) &&
            (!curRound || st.arrivalSeconds < curRound.arrivalSeconds)
          ) {
            reachedInRound.set(alightStop.stopId, label);
            bestArrivalAtStop.set(alightStop.stopId, st.arrivalSeconds);
          }
        }
      }

      if (round >= maxRounds || reachedInRound.size === 0) break;

      const hubCandidates = Array.from(reachedInRound.values())
        .sort((a, b) => a.arrivalSeconds - b.arrivalSeconds)
        .slice(0, 48);

      const nextFrontier = new Map<string, NonNullable<ReturnType<typeof frontierEntries.get>>>();
      const sibStops = await dataSource.getSiblingStationStops(hubCandidates.map((h) => h.stop.stopId));
      const sibMap = new Map<string, Stop[]>();
      for (const s of sibStops) {
        const key = s.parentStation ?? s.stopId;
        const arr = sibMap.get(key) ?? [];
        arr.push(s);
        sibMap.set(key, arr);
      }

      for (const hub of hubCandidates) {
        const remainingBudget =
          maxWalkMeters !== null ? maxWalkMeters - hub.totalWalkMeters : MAX_TRANSFER_WALK_METERS;
        if (remainingBudget < 0) continue;

        const baseReady = hub.arrivalSeconds + MIN_TI_TRANSFER_WAIT_SECONDS;
        nextFrontier.set(hub.stop.stopId, {
          stop: hub.stop,
          earliestTimeSeconds: baseReady,
          walkMeters: hub.totalWalkMeters,
          walkSeconds: hub.totalWalkSeconds,
          prevLabel: hub,
          transferWalkMeters: 0,
          transferWalkSeconds: 0,
          isTransferInsideTi: hub.stop.stopCategory === 'ti' || hub.stop.stopCategory === 'brt',
          initialAccess: hub.initialAccess,
        });

        const parentKey = hub.stop.parentStation ?? hub.stop.stopId;
        for (const sib of sibMap.get(parentKey) ?? []) {
          if (sib.stopId === hub.stop.stopId) continue;
          nextFrontier.set(sib.stopId, {
            stop: sib,
            earliestTimeSeconds: baseReady,
            walkMeters: hub.totalWalkMeters,
            walkSeconds: hub.totalWalkSeconds,
            prevLabel: hub,
            transferWalkMeters: 0,
            transferWalkSeconds: 0,
            isTransferInsideTi: true,
            initialAccess: hub.initialAccess,
          });
        }

        const walkRadius = Math.min(MAX_TRANSFER_WALK_METERS, remainingBudget);
        if (walkRadius >= 40) {
          const nearby = await dataSource.getStopsInBoundingBox(
            boundingBoxAroundPoint(hub.stop.stopLat, hub.stop.stopLon, walkRadius)
          );
          for (const n of nearby) {
            if (n.stopId === hub.stop.stopId) continue;
            const metrics = estimateWalkMetrics(
              hub.stop.stopLat,
              hub.stop.stopLon,
              n.stopLat,
              n.stopLon
            );
            if (metrics.distanceMeters > walkRadius) continue;
            if (maxWalkMeters !== null && hub.totalWalkMeters + metrics.distanceMeters > maxWalkMeters) {
              continue;
            }
            const insideTi = isPhysicalTiTransfer(hub.stop, n, metrics.distanceMeters);
            const readyTime =
              hub.arrivalSeconds +
              Math.max(
                insideTi ? MIN_TI_TRANSFER_WAIT_SECONDS : MIN_STREET_TRANSFER_WAIT_SECONDS,
                metrics.durationSeconds + 45
              );
            const prevN = nextFrontier.get(n.stopId);
            if (!prevN || readyTime < prevN.earliestTimeSeconds) {
              nextFrontier.set(n.stopId, {
                stop: n,
                earliestTimeSeconds: readyTime,
                walkMeters: hub.totalWalkMeters + metrics.distanceMeters,
                walkSeconds: hub.totalWalkSeconds + metrics.durationSeconds,
                prevLabel: hub,
                transferWalkMeters: metrics.distanceMeters,
                transferWalkSeconds: metrics.durationSeconds,
                isTransferInsideTi: insideTi,
                initialAccess: hub.initialAccess,
              });
            }
          }
        }
      }
      frontierEntries = nextFrontier;
    }

    if (destinationLeafs.length === 0) continue;

    const candidates: PlannedItinerary[] = [];
    for (let idx = 0; idx < destinationLeafs.length; idx += 1) {
      const leaf = destinationLeafs[idx]!;
      const finalDest = destAccessMap.get(leaf.stop.stopId);
      if (!finalDest) continue;

      const totalWalkMeters = leaf.totalWalkMeters + finalDest.walkMeters;
      if (maxWalkMeters !== null && totalWalkMeters > maxWalkMeters) continue;

      const chain: FallbackLabel[] = [];
      let cur: FallbackLabel | null = leaf;
      while (cur) {
        chain.push(cur);
        cur = cur.prevLabel;
      }
      chain.reverse();

      const legs: ItineraryLeg[] = [];
      const busLegs: BusLeg[] = [];
      const transferWalkMeters: number[] = [];
      const firstNode = chain[0]!;
      const firstAcc = firstNode.initialAccess;
      const departureSeconds = Math.max(startSeconds, firstNode.boardSeconds - firstAcc.walkSeconds);

      if (firstAcc.walkMeters > 0) {
        legs.push({
          kind: 'walk',
          fromLabel: request.origin.label,
          toLabel: cleanStopNameForDirection(firstAcc.stop.stopName),
          fromLat: request.origin.lat,
          fromLon: request.origin.lon,
          toLat: firstAcc.stop.stopLat,
          toLon: firstAcc.stop.stopLon,
          distanceMeters: firstAcc.walkMeters,
          durationSeconds: firstAcc.walkSeconds,
          isTransfer: false,
        });
      }

      for (let c = 0; c < chain.length; c += 1) {
        const step = chain[c]!;
        const dep = step.departureCandidate;
        if (!dep || !step.boardStop) continue;
        if (c > 0) {
          const prev = chain[c - 1]!;
          transferWalkMeters.push(step.transferWalkMeters);
          legs.push({
            kind: 'walk',
            fromLabel: cleanStopNameForDirection(prev.stop.stopName),
            toLabel: cleanStopNameForDirection(step.boardStop.stopName),
            fromLat: prev.stop.stopLat,
            fromLon: prev.stop.stopLon,
            toLat: step.boardStop.stopLat,
            toLon: step.boardStop.stopLon,
            distanceMeters: step.transferWalkMeters,
            durationSeconds: step.isTransferInsideTi
              ? MIN_TI_TRANSFER_WAIT_SECONDS
              : step.transferWalkSeconds,
            isTransfer: true,
            isInsideTi: step.isTransferInsideTi,
          });
        }

        const details = tripDetailsCache.get(dep.tripId);
        if (dep.shapeId && !shapeCache.has(dep.shapeId)) {
          shapeCache.set(dep.shapeId, await dataSource.getShapePoints(dep.shapeId));
        }
        const shapePts = dep.shapeId ? (shapeCache.get(dep.shapeId) ?? []) : [];
        const geometry = sliceShapeGeometry(
          shapePts,
          step.boardStop,
          step.stop,
          details?.stopTimes ?? [],
          details?.stopsById ?? new Map(),
          step.boardStopSequence,
          step.alightStopSequence
        );

        const busLeg: BusLeg = {
          kind: 'bus',
          routeId: dep.routeId,
          routeShortName: dep.routeShortName,
          routeLongName: dep.routeLongName,
          tripId: dep.tripId,
          directionId: dep.directionId,
          directionTag: dep.directionId === 1 ? 'Volta' : 'Ida',
          tripHeadsign: dep.tripHeadsign || cleanStopNameForDirection(step.stop.stopName),
          shapeId: dep.shapeId,
          boardStop: step.boardStop,
          alightStop: step.stop,
          boardSeconds: step.boardSeconds,
          alightSeconds: step.arrivalSeconds,
          boardTime: formatSecondsToHHMM(step.boardSeconds),
          alightTime: formatSecondsToHHMM(step.arrivalSeconds),
          durationSeconds: Math.max(60, step.arrivalSeconds - step.boardSeconds),
          stopCount: Math.max(1, step.alightStopSequence - step.boardStopSequence),
          geometry,
        };
        legs.push(busLeg);
        busLegs.push(busLeg);
      }

      if (busLegs.length === 0) continue;
      if (finalDest.walkMeters > 0) {
        legs.push({
          kind: 'walk',
          fromLabel: cleanStopNameForDirection(leaf.stop.stopName),
          toLabel: request.destination.label,
          fromLat: leaf.stop.stopLat,
          fromLon: leaf.stop.stopLon,
          toLat: request.destination.lat,
          toLon: request.destination.lon,
          distanceMeters: finalDest.walkMeters,
          durationSeconds: finalDest.walkSeconds,
          isTransfer: false,
        });
      }

      const arrivalSeconds = leaf.arrivalSeconds + finalDest.walkSeconds;
      const totalDurationSeconds = Math.max(60, arrivalSeconds - departureSeconds);
      const totalWalkSeconds = leaf.totalWalkSeconds + finalDest.walkSeconds;
      const transfersCount = Math.max(0, busLegs.length - 1);
      const fareInfo = classifyFareIntegration(busLegs, transferWalkMeters);

      candidates.push({
        id: `${busLegs.map((b) => `${b.routeShortName}-${b.directionId}`).join('_')}_${idx}`,
        legs,
        totalDurationSeconds,
        totalWalkMeters,
        totalWalkSeconds,
        busCount: busLegs.length,
        transfersCount,
        departureSeconds,
        arrivalSeconds,
        departureTime: formatSecondsToHHMM(departureSeconds),
        arrivalTime: formatSecondsToHHMM(arrivalSeconds),
        fareInfo,
        scoreSeconds: computeItineraryScore({
          totalDurationSeconds,
          totalWalkSeconds,
          transfersCount,
          fareInfo,
        }),
        highlights: [],
        isNextShiftFallback,
        scheduleNotice: isNextShiftFallback ? NEXT_SHIFT_NOTICE : null,
      });
    }

    if (maxWalkMeters === null) {
      allUnboundedCandidates.push(...candidates);
      continue;
    }

    const ranked = rankAndDeduplicateItineraries(candidates, {
      onlySingleFare: request.onlySingleFare,
      maxResults,
    });
    if (ranked.length > 0) return ranked;
  }

  if (maxWalkMeters === null && allUnboundedCandidates.length > 0) {
    return rankAndDeduplicateItineraries(allUnboundedCandidates, {
      onlySingleFare: request.onlySingleFare,
      maxResults,
    });
  }

  return [];
}

const NEXT_DAY_MAP: Record<DayOfWeekKey, DayOfWeekKey> = {
  sunday: 'monday',
  monday: 'tuesday',
  tuesday: 'wednesday',
  wednesday: 'thursday',
  thursday: 'friday',
  friday: 'saturday',
  saturday: 'sunday',
};

export async function planTransitRoutes(
  request: RoutePlanRequest,
  dataSource: RoutingDataSource
): Promise<PlannedItinerary[]> {
  const contexts = getRecifeServiceContexts(request.now);
  const primaryCtx = contexts[0]!;
  const serviceSets = await Promise.all(
    contexts.map(async (ctx) => ({
      ctx,
      serviceIds: await dataSource.getActiveServiceIdsForDate(ctx.dateStr, ctx.dayOfWeek),
    }))
  );

  const activeContext =
    serviceSets.find((s) => s.serviceIds.length > 0 && !s.ctx.isPostMidnightCarryover) ??
    serviceSets.find((s) => s.serviceIds.length > 0) ??
    { ctx: primaryCtx, serviceIds: [] as string[] };

  if (activeContext.serviceIds.length === 0) {
    return [];
  }

  const nextShiftDay =
    activeContext.ctx.effectiveSeconds < NEXT_SHIFT_START_SECONDS
      ? activeContext.ctx.dayOfWeek
      : NEXT_DAY_MAP[activeContext.ctx.dayOfWeek];
  const nextShiftDateStr =
    activeContext.ctx.effectiveSeconds < NEXT_SHIFT_START_SECONDS
      ? activeContext.ctx.dateStr
      : shiftYYYYMMDD(activeContext.ctx.dateStr, 1);

  const nextShiftServiceIds = await dataSource.getActiveServiceIdsForDate(
    nextShiftDateStr,
    nextShiftDay
  );

  if (
    dataSource.getRoutePatternNetwork &&
    dataSource.getNextDepartureForRouteStop &&
    dataSource.getTripStopTimesForPair
  ) {
    return planWithPatternNetwork(
      request,
      dataSource,
      activeContext.serviceIds,
      activeContext.ctx.effectiveSeconds,
      nextShiftServiceIds
    );
  }

  const legacyNow = await planWithLegacyRaptor(
    request,
    dataSource,
    activeContext.serviceIds,
    activeContext.ctx.effectiveSeconds,
    false
  );
  if (legacyNow.length > 0 || nextShiftServiceIds.length === 0) {
    return legacyNow;
  }

  return planWithLegacyRaptor(
    request,
    dataSource,
    nextShiftServiceIds,
    NEXT_SHIFT_START_SECONDS,
    true
  );
}
