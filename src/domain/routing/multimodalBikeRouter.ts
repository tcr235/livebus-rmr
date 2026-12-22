import { BIKE_OPERATIONAL_MARGIN_SECONDS, estimateBikeFallback } from '@/data/routing/bikeRouteProvider';
import { haversineDistanceMeters } from '@/domain/geo/haversine';
import { formatSecondsToHHMM } from '@/domain/gtfs/time';
import type { BikeStation } from '@/domain/models/micromobility';

import { planTransitRoutes } from './raptor';
import { computeItineraryScore } from './scoring';
import type {
  BikeLeg,
  ItineraryLeg,
  PlannedItinerary,
  RoutePlanRequest,
  RoutingDataSource,
  WalkLeg,
} from './types';
import { boundingBoxAroundPoint, estimateWalkMetrics } from './walking';

export const MAX_WALK_TO_BIKE_STATION_METERS = 450;
export const MAX_STATION_TO_TRANSIT_METERS = 400;
export const MIN_BIKE_RIDE_METERS = 350;
export const MAX_BIKE_RIDE_METERS = 6500;

function formatFareBadgeWithBike(fareCount: number): string {
  return fareCount <= 1 ? '1 passagem + Bike PE' : `${fareCount} passagens + Bike PE`;
}

function makeWalkLeg(params: {
  fromLabel: string;
  toLabel: string;
  fromLat: number;
  fromLon: number;
  toLat: number;
  toLon: number;
}): WalkLeg | null {
  const m = estimateWalkMetrics(params.fromLat, params.fromLon, params.toLat, params.toLon);
  if (m.distanceMeters <= 10) {
    return null;
  }
  return {
    kind: 'walk',
    fromLabel: params.fromLabel,
    toLabel: params.toLabel,
    fromLat: params.fromLat,
    fromLon: params.fromLon,
    toLat: params.toLat,
    toLon: params.toLon,
    distanceMeters: m.distanceMeters,
    durationSeconds: m.durationSeconds,
    isTransfer: false,
  };
}

function makeBikeLeg(fromStation: BikeStation, toStation: BikeStation): BikeLeg {
  const est = estimateBikeFallback(
    { lat: fromStation.lat, lon: fromStation.lon },
    { lat: toStation.lat, lon: toStation.lon }
  );
  return {
    kind: 'bike',
    fromStation,
    toStation,
    distanceMeters: est.distanceMeters,
    durationSeconds: est.rideSeconds + BIKE_OPERATIONAL_MARGIN_SECONDS,
    geometry: est.geometry,
    isExactBikeRoute: false,
  };
}

async function hasTransitNearStation(
  station: BikeStation,
  dataSource: RoutingDataSource
): Promise<boolean> {
  const nearby = await dataSource.getStopsInBoundingBox(
    boundingBoxAroundPoint(station.lat, station.lon, MAX_STATION_TO_TRANSIT_METERS)
  );
  return nearby.some(
    (st) =>
      haversineDistanceMeters(station.lat, station.lon, st.stopLat, st.stopLon) <=
      MAX_STATION_TO_TRANSIT_METERS
  );
}

/**
 * Calcula até 2 opções multimodais bônus (First-mile Bike + Ônibus e Ônibus + Last-mile Bike).
 */
export async function planMultimodalBikeRoutes(params: {
  request: RoutePlanRequest;
  dataSource: RoutingDataSource;
  bikeStations: readonly BikeStation[];
  maxResults?: number;
}): Promise<PlannedItinerary[]> {
  const { request, dataSource, bikeStations } = params;
  const maxResults = params.maxResults ?? 2;
  if (bikeStations.length < 2) {
    return [];
  }

  const maxWalkMetersLimit =
    request.maxWalkKm !== null ? Math.max(100, Math.round(request.maxWalkKm * 1000)) : null;

  const directDist = haversineDistanceMeters(
    request.origin.lat,
    request.origin.lon,
    request.destination.lat,
    request.destination.lon
  );
  if (directDist < 600) {
    return [];
  }

  const candidates: PlannedItinerary[] = [];

  // ---------- Padrão A: First-mile Bike (Origem -> Bike PE -> TI/Parada) + Ônibus -> Destino ----------
  const pickupNearOrigin = bikeStations
    .map((st) => ({
      station: st,
      walk: estimateWalkMetrics(request.origin.lat, request.origin.lon, st.lat, st.lon),
    }))
    .filter((x) => x.walk.distanceMeters <= MAX_WALK_TO_BIKE_STATION_METERS)
    .sort((a, b) => {
      if ((a.station.freeBikes > 0) !== (b.station.freeBikes > 0)) {
        return a.station.freeBikes > 0 ? -1 : 1;
      }
      return a.walk.distanceMeters - b.walk.distanceMeters;
    })
    .slice(0, 2);

  if (pickupNearOrigin.length > 0) {
    const pickup = pickupNearOrigin[0]!;
    const dropoffRanked = bikeStations
      .filter((st) => st.id !== pickup.station.id)
      .map((st) => {
        const bikeDist = haversineDistanceMeters(pickup.station.lat, pickup.station.lon, st.lat, st.lon);
        const destDist = haversineDistanceMeters(st.lat, st.lon, request.destination.lat, request.destination.lon);
        return { station: st, bikeDist, destDist };
      })
      .filter(
        (x) =>
          x.bikeDist >= MIN_BIKE_RIDE_METERS &&
          x.bikeDist <= MAX_BIKE_RIDE_METERS &&
          x.destDist < directDist - 250
      )
      .sort((a, b) => a.destDist - b.destDist)
      .slice(0, 4);

    for (const dropCand of dropoffRanked) {
      if (!(await hasTransitNearStation(dropCand.station, dataSource))) {
        continue;
      }
      const walkToBike = makeWalkLeg({
        fromLabel: request.origin.label,
        toLabel: dropCand.station ? `Estação ${pickup.station.name}` : pickup.station.name,
        fromLat: request.origin.lat,
        fromLon: request.origin.lon,
        toLat: pickup.station.lat,
        toLon: pickup.station.lon,
      });
      const bikeLeg = makeBikeLeg(pickup.station, dropCand.station);
      const preBusSec = (walkToBike?.durationSeconds ?? 0) + bikeLeg.durationSeconds;
      const preBusWalkMeters = walkToBike?.distanceMeters ?? 0;

      const remainingWalkBudgetKm =
        maxWalkMetersLimit !== null
          ? Math.max(0.2, (maxWalkMetersLimit - preBusWalkMeters) / 1000)
          : null;

      const busNow = new Date(request.now.getTime() + preBusSec * 1000);
      const busRoutes = await planTransitRoutes(
        {
          origin: {
            label: dropCand.station.name,
            lat: dropCand.station.lat,
            lon: dropCand.station.lon,
          },
          destination: request.destination,
          now: busNow,
          maxWalkKm: remainingWalkBudgetKm,
          onlySingleFare: request.onlySingleFare,
          maxTransfers: 1,
          maxResults: 2,
        },
        dataSource
      );

      for (const busRoute of busRoutes) {
        const legs: ItineraryLeg[] = [];
        if (walkToBike) legs.push(walkToBike);
        legs.push(bikeLeg);
        legs.push(...busRoute.legs);

        const totalWalkMeters = preBusWalkMeters + busRoute.totalWalkMeters;
        if (maxWalkMetersLimit !== null && totalWalkMeters > maxWalkMetersLimit) continue;

        const totalWalkSeconds = (walkToBike?.durationSeconds ?? 0) + busRoute.totalWalkSeconds;
        const departureSeconds = busRoute.departureSeconds - preBusSec;
        const arrivalSeconds = busRoute.arrivalSeconds;
        const totalDurationSeconds = Math.max(60, arrivalSeconds - departureSeconds);

        const fareInfo = {
          ...busRoute.fareInfo,
          hasBikeRental: true,
          badgeLabel: formatFareBadgeWithBike(busRoute.fareInfo.fareCount),
          badgeTone: 'info' as const,
          note: 'Inclui aluguel/uso do sistema Bike PE além da tarifa de ônibus.',
        };

        candidates.push({
          ...busRoute,
          id: `bike_first_${pickup.station.id}_${dropCand.station.id}_${busRoute.id}`,
          legs,
          totalDurationSeconds,
          totalWalkMeters,
          totalWalkSeconds,
          departureSeconds,
          arrivalSeconds,
          departureTime: formatSecondsToHHMM(departureSeconds),
          arrivalTime: formatSecondsToHHMM(arrivalSeconds),
          fareInfo,
          scoreSeconds: computeItineraryScore({
            totalDurationSeconds,
            totalWalkSeconds,
            transfersCount: busRoute.transfersCount,
            fareInfo,
          }),
          highlights: [],
          isMultimodalBike: true,
        });
      }
      if (candidates.length >= 3) break;
    }
  }

  // ---------- Padrão B: Ônibus + Last-mile Bike (Parada/TI -> Bike PE -> Destino) ----------
  const dropoffNearDest = bikeStations
    .map((st) => ({
      station: st,
      walk: estimateWalkMetrics(st.lat, st.lon, request.destination.lat, request.destination.lon),
    }))
    .filter((x) => x.walk.distanceMeters <= MAX_WALK_TO_BIKE_STATION_METERS)
    .sort((a, b) => a.walk.distanceMeters - b.walk.distanceMeters)
    .slice(0, 2);

  if (dropoffNearDest.length > 0) {
    const dropoff = dropoffNearDest[0]!;
    const pickupRanked = bikeStations
      .filter((st) => st.id !== dropoff.station.id)
      .map((st) => {
        const bikeDist = haversineDistanceMeters(st.lat, st.lon, dropoff.station.lat, dropoff.station.lon);
        const origDist = haversineDistanceMeters(request.origin.lat, request.origin.lon, st.lat, st.lon);
        return { station: st, bikeDist, origDist };
      })
      .filter(
        (x) =>
          x.bikeDist >= MIN_BIKE_RIDE_METERS &&
          x.bikeDist <= MAX_BIKE_RIDE_METERS &&
          x.origDist < directDist - 250
      )
      .sort((a, b) => {
        if ((a.station.freeBikes > 0) !== (b.station.freeBikes > 0)) {
          return a.station.freeBikes > 0 ? -1 : 1;
        }
        return a.origDist - b.origDist;
      })
      .slice(0, 4);

    for (const pickCand of pickupRanked) {
      if (!(await hasTransitNearStation(pickCand.station, dataSource))) {
        continue;
      }
      const walkFromBike = makeWalkLeg({
        fromLabel: `Estação ${dropoff.station.name}`,
        toLabel: request.destination.label,
        fromLat: dropoff.station.lat,
        fromLon: dropoff.station.lon,
        toLat: request.destination.lat,
        toLon: request.destination.lon,
      });
      const bikeLeg = makeBikeLeg(pickCand.station, dropoff.station);
      const postBusSec = bikeLeg.durationSeconds + (walkFromBike?.durationSeconds ?? 0);
      const postBusWalkMeters = walkFromBike?.distanceMeters ?? 0;

      const remainingWalkBudgetKm =
        maxWalkMetersLimit !== null
          ? Math.max(0.2, (maxWalkMetersLimit - postBusWalkMeters) / 1000)
          : null;

      const busRoutes = await planTransitRoutes(
        {
          origin: request.origin,
          destination: {
            label: pickCand.station.name,
            lat: pickCand.station.lat,
            lon: pickCand.station.lon,
          },
          now: request.now,
          maxWalkKm: remainingWalkBudgetKm,
          onlySingleFare: request.onlySingleFare,
          maxTransfers: 1,
          maxResults: 2,
        },
        dataSource
      );

      for (const busRoute of busRoutes) {
        const legs: ItineraryLeg[] = [...busRoute.legs, bikeLeg];
        if (walkFromBike) legs.push(walkFromBike);

        const totalWalkMeters = busRoute.totalWalkMeters + postBusWalkMeters;
        if (maxWalkMetersLimit !== null && totalWalkMeters > maxWalkMetersLimit) continue;

        const totalWalkSeconds = busRoute.totalWalkSeconds + (walkFromBike?.durationSeconds ?? 0);
        const departureSeconds = busRoute.departureSeconds;
        const arrivalSeconds = busRoute.arrivalSeconds + postBusSec;
        const totalDurationSeconds = Math.max(60, arrivalSeconds - departureSeconds);

        const fareInfo = {
          ...busRoute.fareInfo,
          hasBikeRental: true,
          badgeLabel: formatFareBadgeWithBike(busRoute.fareInfo.fareCount),
          badgeTone: 'info' as const,
          note: 'Inclui aluguel/uso do sistema Bike PE além da tarifa de ônibus.',
        };

        candidates.push({
          ...busRoute,
          id: `bike_last_${pickCand.station.id}_${dropoff.station.id}_${busRoute.id}`,
          legs,
          totalDurationSeconds,
          totalWalkMeters,
          totalWalkSeconds,
          departureSeconds,
          arrivalSeconds,
          departureTime: formatSecondsToHHMM(departureSeconds),
          arrivalTime: formatSecondsToHHMM(arrivalSeconds),
          fareInfo,
          scoreSeconds: computeItineraryScore({
            totalDurationSeconds,
            totalWalkSeconds,
            transfersCount: busRoute.transfersCount,
            fareInfo,
          }),
          highlights: [],
          isMultimodalBike: true,
        });
      }
      if (candidates.length >= 6) break;
    }
  }

  // Deduplica por par de estações + duração e retorna as 2 melhores
  const seen = new Set<string>();
  return candidates
    .sort((a, b) => a.scoreSeconds - b.scoreSeconds)
    .filter((item) => {
      const busKey = item.legs
        .map((l) =>
          l.kind === 'bus'
            ? l.routeShortName
            : l.kind === 'bike'
              ? `${l.fromStation.id}>${l.toStation.id}`
              : ''
        )
        .filter(Boolean)
        .join('|');
      if (seen.has(busKey)) return false;
      seen.add(busKey);
      return true;
    })
    .slice(0, maxResults);
}
