import fs from 'node:fs';
import path from 'node:path';
import {
  type AndroidConfig,
  type ConfigPlugin,
  withAndroidManifest,
  withAppBuildGradle,
  withDangerousMod,
  withMainApplication,
} from 'expo/config-plugins';

export const WIDGET_RECEIVER_NAME = '.widget.FavoritesWidgetProvider';
export const WIDGET_REFRESH_ACTION = 'com.livebusrmr.app.widget.ACTION_REFRESH';
export const WORK_MANAGER_DEPENDENCY = 'implementation("androidx.work:work-runtime-ktx:2.9.1")';

type ManifestRoot = AndroidConfig.Manifest.AndroidManifest['manifest'];

export function configureWidgetManifest(manifest: ManifestRoot): ManifestRoot {
  const app = manifest.application?.[0];
  if (!app) return manifest;

  const receivers = app.receiver ?? [];
  const hasReceiver = receivers.some((r) => r.$?.['android:name'] === WIDGET_RECEIVER_NAME);
  if (!hasReceiver) {
    type ReceiverEntry = NonNullable<(typeof app)['receiver']>[number];
    // Expo's ManifestReceiver d.ts omits `android:label` and `meta-data`, both required by AppWidgetProvider.
    const receiverEntry = {
      $: {
        'android:name': WIDGET_RECEIVER_NAME,
        'android:exported': 'true',
        'android:label': '@string/favorites_widget_name',
      },
      'intent-filter': [
        {
          action: [
            { $: { 'android:name': 'android.appwidget.action.APPWIDGET_UPDATE' } },
            { $: { 'android:name': WIDGET_REFRESH_ACTION } },
          ],
        },
      ],
      'meta-data': [
        {
          $: {
            'android:name': 'android.appwidget.provider',
            'android:resource': '@xml/favorites_widget_info',
          },
        },
      ],
    } as ReceiverEntry;
    receivers.push(receiverEntry);
  }
  app.receiver = receivers;
  return manifest;
}

export function configureWidgetAppBuildGradle(contents: string): string {
  if (contents.includes('androidx.work:work-runtime-ktx')) {
    return contents;
  }
  return contents.replace(
    /dependencies\s*\{/,
    `dependencies {\n    ${WORK_MANAGER_DEPENDENCY}`
  );
}

export function configureWidgetMainApplication(contents: string): string {
  let next = contents;
  if (!next.includes('FavoritesWidgetPackage')) {
    next = next.replace(
      'import com.facebook.react.PackageList',
      'import com.livebusrmr.app.widget.FavoritesWidgetPackage\nimport com.facebook.react.PackageList'
    );
    next = next.replace(
      /PackageList\(this\)\.packages\.apply\s*\{/,
      'PackageList(this).packages.apply {\n          add(FavoritesWidgetPackage())'
    );
  }
  return next;
}

function copyDirectoryRecursive(srcDir: string, destDir: string): void {
  if (!fs.existsSync(srcDir)) return;
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyDirectoryRecursive(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

/**
 * Config Plugin Expo para o App Widget de tela inicial (próximas partidas dos favoritos).
 * Independente de `withLiveBusTracking` (Foreground Service e PiP do Modo Foco).
 * Preserva receiver, recursos XML, dependência WorkManager e ReactPackage em `expo prebuild --clean`.
 */
const withFavoritesWidget: ConfigPlugin = (config) => {
  let next = withAndroidManifest(config, (mod) => {
    configureWidgetManifest(mod.modResults.manifest);
    return mod;
  });

  next = withAppBuildGradle(next, (mod) => {
    if (mod.modResults.language === 'groovy') {
      mod.modResults.contents = configureWidgetAppBuildGradle(mod.modResults.contents);
    }
    return mod;
  });

  next = withMainApplication(next, (mod) => {
    mod.modResults.contents = configureWidgetMainApplication(mod.modResults.contents);
    return mod;
  });

  next = withDangerousMod(next, [
    'android',
    async (mod) => {
      const sourceDir = path.join(mod.modRequest.projectRoot, 'plugins', 'widget');
      const targetKtDir = path.join(
        mod.modRequest.platformProjectRoot,
        'app',
        'src',
        'main',
        'java',
        'com',
        'livebusrmr',
        'app',
        'widget'
      );
      if (fs.existsSync(sourceDir)) {
        fs.mkdirSync(targetKtDir, { recursive: true });
        for (const fileName of fs.readdirSync(sourceDir)) {
          if (fileName.endsWith('.kt')) {
            fs.copyFileSync(path.join(sourceDir, fileName), path.join(targetKtDir, fileName));
          }
        }
        const sourceResDir = path.join(sourceDir, 'res');
        const targetResDir = path.join(
          mod.modRequest.platformProjectRoot,
          'app',
          'src',
          'main',
          'res'
        );
        copyDirectoryRecursive(sourceResDir, targetResDir);
      }
      return mod;
    },
  ]);

  return next;
};

export default withFavoritesWidget;
