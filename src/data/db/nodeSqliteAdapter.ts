import Database from 'better-sqlite3';

import type { SqliteExecutor, SqliteRunResult } from './sqliteExecutor';

export class NodeSqliteExecutor implements SqliteExecutor {
  private readonly db: Database.Database;

  constructor(dbPath: string, options?: { readonly?: boolean }) {
    this.db = new Database(dbPath, {
      readonly: options?.readonly ?? false,
    });
  }

  async getAllAsync<T>(sql: string, params: readonly unknown[] = []): Promise<T[]> {
    const stmt = this.db.prepare(sql);
    return stmt.all(...params) as T[];
  }

  async getFirstAsync<T>(sql: string, params: readonly unknown[] = []): Promise<T | null> {
    const stmt = this.db.prepare(sql);
    const row = stmt.get(...params) as T | undefined;
    return row ?? null;
  }

  async runAsync(sql: string, params: readonly unknown[] = []): Promise<SqliteRunResult> {
    const stmt = this.db.prepare(sql);
    const info = stmt.run(...params);
    return {
      changes: info.changes,
      lastInsertRowId: Number(info.lastInsertRowid),
    };
  }

  async execAsync(sql: string): Promise<void> {
    this.db.exec(sql);
  }

  async closeAsync(): Promise<void> {
    this.db.close();
  }
}
