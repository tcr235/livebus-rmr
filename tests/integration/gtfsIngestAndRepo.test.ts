import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import AdmZip from 'adm-zip';

import { syncBundledTransitDbVersion } from '@/data/db/expoSqliteAdapter';
import { NodeSqliteExecutor } from '@/data/db/nodeSqliteAdapter';
import { RMR_BBOX } from '@/data/db/schema';
import { TransitRepository } from '@/data/db/transitRepository';

import { ingestGtfsZipToSqlite } from '../../scripts/gtfs-ingest-lib';

describe('GTFS Ingestion Pipeline -> SQLite Real (NodeSqliteExecutor)', () => {
  let tempDir: string;
  let zipPath: string;
  let dbPath: string;
  let executor: NodeSqliteExecutor;
  let repo: TransitRepository;

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'busao-rmr-ingest-'));
    zipPath = path.join(tempDir, 'fixture-gtfs.zip');
    dbPath = path.join(tempDir, 'fixture-rmr.db');

    const zip = new AdmZip();
    zip.addFile(
      'stops.txt',
      Buffer.from(
        [
          'stop_id,stop_code,stop_name,stop_lat,stop_lon,location_type,parent_station',
          'S_TI,,TI Rio Doce,-7.9619,-34.8414,1,',
          'S_TI_PLAT,,TI Rio Doce - Embarque 01,-7.9620,-34.8415,,S_TI',
          'S_BRT,B01,Estação BRT Tacaruna,-8.0372,-34.8712,0,',
          'S_IN,,Parada Derby,-8.0545,-34.8989,,',
          'S_OUT_KEPT,P02,Terminal Paulista (Fora BBox mas na viagem),-7.9100,-34.8730,0,',
          'S_OUT_DROP,P99,Parada Jaboatão Sul (Fora BBox e viagem isolada),-8.2500,-35.1500,0,',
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
          'SH_1,-8.0545,-34.8989,10,12500',
          'SH_1,-7.9619,-34.8414,1,0',
          'SH_1,-8.0372,-34.8712,2,8900',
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
          'T_KEEP,S_TI_PLAT,24:10:00,24:10:20,2,5000',
          'T_KEEP,S_BRT,24:30:00,24:30:20,3,8900',
          'T_KEEP,S_IN,24:45:00,24:45:00,4,12500',
          'T_DROP,S_OUT_DROP,10:00:00,10:00:00,1,0',
        ].join('\n'),
        'utf8'
      )
    );

    zip.writeZip(zipPath);

    await ingestGtfsZipToSqlite(zipPath, dbPath, {
      bbox: RMR_BBOX,
      sourceLabel: 'test-fixture',
      enrichSparseShapes: false,
    });
    executor = new NodeSqliteExecutor(dbPath, { readonly: true });
    repo = new TransitRepository(executor);
  });

  afterAll(async () => {
    await executor.closeAsync();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('preserva paradas comuns com location_type/stop_code vazios, parent_station e viagem inteira', async () => {
    const stops = await repo.getAllStops();
    const stopIds = stops.map((s) => s.stopId);

    expect(stopIds).toContain('S_TI');
    expect(stopIds).toContain('S_TI_PLAT');
    expect(stopIds).toContain('S_BRT');
    expect(stopIds).toContain('S_IN');
    expect(stopIds).toContain('S_OUT_KEPT');
    expect(stopIds).not.toContain('S_OUT_DROP');

    const byId = new Map(stops.map((s) => [s.stopId, s]));
    expect(byId.get('S_TI')?.stopCategory).toBe('ti');
    expect(byId.get('S_TI_PLAT')?.parentStation).toBe('S_TI');
    expect(byId.get('S_BRT')?.stopCategory).toBe('brt');
    expect(byId.get('S_IN')?.stopCategory).toBe('stop');
    expect(byId.get('S_IN')?.locationType).toBe(0);
    expect(byId.get('S_IN')?.stopCode).toBeNull();

    const routes = await executor.getAllAsync<{ route_id: string }>('SELECT route_id FROM routes');
    expect(routes.map((r) => r.route_id)).toEqual(['R_KEEP']);
  });

  it('agrega plataformas filhas via parent_station e ordena shape_pt_sequence numericamente (1, 2, 10)', async () => {
    const arrivalsAtParentTi = await repo.getUpcomingArrivalsForStop(
      'S_TI',
      new Date('2026-12-08T03:00:00.000Z') // 00:00 America/Recife (carryover de segunda 24:10)
    );
    expect(arrivalsAtParentTi).toHaveLength(1);
    expect(arrivalsAtParentTi[0]?.routeShortName).toBe('2920');

    const shapePts = await repo.getShapePoints('SH_1');
    expect(shapePts.map((p) => p.sequence)).toEqual([1, 2, 10]);
  });

  it('armazena horários pós-meia-noite como INTEGER segundos e cria os índices obrigatórios', async () => {
    const row = await executor.getFirstAsync<{ arrival_seconds: number }>(
      'SELECT arrival_seconds FROM stop_times WHERE trip_id = ? AND stop_id = ?',
      ['T_KEEP', 'S_TI_PLAT']
    );
    expect(row?.arrival_seconds).toBe(24 * 3600 + 10 * 60);

    const indexes = await executor.getAllAsync<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'index'"
    );
    const idxNames = indexes.map((i) => i.name);
    expect(idxNames).toEqual(
      expect.arrayContaining([
        'idx_stops_geo',
        'idx_stops_parent',
        'idx_stop_times_stop_time',
        'idx_stop_times_trip_seq',
        'idx_shapes_id_seq',
      ])
    );
  });

  it('substitui o banco de trânsito ao incrementar dbVersion preservando o banco do usuário', async () => {
    const userDbPath = path.join(tempDir, 'rmr-user-test.db');
    const userExec = new NodeSqliteExecutor(userDbPath);
    await userExec.execAsync(
      'CREATE TABLE IF NOT EXISTS user_favorite_stops (stop_id TEXT PRIMARY KEY, created_at INTEGER NOT NULL);'
    );
    await userExec.runAsync(
      'INSERT INTO user_favorite_stops (stop_id, created_at) VALUES (?, ?)',
      ['S_TI', 123456]
    );

    let installedVer: string | null = '1.0.0';
    let importCalls = 0;

    const first = await syncBundledTransitDbVersion({
      targetVersion: '1.0.0',
      hasTargetDb: () => true,
      readInstalledVersion: async () => installedVer,
      importBundledDb: async () => {
        importCalls += 1;
      },
      writeInstalledVersion: (v) => {
        installedVer = v;
      },
    });
    expect(first.replaced).toBe(false);
    expect(importCalls).toBe(0);

    const second = await syncBundledTransitDbVersion({
      targetVersion: '2.0.0',
      hasTargetDb: () => true,
      readInstalledVersion: async () => installedVer,
      importBundledDb: async () => {
        importCalls += 1;
      },
      writeInstalledVersion: (v) => {
        installedVer = v;
      },
    });
    expect(second).toEqual({ replaced: true, version: '2.0.0' });
    expect(importCalls).toBe(1);
    expect(installedVer).toBe('2.0.0');

    const favRow = await userExec.getFirstAsync<{ stop_id: string }>(
      'SELECT stop_id FROM user_favorite_stops WHERE stop_id = ?',
      ['S_TI']
    );
    expect(favRow?.stop_id).toBe('S_TI');
    await userExec.closeAsync();
  });
});
