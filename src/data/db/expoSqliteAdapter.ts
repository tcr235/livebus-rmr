import Constants from 'expo-constants';
import { Directory, File, Paths } from 'expo-file-system';
import * as SQLite from 'expo-sqlite';

import type { SqliteExecutor, SqliteRunResult } from './sqliteExecutor';

const TRANSIT_DB_NAME = 'rmr-transit.db';
const USER_DB_NAME = 'rmr-user.db';
const DB_VERSION_FILENAME = 'rmr-transit.version';

class ExpoSqliteExecutor implements SqliteExecutor {
  constructor(private readonly db: SQLite.SQLiteDatabase) {}

  async getAllAsync<T>(sql: string, params: readonly unknown[] = []): Promise<T[]> {
    return this.db.getAllAsync<T>(sql, params as SQLite.SQLiteBindValue[]);
  }

  async getFirstAsync<T>(sql: string, params: readonly unknown[] = []): Promise<T | null> {
    return this.db.getFirstAsync<T>(sql, params as SQLite.SQLiteBindValue[]);
  }

  async runAsync(sql: string, params: readonly unknown[] = []): Promise<SqliteRunResult> {
    const result = await this.db.runAsync(sql, params as SQLite.SQLiteBindValue[]);
    return {
      changes: result.changes,
      lastInsertRowId: result.lastInsertRowId,
    };
  }

  async execAsync(sql: string): Promise<void> {
    await this.db.execAsync(sql);
  }

  async closeAsync(): Promise<void> {
    await this.db.closeAsync();
  }
}

async function ensureBundledTransitDbCopied(): Promise<void> {
  const targetVersion = String(Constants.expoConfig?.extra?.dbVersion ?? '1.0.0');
  const sqliteDir = new Directory(Paths.document, 'SQLite');
  if (!sqliteDir.exists) {
    sqliteDir.create({ intermediates: true, idempotent: true });
  }

  const targetDbFile = new File(sqliteDir, TRANSIT_DB_NAME);
  const versionFile = new File(sqliteDir, DB_VERSION_FILENAME);

  let currentVersion = '';
  if (versionFile.exists) {
    currentVersion = await versionFile.text();
  }

  const shouldOverwrite = !targetDbFile.exists || currentVersion.trim() !== targetVersion;
  if (!shouldOverwrite) {
    return;
  }

  const dbAssetModule = require('../../../assets/db/rmr-transit.db') as number;
  await SQLite.importDatabaseFromAssetAsync(TRANSIT_DB_NAME, {
    assetId: dbAssetModule,
    forceOverwrite: true,
  });

  versionFile.write(targetVersion);
}

export async function openExpoTransitExecutor(): Promise<SqliteExecutor> {
  await ensureBundledTransitDbCopied();
  const db = await SQLite.openDatabaseAsync(TRANSIT_DB_NAME);
  return new ExpoSqliteExecutor(db);
}

export async function openExpoUserExecutor(): Promise<SqliteExecutor> {
  const db = await SQLite.openDatabaseAsync(USER_DB_NAME);
  return new ExpoSqliteExecutor(db);
}
