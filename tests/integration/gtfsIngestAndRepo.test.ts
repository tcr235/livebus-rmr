import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import AdmZip from 'adm-zip';

import { NodeSqliteExecutor } from '@/data/db/nodeSqliteAdapter';
import { RMR_BBOX } from '@/data/db/schema';

import { ingestGtfsZipToSqlite } from '../../scripts/gtfs-ingest-lib';

describe('GTFS Ingestion Pipeline -> SQLite Real (NodeSqliteExecutor)', () => {
  let tempDir: string;
  let zipPath: string;
  let dbPath: string;
  let executor: NodeSqliteExecutor;

  beforeAll(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'busao-rmr-ingest-'));
    zipPath = path.join(tempDir, 'fixture-gtfs.zip');
    dbPath = path.join(tempDir, 'fixture-rmr.db');

    const zip = new AdmZip();
    zip.addFile(
      'stops.txt',
      Buffer.from(
        [
          'stop_id,stop_code,stop_name,stop_lat,stop_lon,location_type',
          'S_TI,T01,TI Rio Doce,-7.9619,-34.8414,1',
          'S_BRT,B01,Estação BRT Tacaruna,-8.0372,-34.8712,0',
          'S_IN,P01,Parada Derby,-8.0545,-34.8989,0',
          'S_OUT_KEPT,P02,Terminal Paulista (Fora BBox mas na viagem),-7.9100,-34.8730,0',
          'S_OUT_DROP,P99,Parada Jaboatão Sul (Fora BBox e viagem isolada),-8.2500,-35.1500,0',
        ].join('\n'),
        'utf8'
      )
    );
    zip.addFile(
      'routes.txt',
      Buffer.from(
        [
          'route_id,route_short_name,route_long_name,route_type,route_color,route_text_color',
          'R_KEEP,2920,TI Rio Doce / TI CDU,3,0057D9,FFFFFF',
          'R_DROP,999,Linha Fora da Área,3,333333,FFFFFF',
        ].join('\n'),
        'utf8'
      )
    );
    zip.addFile(
      'calendar.txt',
      Buffer.from(
        [
          'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date',
          'WK,1,1,1,1,1,0,0,20260101,20261231',
        ].join('\n'),
        'utf8'
      )
    );
    zip.addFile(
      'calendar_dates.txt',
      Buffer.from(['service_id,date,exception_type', 'WK,20261225,2'].join('\n'), 'utf8')
    );
    zip.addFile(
      'shapes.txt',
      Buffer.from(
        [
          'shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence,shape_dist_traveled',
          'SH_1,-7.9619,-34.8414,1,0',
          'SH_1,-8.0372,-34.8712,2,8900',
          'SH_1,-8.0545,-34.8989,3,12500',
          'SH_DROP,-8.2500,-35.1500,1,0',
        ].join('\n'),
        'utf8'
      )
    );
    zip.addFile(
      'trips.txt',
      Buffer.from(
        [
          'trip_id,route_id,service_id,trip_headsign,direction_id,shape_id',
          'T_KEEP,R_KEEP,WK,TI CDU,0,SH_1',
          'T_DROP,R_DROP,WK,Fora,0,SH_DROP',
        ].join('\n'),
        'utf8'
      )
    );
    zip.addFile(
      'stop_times.txt',
      Buffer.from(
        [
          'trip_id,stop_id,arrival_time,departure_time,stop_sequence,shape_dist_traveled',
          'T_KEEP,S_OUT_KEPT,23:55:00,23:55:00,1,0',
          'T_KEEP,S_TI,24:10:00,24:10:20,2,5000',
          'T_KEEP,S_BRT,24:30:00,24:30:20,3,8900',
          'T_KEEP,S_IN,24:45:00,24:45:00,4,12500',
          'T_DROP,S_OUT_DROP,10:00:00,10:00:00,1,0',
        ].join('\n'),
        'utf8'
      )
    );

    zip.writeZip(zipPath);

    ingestGtfsZipToSqlite(zipPath, dbPath, RMR_BBOX, 'test-fixture');
    executor = new NodeSqliteExecutor(dbPath, { readonly: true });
  });

  afterAll(async () => {
    await executor.closeAsync();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('filtra pelo bounding box preservando a viagem inteira e descartando rotas isoladas fora do recorte', async () => {
    const stops = await executor.getAllAsync<{ stop_id: string; stop_category: string }>(
      'SELECT stop_id, stop_category FROM stops ORDER BY stop_id'
    );
    const stopIds = stops.map((s) => s.stop_id);

    expect(stopIds).toContain('S_TI');
    expect(stopIds).toContain('S_BRT');
    expect(stopIds).toContain('S_IN');
    // Parada fora do bbox mas pertencente à viagem T_KEEP deve ser preservada!
    expect(stopIds).toContain('S_OUT_KEPT');
    // Parada isolada fora do bbox deve ser removida
    expect(stopIds).not.toContain('S_OUT_DROP');

    const byId = new Map(stops.map((s) => [s.stop_id, s.stop_category]));
    expect(byId.get('S_TI')).toBe('ti');
    expect(byId.get('S_BRT')).toBe('brt');
    expect(byId.get('S_IN')).toBe('stop');

    const routes = await executor.getAllAsync<{ route_id: string }>('SELECT route_id FROM routes');
    expect(routes.map((r) => r.route_id)).toEqual(['R_KEEP']);
  });

  it('armazena horários pós-meia-noite como INTEGER segundos e cria os índices obrigatórios', async () => {
    const row = await executor.getFirstAsync<{ arrival_seconds: number }>(
      'SELECT arrival_seconds FROM stop_times WHERE trip_id = ? AND stop_id = ?',
      ['T_KEEP', 'S_TI']
    );
    expect(row?.arrival_seconds).toBe(24 * 3600 + 10 * 60);

    const indexes = await executor.getAllAsync<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'index'"
    );
    const idxNames = indexes.map((i) => i.name);
    expect(idxNames).toEqual(
      expect.arrayContaining([
        'idx_stops_geo',
        'idx_stop_times_stop_time',
        'idx_stop_times_trip_seq',
        'idx_shapes_id_seq',
      ])
    );
  });
});
