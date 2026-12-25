import Database from 'better-sqlite3';

import type { SqliteExecutor, SqliteRunResult } from './sqliteExecutor';

export class NodeSqliteExecutor implements SqliteExecutor {
  private readonly db: Database.Database;
  private readonly stmtCache = new Map<string, Database.Statement>();

  constructor(dbPath: string, options?: { readonly?: boolean }) {
    this.db = new Database(dbPath, {
      readonly: options?.readonly ?? false,
    });
  }

  private prepareCached(sql: string): Database.Statement {
    let stmt = this.stmtCache.get(sql);
    if (!stmt) {
      if (this.stmtCache.size >= 256) {
        this.stmtCache.clear();
      }
      stmt = this.db.prepare(sql);
      this.stmtCache.set(sql, stmt);
    }
    return stmt;
  }

  async getAllAsync<T>(sql: string, params: readonly unknown[] = []): Promise<T[]> {
    const stmt = this.prepareCached(sql);
    return stmt.all(...params) as T[];
  }

  async getFirstAsync<T>(sql: string, params: readonly unknown[] = []): Promise<T | null> {
    const stmt = this.prepareCached(sql);
    const row = stmt.get(...params) as T | undefined;
    return row ?? null;
  }

  async runAsync(sql: string, params: readonly unknown[] = []): Promise<SqliteRunResult> {
    const stmt = this.prepareCached(sql);
    const info = stmt.run(...params);
    return {
      changes: info.changes,
      lastInsertRowId: Number(info.lastInsertRowid),
    };
  }

  async execAsync(sql: string): Promise<void> {
    this.stmtCache.clear();
    this.db.exec(sql);
    this.stmtCache.clear();
  }

  async closeAsync(): Promise<void> {
    this.stmtCache.clear();
    this.db.close();
  }
}
