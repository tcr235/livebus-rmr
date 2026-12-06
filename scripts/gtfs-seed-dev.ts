import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import AdmZip from 'adm-zip';

import { RMR_BBOX } from '../src/data/db/schema';
import { haversineDistanceMeters } from '../src/domain/geo/haversine';
import { formatSecondsToGtfsTime } from '../src/domain/gtfs/time';

import { ingestGtfsZipToSqlite } from './gtfs-ingest-lib';
import { enrichPolylineWithOsrm } from './osrmShapeEnricher';

interface SeedStop {
  id: string;
  code: string;
  name: string;
  lat: number;
  lon: number;
  locationType?: number;
}

interface SeedRouteDef {
  routeId: string;
  shortName: string;
  longName: string;
  headsignOut: string;
  headsignIn: string;
  stopIds: string[];
  headwayMin: number;
  segmentMinutes: number[];
}

const STOPS: SeedStop[] = [
  // Terminais Integrados (TI)
  { id: 'TI_RIO_DOCE', code: 'TI01', name: 'TI Rio Doce', lat: -7.9619, lon: -34.8414, locationType: 1 },
  { id: 'TI_PE15', code: 'TI02', name: 'TI PE-15', lat: -7.9912, lon: -34.8559, locationType: 1 },
  { id: 'TI_XAMBA', code: 'TI03', name: 'TI Xambá', lat: -8.0156, lon: -34.8685, locationType: 1 },
  { id: 'TI_PELOPIDAS', code: 'TI04', name: 'TI Pelópidas', lat: -7.9510, lon: -34.8725, locationType: 1 },
  { id: 'TI_CDU', code: 'TI05', name: 'TI CDU', lat: -8.0537, lon: -34.9469, locationType: 1 },
  { id: 'TI_MACAXEIRA', code: 'TI06', name: 'TI Macaxeira', lat: -8.0067, lon: -34.9306, locationType: 1 },
  { id: 'TI_JOANA_BEZERRA', code: 'TI07', name: 'TI Joana Bezerra', lat: -8.0672, lon: -34.8961, locationType: 1 },
  { id: 'TI_AFOGADOS', code: 'TI08', name: 'TI Afogados', lat: -8.0792, lon: -34.9096, locationType: 1 },
  { id: 'TI_TANCREDO_NEVES', code: 'TI09', name: 'TI Tancredo Neves', lat: -8.1243, lon: -34.9182, locationType: 1 },

  // Estações BRT
  { id: 'BRT_TACARUNA', code: 'BRT01', name: 'Estação BRT Tacaruna', lat: -8.0372, lon: -34.8712 },
  { id: 'BRT_CRUZ_CABUGA', code: 'BRT02', name: 'Estação BRT Cruz Cabugá', lat: -8.0468, lon: -34.8778 },
  { id: 'BRT_DERBY', code: 'BRT03', name: 'Estação BRT Derby', lat: -8.0535, lon: -34.8976 },
  { id: 'BRT_JOANA_BEZERRA', code: 'BRT04', name: 'Estação BRT Joana Bezerra', lat: -8.0668, lon: -34.8955 },
  { id: 'BRT_PCR', code: 'BRT05', name: 'Estação BRT PCR', lat: -8.0637, lon: -34.8726 },
  { id: 'BRT_BOA_VISTA', code: 'BRT06', name: 'Estação BRT Conde da Boa Vista', lat: -8.0604, lon: -34.8878 },

  // Paradas Olinda
  { id: 'STOP_CASA_CAIADA', code: 'OL101', name: 'Av. José Augusto Moreira - Casa Caiada', lat: -7.9789, lon: -34.8384 },
  { id: 'STOP_BAIRRO_NOVO', code: 'OL102', name: 'Av. Getúlio Vargas - Bairro Novo', lat: -7.9975, lon: -34.8419 },
  { id: 'STOP_CARMO', code: 'OL103', name: 'Praça do Carmo - Olinda', lat: -8.0128, lon: -34.8479 },
  { id: 'STOP_VARADOURO', code: 'OL104', name: 'Av. Sigismundo Gonçalves - Varadouro', lat: -8.0196, lon: -34.8532 },
  { id: 'STOP_BULTRINS', code: 'OL105', name: 'Av. Olinda - Bultrins', lat: -7.9998, lon: -34.8634 },
  { id: 'STOP_PEIXINHOS', code: 'OL106', name: 'Av. Pres. Kennedy - Peixinhos', lat: -8.0235, lon: -34.8691 },
  { id: 'STOP_OURO_PRETO', code: 'OL107', name: 'Rua Peixe Agulha - Ouro Preto', lat: -7.9885, lon: -34.8742 },

  // Paradas Recife
  { id: 'STOP_ENCRUZILHADA', code: 'RE201', name: 'Largo da Encruzilhada', lat: -8.0365, lon: -34.8922 },
  { id: 'STOP_ESPINHEIRO', code: 'RE202', name: 'Av. Gov. Agamenon Magalhães - Espinheiro', lat: -8.0432, lon: -34.8919 },
  { id: 'STOP_DERBY_PRACA', code: 'RE203', name: 'Praça do Derby', lat: -8.0545, lon: -34.8989 },
  { id: 'STOP_CONDE_BOA_VISTA', code: 'RE204', name: 'Av. Conde da Boa Vista - Soledade', lat: -8.0591, lon: -34.8895 },
  { id: 'STOP_PRACA_INDEPENDENCIA', code: 'RE205', name: 'Praça da Independência - Santo Antônio', lat: -8.0631, lon: -34.8794 },
  { id: 'STOP_SANTO_AMARO', code: 'RE206', name: 'Av. Cruz Cabugá - Santo Amaro', lat: -8.0510, lon: -34.8810 },
  { id: 'STOP_BENFICA', code: 'RE207', name: 'Rua Benfica - Madalena', lat: -8.0575, lon: -34.9062 },
  { id: 'STOP_TORRE', code: 'RE208', name: 'Av. Caxangá - Torre', lat: -8.0492, lon: -34.9135 },
  { id: 'STOP_IPUTINGA', code: 'RE209', name: 'Av. Caxangá - Iputinga', lat: -8.0422, lon: -34.9338 },
  { id: 'STOP_CASA_AMARELA', code: 'RE210', name: 'Av. Norte - Casa Amarela', lat: -8.0265, lon: -34.9178 },
  { id: 'STOP_PARNAMIRIM', code: 'RE211', name: 'Estrada do Arraial - Parnamirim', lat: -8.0329, lon: -34.9125 },
  { id: 'STOP_GRACAS', code: 'RE212', name: 'Av. Rui Barbosa - Graças', lat: -8.0462, lon: -34.9032 },
  { id: 'STOP_BOA_VIAGEM_PRACA', code: 'RE213', name: 'Av. Conselheiro Aguiar - Boa Viagem', lat: -8.1260, lon: -34.8992 },
  { id: 'STOP_SEGUNDO_JARDIM', code: 'RE214', name: 'Av. Boa Viagem - Segundo Jardim', lat: -8.1055, lon: -34.8881 },
  { id: 'STOP_IMBIRIBEIRA', code: 'RE215', name: 'Av. Mascarenhas de Moraes - Imbiribeira', lat: -8.1088, lon: -34.9141 },
  { id: 'STOP_COHAB', code: 'RE216', name: 'Av. Rio Largo - Cohab', lat: -8.1281, lon: -34.9388 },
  { id: 'STOP_PRACA_PRINCIPE', code: 'RE217', name: 'Praça da República - Príncipe', lat: -8.0615, lon: -34.8768 },
];

const ROUTE_DEFS: SeedRouteDef[] = [
  {
    routeId: 'R2920',
    shortName: '2920',
    longName: 'TI Rio Doce / TI CDU',
    headsignOut: 'TI CDU',
    headsignIn: 'TI Rio Doce',
    stopIds: ['TI_RIO_DOCE', 'TI_PE15', 'TI_XAMBA', 'STOP_ENCRUZILHADA', 'STOP_DERBY_PRACA', 'STOP_TORRE', 'STOP_IPUTINGA', 'TI_CDU'],
    headwayMin: 12,
    segmentMinutes: [8, 7, 9, 6, 7, 8, 7],
  },
  {
    routeId: 'R1981',
    shortName: '1981',
    longName: 'Rio Doce / Conde da Boa Vista',
    headsignOut: 'Conde da Boa Vista',
    headsignIn: 'Rio Doce',
    stopIds: ['TI_RIO_DOCE', 'STOP_CASA_CAIADA', 'STOP_BAIRRO_NOVO', 'STOP_CARMO', 'STOP_VARADOURO', 'BRT_TACARUNA', 'STOP_SANTO_AMARO', 'STOP_CONDE_BOA_VISTA'],
    headwayMin: 12,
    segmentMinutes: [6, 5, 5, 4, 6, 6, 5],
  },
  {
    routeId: 'R1977',
    shortName: '1977',
    longName: 'TI Pelópidas / Conde da Boa Vista',
    headsignOut: 'Conde da Boa Vista',
    headsignIn: 'TI Pelópidas',
    stopIds: ['TI_PELOPIDAS', 'TI_PE15', 'STOP_BULTRINS', 'BRT_TACARUNA', 'BRT_CRUZ_CABUGA', 'STOP_CONDE_BOA_VISTA'],
    headwayMin: 15,
    segmentMinutes: [9, 6, 8, 5, 6],
  },
  {
    routeId: 'R1076',
    shortName: '1076',
    longName: 'TI Pelópidas / PCR (BRT)',
    headsignOut: 'PCR (Centro)',
    headsignIn: 'TI Pelópidas',
    stopIds: ['TI_PELOPIDAS', 'TI_PE15', 'BRT_TACARUNA', 'BRT_CRUZ_CABUGA', 'BRT_BOA_VISTA', 'BRT_PCR'],
    headwayMin: 10,
    segmentMinutes: [8, 9, 4, 5, 4],
  },
  {
    routeId: 'R1911',
    shortName: '1911',
    longName: 'Ouro Preto / Cohab',
    headsignOut: 'Cohab',
    headsignIn: 'Ouro Preto',
    stopIds: ['STOP_OURO_PRETO', 'TI_PE15', 'TI_XAMBA', 'STOP_PEIXINHOS', 'BRT_CRUZ_CABUGA', 'TI_JOANA_BEZERRA', 'TI_AFOGADOS', 'STOP_IMBIRIBEIRA', 'STOP_COHAB'],
    headwayMin: 15,
    segmentMinutes: [5, 6, 5, 7, 8, 5, 7, 8],
  },
  {
    routeId: 'R860',
    shortName: '860',
    longName: 'TI Xambá / Príncipe',
    headsignOut: 'Príncipe (Centro)',
    headsignIn: 'TI Xambá',
    stopIds: ['TI_XAMBA', 'STOP_PEIXINHOS', 'STOP_ENCRUZILHADA', 'STOP_ESPINHEIRO', 'STOP_CONDE_BOA_VISTA', 'STOP_PRACA_PRINCIPE'],
    headwayMin: 12,
    segmentMinutes: [5, 6, 4, 6, 4],
  },
  {
    routeId: 'R520',
    shortName: '520',
    longName: 'TI Macaxeira / Parnamirim',
    headsignOut: 'Parnamirim / Derby',
    headsignIn: 'TI Macaxeira',
    stopIds: ['TI_MACAXEIRA', 'STOP_CASA_AMARELA', 'STOP_PARNAMIRIM', 'STOP_GRACAS', 'STOP_DERBY_PRACA'],
    headwayMin: 14,
    segmentMinutes: [7, 5, 6, 5],
  },
  {
    routeId: 'R2450',
    shortName: '2450',
    longName: 'TI CDU / Conde da Boa Vista (BRT)',
    headsignOut: 'Conde da Boa Vista',
    headsignIn: 'TI CDU',
    stopIds: ['TI_CDU', 'STOP_IPUTINGA', 'STOP_TORRE', 'BRT_DERBY', 'BRT_BOA_VISTA', 'BRT_PCR'],
    headwayMin: 10,
    segmentMinutes: [6, 6, 5, 4, 4],
  },
  {
    routeId: 'R2040',
    shortName: '2040',
    longName: 'CDU / Boa Viagem / Caxangá',
    headsignOut: 'Boa Viagem',
    headsignIn: 'TI CDU',
    stopIds: ['TI_CDU', 'STOP_IPUTINGA', 'STOP_BENFICA', 'TI_JOANA_BEZERRA', 'TI_AFOGADOS', 'STOP_IMBIRIBEIRA', 'TI_TANCREDO_NEVES', 'STOP_BOA_VIAGEM_PRACA', 'STOP_SEGUNDO_JARDIM'],
    headwayMin: 15,
    segmentMinutes: [6, 7, 6, 5, 6, 6, 5, 6],
  },
  {
    routeId: 'R1909',
    shortName: '1909',
    longName: 'TI Pelópidas / TI Joana Bezerra',
    headsignOut: 'TI Joana Bezerra',
    headsignIn: 'TI Pelópidas',
    stopIds: ['TI_PELOPIDAS', 'TI_RIO_DOCE', 'TI_PE15', 'BRT_TACARUNA', 'STOP_PRACA_INDEPENDENCIA', 'BRT_JOANA_BEZERRA', 'TI_JOANA_BEZERRA'],
    headwayMin: 12,
    segmentMinutes: [8, 7, 9, 7, 5, 3],
  },
];

function csvEscape(val: string | number): string {
  const str = String(val);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function buildCsv(headers: string[], rows: (string | number)[][]): string {
  return [
    headers.join(','),
    ...rows.map((r) => r.map(csvEscape).join(',')),
  ].join('\n');
}

function interpolateIntermediatePoints(
  a: SeedStop,
  b: SeedStop,
  subdivisions = 3
): { lat: number; lon: number }[] {
  const pts: { lat: number; lon: number }[] = [];
  for (let i = 1; i <= subdivisions; i += 1) {
    const t = i / (subdivisions + 1);
    const curveOffset = Math.sin(t * Math.PI) * 0.0005;
    pts.push({
      lat: Number((a.lat + (b.lat - a.lat) * t + curveOffset).toFixed(6)),
      lon: Number((a.lon + (b.lon - a.lon) * t - curveOffset * 0.6).toFixed(6)),
    });
  }
  return pts;
}

function closestDistanceAlongPolyline(
  stop: SeedStop,
  vertices: readonly { lat: number; lon: number; distTraveled: number }[]
): number {
  let bestDistMeters = Infinity;
  let bestCumDist = 0;
  for (const v of vertices) {
    const d = haversineDistanceMeters(stop.lat, stop.lon, v.lat, v.lon);
    if (d < bestDistMeters) {
      bestDistMeters = d;
      bestCumDist = v.distTraveled;
    }
  }
  return Math.round(bestCumDist);
}

export async function generateSeedZip(
  zipPath: string,
  options: { useOsrm?: boolean } = {}
): Promise<void> {
  const useOsrm = options.useOsrm ?? false;
  const stopMap = new Map<string, SeedStop>();
  for (const s of STOPS) {
    stopMap.set(s.id, s);
  }

  const stopsRows = STOPS.map((s) => [
    s.id,
    s.code,
    s.name,
    s.lat,
    s.lon,
    s.locationType ?? 0,
    '',
  ]);

  const routesRows = ROUTE_DEFS.map((r) => [
    r.routeId,
    r.shortName,
    r.longName,
    3,
    r.longName.includes('BRT') ? 'EA580C' : '0057D9',
    'FFFFFF',
  ]);

  const calendarRows: (string | number)[][] = [
    ['WEEKDAY', 1, 1, 1, 1, 1, 0, 0, '20250101', '20281231'],
    ['SATURDAY', 0, 0, 0, 0, 0, 1, 0, '20250101', '20281231'],
    ['SUNDAY', 0, 0, 0, 0, 0, 0, 1, '20250101', '20281231'],
  ];

  const calendarDatesRows: (string | number)[][] = [
    ['WEEKDAY', '20261225', 2],
    ['SUNDAY', '20261225', 1],
  ];

  const shapesRows: (string | number)[][] = [];
  const tripsRows: (string | number)[][] = [];
  const stopTimesRows: (string | number)[][] = [];

  for (const route of ROUTE_DEFS) {
    for (const dir of [0, 1] as const) {
      const orderedIds = dir === 0 ? route.stopIds : [...route.stopIds].reverse();
      const shapeId = `SH_${route.routeId}_D${dir}`;
      const stopDistances: number[] = [];

      if (useOsrm) {
        const waypoints = orderedIds.map((id) => {
          const s = stopMap.get(id)!;
          return { lat: s.lat, lon: s.lon };
        });
        const enriched = await enrichPolylineWithOsrm(waypoints);
        enriched.forEach((pt, idx) => {
          shapesRows.push([shapeId, pt.lat, pt.lon, idx + 1, Math.round(pt.distTraveled)]);
        });
        for (const id of orderedIds) {
          stopDistances.push(closestDistanceAlongPolyline(stopMap.get(id)!, enriched));
        }
      } else {
        let seq = 1;
        let totalDist = 0;
        let prevLat: number | null = null;
        let prevLon: number | null = null;

        for (let i = 0; i < orderedIds.length; i += 1) {
          const stop = stopMap.get(orderedIds[i]!)!;
          if (prevLat !== null && prevLon !== null) {
            totalDist += haversineDistanceMeters(prevLat, prevLon, stop.lat, stop.lon);
          }
          shapesRows.push([shapeId, stop.lat, stop.lon, seq++, Math.round(totalDist)]);
          stopDistances.push(Math.round(totalDist));
          prevLat = stop.lat;
          prevLon = stop.lon;

          if (i < orderedIds.length - 1) {
            const nextStop = stopMap.get(orderedIds[i + 1]!)!;
            const mids = interpolateIntermediatePoints(stop, nextStop, 3);
            for (const m of mids) {
              totalDist += haversineDistanceMeters(prevLat, prevLon, m.lat, m.lon);
              shapesRows.push([shapeId, m.lat, m.lon, seq++, Math.round(totalDist)]);
              prevLat = m.lat;
              prevLon = m.lon;
            }
          }
        }
      }

      const segMinutes = dir === 0 ? route.segmentMinutes : [...route.segmentMinutes].reverse();
      const headsign = dir === 0 ? route.headsignOut : route.headsignIn;

      for (const serviceId of ['WEEKDAY', 'SATURDAY', 'SUNDAY']) {
        const headwaySec =
          (serviceId === 'WEEKDAY' ? route.headwayMin : route.headwayMin + 4) * 60;
        const startSec = 4 * 3600 + 30 * 60 + dir * 180;
        const endSec = 25 * 3600 + 30 * 60;

        let tripCounter = 1;
        for (let depSec = startSec; depSec <= endSec; depSec += headwaySec) {
          const tripId = `T_${route.routeId}_${serviceId}_D${dir}_${tripCounter++}`;
          tripsRows.push([tripId, route.routeId, serviceId, headsign, dir, shapeId]);

          let curSec = depSec;
          for (let idx = 0; idx < orderedIds.length; idx += 1) {
            if (idx > 0) {
              curSec += (segMinutes[idx - 1] ?? 6) * 60;
            }
            const arrStr = formatSecondsToGtfsTime(curSec);
            const depStr = formatSecondsToGtfsTime(curSec + 20);
            const dist = stopDistances[idx] ?? 0;
            stopTimesRows.push([tripId, orderedIds[idx]!, arrStr, depStr, idx + 1, dist]);
          }
        }
      }
    }
  }

  const zip = new AdmZip();
  zip.addFile(
    'stops.txt',
    Buffer.from(
      buildCsv(
        ['stop_id', 'stop_code', 'stop_name', 'stop_lat', 'stop_lon', 'location_type', 'parent_station'],
        stopsRows
      ),
      'utf8'
    )
  );
  zip.addFile(
    'routes.txt',
    Buffer.from(
      buildCsv(
        ['route_id', 'route_short_name', 'route_long_name', 'route_type', 'route_color', 'route_text_color'],
        routesRows
      ),
      'utf8'
    )
  );
  zip.addFile(
    'calendar.txt',
    Buffer.from(
      buildCsv(
        ['service_id', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'start_date', 'end_date'],
        calendarRows
      ),
      'utf8'
    )
  );
  zip.addFile(
    'calendar_dates.txt',
    Buffer.from(buildCsv(['service_id', 'date', 'exception_type'], calendarDatesRows), 'utf8')
  );
  zip.addFile(
    'shapes.txt',
    Buffer.from(
      buildCsv(
        ['shape_id', 'shape_pt_lat', 'shape_pt_lon', 'shape_pt_sequence', 'shape_dist_traveled'],
        shapesRows
      ),
      'utf8'
    )
  );
  zip.addFile(
    'trips.txt',
    Buffer.from(
      buildCsv(['trip_id', 'route_id', 'service_id', 'trip_headsign', 'direction_id', 'shape_id'], tripsRows),
      'utf8'
    )
  );
  zip.addFile(
    'stop_times.txt',
    Buffer.from(
      buildCsv(
        ['trip_id', 'stop_id', 'arrival_time', 'departure_time', 'stop_sequence', 'shape_dist_traveled'],
        stopTimesRows
      ),
      'utf8'
    )
  );

  zip.writeZip(zipPath);
}

async function main(): Promise<void> {
  const outputDbPath = path.resolve(process.cwd(), 'assets/db/rmr-transit.db');
  const tempZipPath = path.join(os.tmpdir(), `rmr-seed-${Date.now()}.zip`);

  try {
    await generateSeedZip(tempZipPath, { useOsrm: true });
    const summary = await ingestGtfsZipToSqlite(tempZipPath, outputDbPath, {
      bbox: RMR_BBOX,
      sourceLabel: 'rmr-dev-seed-osrm',
      enrichSparseShapes: false,
    });
    console.log('Banco seed Recife/Olinda (OSRM) gerado e validado:', summary);
  } finally {
    if (fs.existsSync(tempZipPath)) {
      fs.unlinkSync(tempZipPath);
    }
  }
}

if (require.main === module) {
  void main();
}
