import { NodeSqliteExecutor } from '@/data/db/nodeSqliteAdapter';
import { SavedPlacesRepository } from '@/data/db/savedPlacesRepository';
import {
  MAX_SAVED_PLACES,
  type SavedPlaceInput,
  savedPlaceNameKey,
  savedPlaceToEndpoint,
  sortSavedPlaces,
  validateSavedPlaceInput,
} from '@/domain/savedPlaces/savedPlaces';
import { buildSavedPlaceDeepLink, parseWidgetDeepLink } from '@/domain/widget/deepLinks';
import { useSavedPlacesStore } from '@/store/savedPlacesStore';

import {
  APP_SHORTCUTS,
  buildShortcutsXml,
  buildShortcutStringsXml,
  configureShortcutsManifest,
  SHORTCUTS_META_NAME,
} from '../../plugins/withAppShortcuts';

const home: SavedPlaceInput = { name: 'Casa', kind: 'home', address: 'Rua A', lat: -8.05, lon: -34.9 };

describe('lugares salvos: store (CRUD, limite, nome duplicado)', () => {
  let executor: NodeSqliteExecutor;
  let repo: SavedPlacesRepository;

  beforeEach(async () => {
    executor = new NodeSqliteExecutor(':memory:');
    repo = new SavedPlacesRepository(executor);
    useSavedPlacesStore.getState().reset();
    await useSavedPlacesStore.getState().loadPlaces(repo);
  });

  afterEach(async () => {
    await executor.closeAsync();
  });

  it('adiciona, edita e remove com Casa/Trabalho ordenados primeiro', async () => {
    const s = useSavedPlacesStore.getState();
    expect((await s.addPlace(repo, { name: 'Academia', kind: 'other', lat: -8.06, lon: -34.88 })).ok).toBe(true);
    const added = await s.addPlace(repo, home);
    expect(added.ok).toBe(true);
    expect(useSavedPlacesStore.getState().places.map((p) => p.name)).toEqual(['Casa', 'Academia']);

    const id = useSavedPlacesStore.getState().places[0]!.id;
    const edited = await s.updatePlace(repo, id, { ...home, name: 'Minha casa', lat: -8.07 });
    expect(edited.ok).toBe(true);
    expect(useSavedPlacesStore.getState().places[0]).toMatchObject({ name: 'Minha casa', lat: -8.07 });

    await s.removePlace(repo, id);
    expect(useSavedPlacesStore.getState().places.map((p) => p.name)).toEqual(['Academia']);
    expect(await repo.listPlaces()).toHaveLength(1);
  });

  it('limita a 5 lugares', async () => {
    const s = useSavedPlacesStore.getState();
    for (let i = 0; i < MAX_SAVED_PLACES; i += 1) {
      const r = await s.addPlace(repo, { name: `Lugar ${i}`, kind: 'other', lat: -8.0 - i / 100, lon: -34.9 });
      expect(r.ok).toBe(true);
    }
    const sixth = await s.addPlace(repo, { name: 'Sexto', kind: 'other', lat: -8.2, lon: -34.9 });
    expect(sixth).toEqual({ ok: false, error: 'limit_reached' });
    expect(await repo.listPlaces()).toHaveLength(MAX_SAVED_PLACES);
  });

  it('rejeita nome duplicado (sem acento/caixa) e Casa/Trabalho repetidos, mas permite renomear a si mesmo', async () => {
    const s = useSavedPlacesStore.getState();
    await s.addPlace(repo, { name: 'Faculdade', kind: 'school', lat: -8.05, lon: -34.95 });
    expect(await s.addPlace(repo, { name: '  faculdade ', kind: 'other', lat: -8.0, lon: -34.9 })).toEqual({
      ok: false,
      error: 'duplicate_name',
    });
    await s.addPlace(repo, home);
    expect(await s.addPlace(repo, { ...home, name: 'Apê' })).toEqual({ ok: false, error: 'duplicate_kind' });

    const school = useSavedPlacesStore.getState().places.find((p) => p.kind === 'school')!;
    const same = await s.updatePlace(repo, school.id, { name: 'FACULDADE', kind: 'school', lat: -8.05, lon: -34.95 });
    expect(same.ok).toBe(true);
  });

  it('valida nome vazio e coordenadas inválidas', () => {
    expect(validateSavedPlaceInput({ ...home, name: '   ' }, [])).toBe('invalid_name');
    expect(validateSavedPlaceInput({ ...home, lat: Number.NaN }, [])).toBe('invalid_coords');
    expect(validateSavedPlaceInput(home, [])).toBeNull();
    expect(savedPlaceNameKey('  Faculdade  ')).toBe(savedPlaceNameKey('faculdade'));
  });

  it('converte para RouteEndpoint e ordena por tipo', () => {
    const place = { id: 1, name: 'Casa', kind: 'home' as const, address: null, lat: -8.05, lon: -34.9, createdAt: 1 };
    expect(savedPlaceToEndpoint(place)).toEqual({ label: 'Casa', subtitle: undefined, lat: -8.05, lon: -34.9 });
    const other = { ...place, id: 2, kind: 'other' as const, createdAt: 0 };
    expect(sortSavedPlaces([other, place]).map((p) => p.id)).toEqual([1, 2]);
  });
});

describe('deep links e atalhos Android', () => {
  it('constrói e interpreta busaormr:///?action=go&place=home|work', () => {
    expect(buildSavedPlaceDeepLink('home')).toBe('busaormr:///?action=go&place=home');
    expect(parseWidgetDeepLink('busaormr:///?action=go&place=home')).toEqual({ kind: 'saved-place', placeKind: 'home' });
    expect(parseWidgetDeepLink('busaormr:///?action=go&place=work')).toEqual({ kind: 'saved-place', placeKind: 'work' });
    expect(parseWidgetDeepLink('busaormr:///?action=go&place=other')).toBeNull();
    expect(parseWidgetDeepLink('busaormr:///?action=go')).toBeNull();
  });

  it('shortcuts.xml usa os mesmos deep links que o app interpreta', () => {
    const xml = buildShortcutsXml();
    expect(xml).toContain('android:shortcutId="go_home"');
    expect(xml).toContain('android:shortcutId="go_work"');
    for (const spec of APP_SHORTCUTS) {
      const data = new RegExp(`android:data="([^"]*place=${spec.placeKind})"`).exec(xml)?.[1];
      expect(data?.replace(/&amp;/g, '&')).toBe(buildSavedPlaceDeepLink(spec.placeKind));
    }
    const strings = buildShortcutStringsXml();
    expect(strings).toContain('Ir para Casa');
    expect(strings).toContain('Ir para o Trabalho');
  });

  it('registra meta-data de shortcuts na MainActivity de forma idempotente', () => {
    const manifest = {
      $: { 'xmlns:android': 'http://schemas.android.com/apk/res/android' },
      application: [{ $: { 'android:name': '.MainApplication' }, activity: [{ $: { 'android:name': '.MainActivity' } }] }],
    } as unknown as Parameters<typeof configureShortcutsManifest>[0];
    configureShortcutsManifest(manifest);
    const first = JSON.stringify(manifest);
    configureShortcutsManifest(manifest);
    expect(JSON.stringify(manifest)).toBe(first);
    expect(first).toContain(SHORTCUTS_META_NAME);
    expect(first).toContain('@xml/shortcuts');
  });
});
