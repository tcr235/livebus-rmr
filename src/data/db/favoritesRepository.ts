import { USER_SCHEMA_SQL } from './schema';
import type { SqliteExecutor } from './sqliteExecutor';

export class FavoritesRepository {
  constructor(private readonly db: SqliteExecutor) {}

  async initUserSchema(): Promise<void> {
    await this.db.execAsync(USER_SCHEMA_SQL);
  }

  async getFavoriteStopIds(): Promise<string[]> {
    const rows = await this.db.getAllAsync<{ stop_id: string }>(
      'SELECT stop_id FROM user_favorite_stops ORDER BY created_at DESC'
    );
    return rows.map((r) => r.stop_id);
  }

  async toggleFavoriteStop(stopId: string): Promise<boolean> {
    const existing = await this.db.getFirstAsync<{ stop_id: string }>(
      'SELECT stop_id FROM user_favorite_stops WHERE stop_id = ?',
      [stopId]
    );
    if (existing) {
      await this.db.runAsync('DELETE FROM user_favorite_stops WHERE stop_id = ?', [stopId]);
      return false;
    }
    await this.db.runAsync(
      'INSERT INTO user_favorite_stops (stop_id, created_at) VALUES (?, ?)',
      [stopId, Date.now()]
    );
    return true;
  }

  async getFavoriteRouteIds(): Promise<string[]> {
    const rows = await this.db.getAllAsync<{ route_id: string }>(
      'SELECT route_id FROM user_favorite_routes ORDER BY created_at DESC'
    );
    return rows.map((r) => r.route_id);
  }

  async toggleFavoriteRoute(routeId: string): Promise<boolean> {
    const existing = await this.db.getFirstAsync<{ route_id: string }>(
      'SELECT route_id FROM user_favorite_routes WHERE route_id = ?',
      [routeId]
    );
    if (existing) {
      await this.db.runAsync('DELETE FROM user_favorite_routes WHERE route_id = ?', [routeId]);
      return false;
    }
    await this.db.runAsync(
      'INSERT INTO user_favorite_routes (route_id, created_at) VALUES (?, ?)',
      [routeId, Date.now()]
    );
    return true;
  }

  async getPreference(key: string): Promise<string | null> {
    const row = await this.db.getFirstAsync<{ value: string }>(
      'SELECT value FROM user_preferences WHERE key = ?',
      [key]
    );
    return row?.value ?? null;
  }

  async setPreference(key: string, value: string): Promise<void> {
    await this.db.runAsync(
      'INSERT OR REPLACE INTO user_preferences (key, value) VALUES (?, ?)',
      [key, value]
    );
  }
}
