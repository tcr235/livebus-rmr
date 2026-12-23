import fs from 'node:fs';
import path from 'node:path';
import {
  type ConfigPlugin,
  withAndroidManifest,
  withDangerousMod,
  withMainActivity,
  withMainApplication,
} from 'expo/config-plugins';

const REQUIRED_PERMISSIONS = [
  'android.permission.POST_NOTIFICATIONS',
  'android.permission.FOREGROUND_SERVICE',
  'android.permission.FOREGROUND_SERVICE_DATA_SYNC',
] as const;

/**
 * Config Plugin Expo para Live Tracking Android (ForegroundService com barra de progresso + PiP).
 * Garante que `expo prebuild --clean` preserve permissões, Service, MainActivity hooks e ReactPackage.
 */
const withLiveBusTracking: ConfigPlugin = (config) => {
  let next = withAndroidManifest(config, (mod) => {
    const manifest = mod.modResults.manifest;
    const usesPermissions = manifest['uses-permission'] ?? [];

    for (const permName of REQUIRED_PERMISSIONS) {
      const exists = usesPermissions.some((p) => p.$['android:name'] === permName);
      if (!exists) {
        usesPermissions.push({ $: { 'android:name': permName } });
      }
    }
    manifest['uses-permission'] = usesPermissions;

    const app = manifest.application?.[0];
    if (app) {
      const mainActivity = app.activity?.find((a) => a.$['android:name'] === '.MainActivity');
      if (mainActivity) {
        mainActivity.$['android:supportsPictureInPicture'] = 'true';
      }

      const services = app.service ?? [];
      const hasService = services.some(
        (s) => s.$['android:name'] === '.livetracking.BusTrackingForegroundService'
      );
      if (!hasService) {
        services.push({
          $: {
            'android:name': '.livetracking.BusTrackingForegroundService',
            'android:exported': 'false',
            'android:foregroundServiceType': 'dataSync',
          },
        });
      }
      app.service = services;
    }

    return mod;
  });

  next = withMainActivity(next, (mod) => {
    let contents = mod.modResults.contents;
    if (!contents.includes('LiveBusTrackingModule')) {
      contents = contents.replace(
        'import android.os.Build',
        'import android.content.res.Configuration\nimport android.os.Build\nimport com.livebusrmr.app.livetracking.LiveBusTrackingModule'
      );
      const lastBraceIdx = contents.lastIndexOf('}');
      if (lastBraceIdx !== -1) {
        const hooks = `
  override fun onUserLeaveHint() {
    super.onUserLeaveHint()
    LiveBusTrackingModule.onUserLeaveHint(this)
  }

  override fun onPictureInPictureModeChanged(
    isInPictureInPictureMode: Boolean,
    newConfig: Configuration
  ) {
    super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig)
    LiveBusTrackingModule.emitPipModeChanged(isInPictureInPictureMode)
  }
`;
        contents = `${contents.slice(0, lastBraceIdx)}${hooks}${contents.slice(lastBraceIdx)}`;
      }
      mod.modResults.contents = contents;
    }
    return mod;
  });

  next = withDangerousMod(next, [
    'android',
    async (mod) => {
      const sourceDir = path.join(mod.modRequest.projectRoot, 'plugins', 'livetracking');
      const targetDir = path.join(
        mod.modRequest.platformProjectRoot,
        'app',
        'src',
        'main',
        'java',
        'com',
        'livebusrmr',
        'app',
        'livetracking'
      );
      if (fs.existsSync(sourceDir)) {
        fs.mkdirSync(targetDir, { recursive: true });
        for (const fileName of fs.readdirSync(sourceDir)) {
          if (fileName.endsWith('.kt')) {
            fs.copyFileSync(path.join(sourceDir, fileName), path.join(targetDir, fileName));
          }
        }
      }
      return mod;
    },
  ]);

  next = withMainApplication(next, (mod) => {
    let contents = mod.modResults.contents;
    if (!contents.includes('LiveBusTrackingPackage')) {
      contents = contents.replace(
        'import com.facebook.react.PackageList',
        'import com.livebusrmr.app.livetracking.LiveBusTrackingPackage\nimport com.facebook.react.PackageList'
      );
      contents = contents.replace(
        /PackageList\(this\)\.packages\.apply\s*\{/,
        `PackageList(this).packages.apply {\n          add(LiveBusTrackingPackage())`
      );
      mod.modResults.contents = contents;
    }
    return mod;
  });

  return next;
};

export default withLiveBusTracking;
