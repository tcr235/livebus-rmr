export interface SqliteRunResult {
  changes: number;
  lastInsertRowId: number;
}

export interface SqliteExecutor {
  getAllAsync<T>(sql: string, params?: readonly unknown[]): Promise<T[]>;
  getFirstAsync<T>(sql: string, params?: readonly unknown[]): Promise<T | null>;
  runAsync(sql: string, params?: readonly unknown[]): Promise<SqliteRunResult>;
  execAsync(sql: string): Promise<void>;
  closeAsync?(): Promise<void>;
}
