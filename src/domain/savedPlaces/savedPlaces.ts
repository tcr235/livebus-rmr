import type { RouteEndpoint } from '@/domain/routing/types';

export const MAX_SAVED_PLACES = 5;
export const MAX_SAVED_PLACE_NAME_LENGTH = 32;

export type SavedPlaceKind = 'home' | 'work' | 'school' | 'other';

/** Tipos com atalho Android / botão dedicado (no máximo um lugar de cada). */
export type ShortcutPlaceKind = Extract<SavedPlaceKind, 'home' | 'work'>;

export const SAVED_PLACE_KINDS: readonly SavedPlaceKind[] = ['home', 'work', 'school', 'other'];

export const SAVED_PLACE_KIND_LABELS: Record<SavedPlaceKind, string> = {
  home: 'Casa',
  work: 'Trabalho',
  school: 'Faculdade',
  other: 'Outro',
};

export interface SavedPlace {
  id: number;
  name: string;
  kind: SavedPlaceKind;
  address: string | null;
  lat: number;
  lon: number;
  createdAt: number;
}

export interface SavedPlaceInput {
  name: string;
  kind: SavedPlaceKind;
  address?: string | null;
  lat: number;
  lon: number;
}

export type SavedPlaceError =
  | 'invalid_name'
  | 'invalid_coords'
  | 'limit_reached'
  | 'duplicate_name'
  | 'duplicate_kind';

export type SavedPlaceResult =
  | { ok: true; place: SavedPlace }
  | { ok: false; error: SavedPlaceError };

export const SAVED_PLACE_ERROR_MESSAGES: Record<SavedPlaceError, string> = {
  invalid_name: 'Informe um nome para o lugar.',
  invalid_coords: 'Escolha um endereço, sua localização ou o centro do mapa.',
  limit_reached: `Você já tem ${MAX_SAVED_PLACES} lugares salvos. Remova um para adicionar outro.`,
  duplicate_name: 'Já existe um lugar salvo com esse nome.',
  duplicate_kind: 'Já existe um lugar salvo desse tipo (Casa/Trabalho).',
};

export function normalizeSavedPlaceName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

/** Chave canônica para comparar nomes (sem acento, sem caixa). */
export function savedPlaceNameKey(name: string): string {
  return normalizeSavedPlaceName(name)
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();
}

function isValidCoord(lat: number, lon: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lon) <= 180 &&
    !(lat === 0 && lon === 0)
  );
}

/**
 * Valida criação (`editingId` ausente) ou edição de um lugar salvo.
 * Retorna o primeiro erro de regra de negócio ou `null` quando válido.
 */
export function validateSavedPlaceInput(
  input: SavedPlaceInput,
  existing: readonly SavedPlace[],
  editingId?: number
): SavedPlaceError | null {
  const name = normalizeSavedPlaceName(input.name);
  if (name.length === 0 || name.length > MAX_SAVED_PLACE_NAME_LENGTH) return 'invalid_name';
  if (!isValidCoord(input.lat, input.lon)) return 'invalid_coords';

  const others = existing.filter((p) => p.id !== editingId);
  if (editingId === undefined && others.length >= MAX_SAVED_PLACES) return 'limit_reached';

  const key = savedPlaceNameKey(name);
  if (others.some((p) => savedPlaceNameKey(p.name) === key)) return 'duplicate_name';
  if (
    (input.kind === 'home' || input.kind === 'work') &&
    others.some((p) => p.kind === input.kind)
  ) {
    return 'duplicate_kind';
  }
  return null;
}

const KIND_ORDER: Record<SavedPlaceKind, number> = { home: 0, work: 1, school: 2, other: 3 };

/** Casa, Trabalho, Faculdade e depois os demais (por criação). */
export function sortSavedPlaces(places: readonly SavedPlace[]): SavedPlace[] {
  return [...places].sort(
    (a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.createdAt - b.createdAt || a.id - b.id
  );
}

export function findSavedPlaceByKind(
  places: readonly SavedPlace[],
  kind: SavedPlaceKind
): SavedPlace | null {
  return places.find((p) => p.kind === kind) ?? null;
}

export function savedPlaceToEndpoint(place: SavedPlace): RouteEndpoint {
  return {
    label: place.name,
    subtitle: place.address ?? undefined,
    lat: place.lat,
    lon: place.lon,
  };
}
