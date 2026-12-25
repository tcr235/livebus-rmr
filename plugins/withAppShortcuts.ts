import fs from 'node:fs';
import path from 'node:path';
import {
  type AndroidConfig,
  type ConfigPlugin,
  withAndroidManifest,
  withDangerousMod,
} from 'expo/config-plugins';

export const ANDROID_PACKAGE = 'com.livebusrmr.app';
export const SHORTCUTS_META_NAME = 'android.app.shortcuts';
export const SHORTCUTS_META_RESOURCE = '@xml/shortcuts';

type ManifestRoot = AndroidConfig.Manifest.AndroidManifest['manifest'];

interface MetaDataEntry {
  $: { 'android:name': string; 'android:resource'?: string; 'android:value'?: string };
}

interface ShortcutSpec {
  id: string;
  placeKind: 'home' | 'work';
  shortLabel: string;
  longLabel: string;
}

/** Deep links `busaormr:///?action=go&place=…` tratados por `parseWidgetDeepLink`. */
export const APP_SHORTCUTS: readonly ShortcutSpec[] = [
  {
    id: 'go_home',
    placeKind: 'home',
    shortLabel: 'Ir para Casa',
    longLabel: 'Ir para Casa: rota a partir da minha localização',
  },
  {
    id: 'go_work',
    placeKind: 'work',
    shortLabel: 'Ir para o Trabalho',
    longLabel: 'Ir para o Trabalho: rota a partir da minha localização',
  },
];

export function buildShortcutsXml(): string {
  const items = APP_SHORTCUTS.map(
    (s) => `  <shortcut
      android:shortcutId="${s.id}"
      android:enabled="true"
      android:icon="@mipmap/ic_launcher"
      android:shortcutShortLabel="@string/shortcut_${s.id}_short"
      android:shortcutLongLabel="@string/shortcut_${s.id}_long">
    <intent
        android:action="android.intent.action.VIEW"
        android:targetPackage="${ANDROID_PACKAGE}"
        android:targetClass="${ANDROID_PACKAGE}.MainActivity"
        android:data="busaormr:///?action=go&amp;place=${s.placeKind}" />
  </shortcut>`
  ).join('\n');
  return `<?xml version="1.0" encoding="utf-8"?>
<shortcuts xmlns:android="http://schemas.android.com/apk/res/android">
${items}
</shortcuts>
`;
}

export function buildShortcutStringsXml(): string {
  const items = APP_SHORTCUTS.map(
    (s) =>
      `  <string name="shortcut_${s.id}_short">${s.shortLabel}</string>\n  <string name="shortcut_${s.id}_long">${s.longLabel}</string>`
  ).join('\n');
  return `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n${items}\n</resources>\n`;
}

export function configureShortcutsManifest(manifest: ManifestRoot): ManifestRoot {
  const activities = manifest.application?.[0]?.activity ?? [];
  const main =
    activities.find((a) => a.$?.['android:name']?.endsWith('MainActivity')) ?? activities[0];
  if (!main) return manifest;

  // O d.ts do Expo omite `meta-data` em ManifestActivity.
  const activity = main as typeof main & { 'meta-data'?: MetaDataEntry[] };
  const metaData = activity['meta-data'] ?? [];
  const existing = metaData.find((m) => m.$['android:name'] === SHORTCUTS_META_NAME);
  if (existing) {
    existing.$['android:resource'] = SHORTCUTS_META_RESOURCE;
  } else {
    metaData.push({
      $: { 'android:name': SHORTCUTS_META_NAME, 'android:resource': SHORTCUTS_META_RESOURCE },
    });
  }
  activity['meta-data'] = metaData;
  return manifest;
}

/**
 * Config Plugin Expo: Android App Shortcuts estáticos (long-press no ícone) "Ir para Casa" e
 * "Ir para o Trabalho", que abrem o planejador via deep link. Não adiciona permissões nem dependências.
 */
const withAppShortcuts: ConfigPlugin = (config) => {
  const next = withAndroidManifest(config, (mod) => {
    configureShortcutsManifest(mod.modResults.manifest);
    return mod;
  });

  return withDangerousMod(next, [
    'android',
    async (mod) => {
      const resDir = path.join(mod.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res');
      fs.mkdirSync(path.join(resDir, 'xml'), { recursive: true });
      fs.mkdirSync(path.join(resDir, 'values'), { recursive: true });
      fs.writeFileSync(path.join(resDir, 'xml', 'shortcuts.xml'), buildShortcutsXml());
      fs.writeFileSync(
        path.join(resDir, 'values', 'shortcut_strings.xml'),
        buildShortcutStringsXml()
      );
      return mod;
    },
  ]);
};

export default withAppShortcuts;
