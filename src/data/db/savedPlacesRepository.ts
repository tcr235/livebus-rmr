import {
  normalizeSavedPlaceName,
  type SavedPlace,
  type SavedPlaceInput,
  type SavedPlaceKind,
  savedPlaceNameKey,
} from '@/domain/savedPlaces/savedPlaces';

import { USER_SCHEMA_SQL } from './schema';
import type { SqliteExecutor } from './sqliteExecutor';

interface SavedPlaceRow {
  id: number;
  name: string;
  kind: SavedPlaceKind;
  address: string | null;
  lat: number;
  lon: number;
  created_at: number;
}

const SELECT_COLUMNS = 'id, name, kind, address, lat, lon, created_at';

function mapRow(row: SavedPlaceRow): SavedPlace {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    address: row.address,
    lat: row.lat,
    lon: row.lon,
    createdAt: row.created_at,
  };
}

/** Persistência de lugares salvos (endereços de origem/destino) em `rmr-user.db`. */
export class SavedPlacesRepository {
  constructor(private readonly db: SqliteExecutor) {}

  async initUserSchema(): Promise<void> {
    await this.db.execAsync(USER_SCHEMA_SQL);
  }

  async listPlaces(): Promise<SavedPlace[]> {
    const rows = await this.db.getAllAsync<SavedPlaceRow>(
      `SELECT ${SELECT_COLUMNS} FROM user_saved_places ORDER BY created_at ASC, id ASC`
    );
    return rows.map(mapRow);
  }

  async getPlaceByKind(kind: SavedPlaceKind): Promise<SavedPlace | null> {
    const row = await this.db.getFirstAsync<SavedPlaceRow>(
      `SELECT ${SELECT_COLUMNS} FROM user_saved_places WHERE kind = ? ORDER BY created_at ASC, id ASC LIMIT 1`,
      [kind]
    );
    return row ? mapRow(row) : null;
  }

  async insertPlace(input: SavedPlaceInput, now: number = Date.now()): Promise<SavedPlace> {
    const name = normalizeSavedPlaceName(input.name);
    const result = await this.db.runAsync(
      'INSERT INTO user_saved_places (name, name_key, kind, address, lat, lon, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [name, savedPlaceNameKey(name), input.kind, input.address ?? null, input.lat, input.lon, now]
    );
    return {
      id: result.lastInsertRowId,
      name,
      kind: input.kind,
      address: input.address ?? null,
      lat: input.lat,
      lon: input.lon,
      createdAt: now,
    };
  }

  async updatePlace(id: number, input: SavedPlaceInput): Promise<SavedPlace | null> {
    const name = normalizeSavedPlaceName(input.name);
    await this.db.runAsync(
      'UPDATE user_saved_places SET name = ?, name_key = ?, kind = ?, address = ?, lat = ?, lon = ? WHERE id = ?',
      [name, savedPlaceNameKey(name), input.kind, input.address ?? null, input.lat, input.lon, id]
    );
    const row = await this.db.getFirstAsync<SavedPlaceRow>(
      `SELECT ${SELECT_COLUMNS} FROM user_saved_places WHERE id = ?`,
      [id]
    );
    return row ? mapRow(row) : null;
  }

  async deletePlace(id: number): Promise<void> {
    await this.db.runAsync('DELETE FROM user_saved_places WHERE id = ?', [id]);
  }
}
