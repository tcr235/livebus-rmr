import fs from 'node:fs';
import path from 'node:path';
import {
  type AndroidConfig,
  type ConfigPlugin,
  withAndroidManifest,
  withAppBuildGradle,
  withDangerousMod,
  withGradleProperties,
} from 'expo/config-plugins';

export const PROGUARD_BLOCK_START = '# >>> BUSAO-RMR-HARDENING-START';
export const PROGUARD_BLOCK_END = '# <<< BUSAO-RMR-HARDENING-END';

/**
 * Permissões removidas apenas do src/main/AndroidManifest.xml (sem tools:node="remove").
 * `android/app/src/debug/AndroidManifest.xml` já declara SYSTEM_ALERT_WINDOW para builds debug/dev-client.
 */
export const STRIPPED_RELEASE_MANIFEST_PERMISSIONS = [
  'android.permission.SYSTEM_ALERT_WINDOW',
] as const;

export interface AndroidHardeningOptions {
  enableMinify: boolean;
  enableShrinkResources: boolean;
  isProduction: boolean;
}

export type AndroidManifestRoot =
  AndroidConfig.Manifest.AndroidManifest['manifest'];

export function resolveHardeningOptions(
  env: Record<string, string | undefined> = process.env
): AndroidHardeningOptions {
  const isProduction =
    env.EAS_BUILD_PROFILE === 'production' || env.APP_VARIANT === 'production';
  const enableMinify = env.ANDROID_ENABLE_MINIFY !== 'false';
  // Invariante AGP: shrinkResources exige minifyEnabled=true
  const enableShrinkResources =
    enableMinify && env.ANDROID_ENABLE_SHRINK_RESOURCES !== 'false';

  return {
    enableMinify,
    enableShrinkResources,
    isProduction,
  };
}

export function hardenAndroidManifest(
  manifest: AndroidManifestRoot
): AndroidManifestRoot {
  manifest.$ = {
    ...manifest.$,
    'xmlns:tools': manifest.$['xmlns:tools'] ?? 'http://schemas.android.com/tools',
  };

  if (Array.isArray(manifest['uses-permission'])) {
    const strippedSet = new Set<string>(STRIPPED_RELEASE_MANIFEST_PERMISSIONS);
    manifest['uses-permission'] = manifest['uses-permission'].filter((perm) => {
      const name = perm.$?.['android:name'];
      return !name || !strippedSet.has(name);
    });
  }

  const app = manifest.application?.[0];
  if (app) {
    app.$ = {
      ...app.$,
      'android:allowBackup': 'false',
      'android:usesCleartextTraffic': 'false',
    };
  }

  return manifest;
}

function upsertGradleProperty(
  props: AndroidConfig.Properties.PropertiesItem[],
  key: string,
  value: string
): void {
  const existing = props.find(
    (item): item is Extract<AndroidConfig.Properties.PropertiesItem, { type: 'property' }> =>
      item.type === 'property' && item.key === key
  );

  if (existing) {
    existing.value = value;
  } else {
    props.push({ type: 'property', key, value });
  }
}

export function hardenGradleProperties(
  props: AndroidConfig.Properties.PropertiesItem[],
  options?: Partial<AndroidHardeningOptions>
): AndroidConfig.Properties.PropertiesItem[] {
  const defaults = resolveHardeningOptions();
  const enableMinify = options?.enableMinify ?? defaults.enableMinify;
  const rawShrink =
    options?.enableShrinkResources ?? defaults.enableShrinkResources;
  const effectiveShrinkResources = enableMinify && rawShrink;
  const isProduction = options?.isProduction ?? defaults.isProduction;

  const next = props.map((item) => ({ ...item }));

  upsertGradleProperty(
    next,
    'android.enableMinifyInReleaseBuilds',
    String(enableMinify)
  );
  upsertGradleProperty(
    next,
    'android.enableShrinkResourcesInReleaseBuilds',
    String(effectiveShrinkResources)
  );
  upsertGradleProperty(next, 'android.enablePngCrunchInReleaseBuilds', 'true');
  upsertGradleProperty(next, 'hermesEnabled', 'true');
  upsertGradleProperty(
    next,
    'EX_DEV_CLIENT_NETWORK_INSPECTOR',
    isProduction ? 'false' : 'true'
  );

  return next;
}

export function hardenAppBuildGradle(contents: string): string {
  let next = contents;

  // Protege shrinkResources quando -Pandroid.enableMinifyInReleaseBuilds=false é passado (ex.: build local Gradle)
  const unguardedShrink = /shrinkResources\s+enableShrinkResources\.toBoolean\(\)/;
  if (
    unguardedShrink.test(next) &&
    !next.includes('enableMinifyInReleaseBuilds && enableShrinkResources.toBoolean()')
  ) {
    next = next.replace(
      unguardedShrink,
      'shrinkResources (enableMinifyInReleaseBuilds && enableShrinkResources.toBoolean())'
    );
  }

  // Símbolos nativos para relatórios de crash de .aab no Google Play Console
  if (!next.includes('debugSymbolLevel')) {
    const ndkSnippet = `\n            ndk {\n                debugSymbolLevel = 'SYMBOL_TABLE'\n            }`;
    const releaseCrunchPattern = /(crunchPngs\s+enablePngCrunchInRelease\.toBoolean\(\))/;
    const releaseProguardPattern = /(proguardFiles\s+getDefaultProguardFile\("proguard-android-optimize\.txt"\),\s*"proguard-rules\.pro")/;

    if (releaseCrunchPattern.test(next)) {
      next = next.replace(releaseCrunchPattern, `$1${ndkSnippet}`);
    } else if (releaseProguardPattern.test(next)) {
      next = next.replace(releaseProguardPattern, `$1${ndkSnippet}`);
    }
  }

  return next;
}

const PROGUARD_RULES_BLOCK = [
  PROGUARD_BLOCK_START,
  '# Live Tracking Foreground Service & PiP (Android 16+ ProgressStyle via reflection)',
  '-keep class com.livebusrmr.app.livetracking.** { *; }',
  '-dontwarn android.app.Notification$ProgressStyle',
  '',
  '# Home Screen App Widget (Favoritos Offline + WorkManager)',
  '-keep class com.livebusrmr.app.widget.** { *; }',
  '',
  '# MapLibre React Native & SDK nativo',
  '-keep class org.maplibre.reactnative.** { *; }',
  '-keep class org.maplibre.android.** { *; }',
  '-dontwarn org.maplibre.**',
  '',
  '# Expo SQLite',
  '-keep class expo.modules.sqlite.** { *; }',
  '',
  '# Remove logs verbosos/debug em builds release (preserva w/e)',
  '-assumenosideeffects class android.util.Log {',
  '    public static boolean isLoggable(java.lang.String, int);',
  '    public static int v(...);',
  '    public static int d(...);',
  '}',
  PROGUARD_BLOCK_END,
].join('\n');

export function hardenProguardRules(contents: string): string {
  const startIdx = contents.indexOf(PROGUARD_BLOCK_START);
  const endIdx = contents.indexOf(PROGUARD_BLOCK_END);

  if (startIdx !== -1 && endIdx !== -1 && endIdx >= startIdx) {
    const before = contents.slice(0, startIdx);
    const after = contents.slice(endIdx + PROGUARD_BLOCK_END.length);
    return `${before}${PROGUARD_RULES_BLOCK}${after}`;
  }

  const trimmed = contents.trimEnd();
  if (!trimmed) {
    return `${PROGUARD_RULES_BLOCK}\n`;
  }
  return `${trimmed}\n\n${PROGUARD_RULES_BLOCK}\n`;
}

/**
 * Config Plugin Expo de hardening para builds Android (preview APK e production AAB).
 * Mantém compatibilidade com `debug`/`development` (cleartext e SYSTEM_ALERT_WINDOW em src/debug)
 * e com builds locais Gradle usando `-Pandroid.enableMinifyInReleaseBuilds=false`.
 */
const withAndroidHardening: ConfigPlugin = (config) => {
  let next = withAndroidManifest(config, (mod) => {
    hardenAndroidManifest(mod.modResults.manifest);
    return mod;
  });

  next = withGradleProperties(next, (mod) => {
    mod.modResults = hardenGradleProperties(mod.modResults);
    return mod;
  });

  next = withAppBuildGradle(next, (mod) => {
    if (mod.modResults.language === 'groovy') {
      mod.modResults.contents = hardenAppBuildGradle(mod.modResults.contents);
    }
    return mod;
  });

  next = withDangerousMod(next, [
    'android',
    async (mod) => {
      const proguardPath = path.join(
        mod.modRequest.platformProjectRoot,
        'app',
        'proguard-rules.pro'
      );
      const existing = fs.existsSync(proguardPath)
        ? fs.readFileSync(proguardPath, 'utf8')
        : '';
      const updated = hardenProguardRules(existing);
      fs.mkdirSync(path.dirname(proguardPath), { recursive: true });
      fs.writeFileSync(proguardPath, updated, 'utf8');
      return mod;
    },
  ]);

  return next;
};

export default withAndroidHardening;
