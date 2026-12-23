import fs from 'node:fs';
import path from 'node:path';
import type { ConfigContext } from 'expo/config';
import type { AndroidConfig } from 'expo/config-plugins';
import createAppConfig from '../../app.config';
import withAndroidHardening, {
  type AndroidManifestRoot,
  PROGUARD_BLOCK_END,
  PROGUARD_BLOCK_START,
  hardenAndroidManifest,
  hardenAppBuildGradle,
  hardenGradleProperties,
  hardenProguardRules,
  resolveHardeningOptions,
} from '../../plugins/withAndroidHardening';

const ROOT_DIR = path.resolve(__dirname, '..', '..');

interface EasJsonShape {
  cli?: {
    version?: string;
    appVersionSource?: string;
  };
  build?: {
    development?: {
      developmentClient?: boolean;
      distribution?: string;
      gradleCommand?: string;
      android?: { buildType?: string };
      env?: Record<string, string>;
    };
    preview?: {
      distribution?: string;
      gradleCommand?: string;
      android?: { buildType?: string };
      env?: Record<string, string>;
    };
    production?: {
      distribution?: string;
      autoIncrement?: boolean;
      gradleCommand?: string;
      android?: { buildType?: string };
      env?: Record<string, string>;
    };
  };
  submit?: {
    production?: {
      android?: {
        track?: string;
        releaseStatus?: string;
      };
    };
  };
}

describe('Configuração de build Android e hardening (T04)', () => {
  describe('eas.json', () => {
    const easRaw = fs.readFileSync(path.join(ROOT_DIR, 'eas.json'), 'utf8');
    const eas = JSON.parse(easRaw) as EasJsonShape;

    it('mantém cli.appVersionSource remoto e versão mínima configurada', () => {
      expect(eas.cli?.appVersionSource).toBe('remote');
      expect(eas.cli?.version).toBeTruthy();
    });

    it('preserva perfis development e preview gerando APK interno', () => {
      expect(eas.build?.development?.developmentClient).toBe(true);
      expect(eas.build?.development?.distribution).toBe('internal');
      expect(eas.build?.development?.android?.buildType).toBe('apk');

      expect(eas.build?.preview?.distribution).toBe('internal');
      expect(eas.build?.preview?.android?.buildType).toBe('apk');
      expect(eas.build?.preview?.gradleCommand).toBeUndefined();
    });

    it('configura perfil production gerando app-bundle (.aab) com hardening e autoIncrement', () => {
      const prod = eas.build?.production;
      expect(prod?.distribution).toBe('store');
      expect(prod?.autoIncrement).toBe(true);
      expect(prod?.android?.buildType).toBe('app-bundle');
      expect(prod?.gradleCommand).toBeUndefined();
      expect(prod?.env?.APP_VARIANT).toBe('production');
      expect(prod?.env?.ANDROID_ENABLE_MINIFY).toBe('true');
      expect(prod?.env?.ANDROID_ENABLE_SHRINK_RESOURCES).toBe('true');
    });

    it('define defaults seguros em submit.production sem segredos ou keystores hardcoded', () => {
      expect(eas.submit?.production?.android?.track).toBe('internal');
      expect(eas.submit?.production?.android?.releaseStatus).toBe('draft');
      expect(easRaw).not.toMatch(/api[_-]?key|secret|token|password|keystore|\.jks|serviceAccountKeyPath/i);
    });
  });

  describe('app.config.ts', () => {
    const config = createAppConfig({
      config: {},
      projectRoot: ROOT_DIR,
      staticConfigPath: null,
      packageJsonPath: path.join(ROOT_DIR, 'package.json'),
    } as ConfigContext);

    it('mantém identificador, dbVersion e desativa allowBackup no Android', () => {
      expect(config.android?.package).toBe('com.livebusrmr.app');
      expect(config.android?.allowBackup).toBe(false);
      expect(config.extra?.dbVersion).toBe('2.0.0');
    });

    it('mantém apenas permissões mínimas e bloqueia permissões desnecessárias', () => {
      expect(config.android?.permissions).toEqual([
        'ACCESS_FINE_LOCATION',
        'ACCESS_COARSE_LOCATION',
        'POST_NOTIFICATIONS',
        'FOREGROUND_SERVICE',
        'FOREGROUND_SERVICE_DATA_SYNC',
      ]);
      expect(config.android?.permissions).not.toContain('ACCESS_BACKGROUND_LOCATION');

      expect(config.android?.blockedPermissions).toEqual(
        expect.arrayContaining([
          'android.permission.ACCESS_BACKGROUND_LOCATION',
          'android.permission.READ_EXTERNAL_STORAGE',
          'android.permission.WRITE_EXTERNAL_STORAGE',
          'android.permission.RECORD_AUDIO',
          'android.permission.CAMERA',
        ])
      );
      expect(config.android?.blockedPermissions).not.toContain(
        'android.permission.SYSTEM_ALERT_WINDOW'
      );
    });

    it('registra plugins nativos de live tracking e hardening Android', () => {
      expect(config.plugins).toContain('./plugins/withLiveBusTracking');
      expect(config.plugins).toContain('./plugins/withAndroidHardening');
    });
  });

  describe('plugins/withAndroidHardening', () => {
    it('resolveHardeningOptions aplica defaults seguros e mantém invariante AGP', () => {
      expect(resolveHardeningOptions({})).toEqual({
        enableMinify: true,
        enableShrinkResources: true,
        isProduction: false,
      });

      expect(
        resolveHardeningOptions({ EAS_BUILD_PROFILE: 'production' })
      ).toEqual({
        enableMinify: true,
        enableShrinkResources: true,
        isProduction: true,
      });

      expect(
        resolveHardeningOptions({
          APP_VARIANT: 'production',
          ANDROID_ENABLE_MINIFY: 'false',
          ANDROID_ENABLE_SHRINK_RESOURCES: 'true',
        })
      ).toEqual({
        enableMinify: false,
        enableShrinkResources: false,
        isProduction: true,
      });
    });

    it('hardenAndroidManifest desativa allowBackup/cleartext, garante xmlns:tools e remove SYSTEM_ALERT_WINDOW de forma idempotente', () => {
      const root: AndroidManifestRoot = {
        $: { 'xmlns:android': 'http://schemas.android.com/apk/res/android' },
        queries: [],
        'uses-permission': [
          { $: { 'android:name': 'android.permission.INTERNET' } },
          { $: { 'android:name': 'android.permission.SYSTEM_ALERT_WINDOW' } },
          { $: { 'android:name': 'android.permission.ACCESS_FINE_LOCATION' } },
        ],
        application: [
          {
            $: {
              'android:name': '.MainApplication',
              'android:allowBackup': 'true',
            },
          },
        ],
      };

      hardenAndroidManifest(root);
      const snapshotAfterFirst = JSON.stringify(root);

      expect(root.$['xmlns:tools']).toBe('http://schemas.android.com/tools');
      expect(root['uses-permission']?.map((p) => p.$['android:name'])).toEqual([
        'android.permission.INTERNET',
        'android.permission.ACCESS_FINE_LOCATION',
      ]);
      expect(root.application?.[0]?.$['android:allowBackup']).toBe('false');
      expect(root.application?.[0]?.$['android:usesCleartextTraffic']).toBe('false');

      hardenAndroidManifest(root);
      expect(JSON.stringify(root)).toBe(snapshotAfterFirst);
    });

    it('hardenGradleProperties faz upsert idempotente e respeita modo produção e invariante minify/shrink', () => {
      const initial: AndroidConfig.Properties.PropertiesItem[] = [
        { type: 'comment', value: 'header' },
        { type: 'property', key: 'android.enableMinifyInReleaseBuilds', value: 'false' },
        { type: 'property', key: 'EX_DEV_CLIENT_NETWORK_INSPECTOR', value: 'true' },
      ];

      const prodProps = hardenGradleProperties(initial, {
        enableMinify: true,
        enableShrinkResources: true,
        isProduction: true,
      });

      const getVal = (list: AndroidConfig.Properties.PropertiesItem[], key: string) =>
        list.find((item) => item.type === 'property' && item.key === key && item.value) as
          | { type: 'property'; key: string; value: string }
          | undefined;

      expect(getVal(prodProps, 'android.enableMinifyInReleaseBuilds')?.value).toBe('true');
      expect(getVal(prodProps, 'android.enableShrinkResourcesInReleaseBuilds')?.value).toBe('true');
      expect(getVal(prodProps, 'android.enablePngCrunchInReleaseBuilds')?.value).toBe('true');
      expect(getVal(prodProps, 'hermesEnabled')?.value).toBe('true');
      expect(getVal(prodProps, 'EX_DEV_CLIENT_NETWORK_INSPECTOR')?.value).toBe('false');
      expect(
        prodProps.filter(
          (i) => i.type === 'property' && i.key === 'EX_DEV_CLIENT_NETWORK_INSPECTOR'
        )
      ).toHaveLength(1);

      // Idempotência
      expect(
        hardenGradleProperties(prodProps, {
          enableMinify: true,
          enableShrinkResources: true,
          isProduction: true,
        })
      ).toEqual(prodProps);

      // Desabilitar minify força shrinkResources=false e mantém inspector em preview/dev
      const previewNoMinify = hardenGradleProperties(initial, {
        enableMinify: false,
        enableShrinkResources: true,
        isProduction: false,
      });
      expect(getVal(previewNoMinify, 'android.enableMinifyInReleaseBuilds')?.value).toBe('false');
      expect(
        getVal(previewNoMinify, 'android.enableShrinkResourcesInReleaseBuilds')?.value
      ).toBe('false');
      expect(getVal(previewNoMinify, 'EX_DEV_CLIENT_NETWORK_INSPECTOR')?.value).toBe('true');
    });

    it('hardenAppBuildGradle protege shrinkResources e adiciona debugSymbolLevel de forma idempotente', () => {
      const sampleGradle = `
        buildTypes {
            release {
                signingConfig signingConfigs.debug
                def enableShrinkResources = findProperty('android.enableShrinkResourcesInReleaseBuilds') ?: 'false'
                shrinkResources enableShrinkResources.toBoolean()
                minifyEnabled enableMinifyInReleaseBuilds
                proguardFiles getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro"
                def enablePngCrunchInRelease = findProperty('android.enablePngCrunchInReleaseBuilds') ?: 'true'
                crunchPngs enablePngCrunchInRelease.toBoolean()
            }
        }
      `;

      const once = hardenAppBuildGradle(sampleGradle);
      expect(once).toContain(
        'shrinkResources (enableMinifyInReleaseBuilds && enableShrinkResources.toBoolean())'
      );
      expect(once).toContain("debugSymbolLevel = 'SYMBOL_TABLE'");

      const twice = hardenAppBuildGradle(once);
      expect(twice).toBe(once);
    });

    it('hardenProguardRules adiciona e atualiza bloco gerenciado sem duplicar e preservando Log.w/Log.e', () => {
      const initialRules = '-keep class com.swmansion.reanimated.** { *; }\n';
      const once = hardenProguardRules(initialRules);

      expect(once).toContain(PROGUARD_BLOCK_START);
      expect(once).toContain(PROGUARD_BLOCK_END);
      expect(once).toContain('-keep class com.livebusrmr.app.livetracking.** { *; }');
      expect(once).toContain('-dontwarn android.app.Notification$ProgressStyle');
      expect(once).toContain('-keep class org.maplibre.reactnative.** { *; }');
      expect(once).toContain('-keep class org.maplibre.android.** { *; }');
      expect(once).toContain('-dontwarn org.maplibre.**');
      expect(once).toContain('-keep class expo.modules.sqlite.** { *; }');
      expect(once).toContain('public static int v(...);');
      expect(once).toContain('public static int d(...);');
      expect(once).not.toContain('public static int e(...);');
      expect(once).not.toContain('public static int w(...);');

      const twice = hardenProguardRules(once);
      expect(twice).toBe(once);

      const outdated = `${initialRules}\n${PROGUARD_BLOCK_START}\n# regra antiga\n${PROGUARD_BLOCK_END}\n`;
      const replaced = hardenProguardRules(outdated);
      expect(replaced).not.toContain('# regra antiga');
      expect(replaced).toContain('-keep class com.livebusrmr.app.livetracking.** { *; }');
    });

    it('withAndroidHardening registra mods Android de manifest, gradleProperties, appBuildGradle e proguard', () => {
      const config = withAndroidHardening({
        name: 'Busão RMR',
        slug: 'busao-rmr',
      }) as { mods?: { android?: Record<string, unknown> } };

      const androidMods = config.mods?.android;
      expect(androidMods?.manifest).toBeDefined();
      expect(androidMods?.gradleProperties).toBeDefined();
      expect(androidMods?.appBuildGradle).toBeDefined();
      expect(androidMods?.dangerous).toBeDefined();
    });
  });
});
