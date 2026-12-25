package com.livebusrmr.app.livetracking

import android.app.Activity
import android.app.PictureInPictureParams
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.util.Rational
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule

class LiveBusTrackingModule(
  private val reactContext: ReactApplicationContext
) : ReactContextBaseJavaModule(reactContext) {

  init {
    activeReactContext = reactContext
  }

  override fun getName(): String = "LiveBusTracking"

  @ReactMethod
  fun addListener(@Suppress("UNUSED_PARAMETER") eventName: String) {
    // Necessário para NativeEventEmitter sem warnings no React Native
  }

  @ReactMethod
  fun removeListeners(@Suppress("UNUSED_PARAMETER") count: Int) {
    // Necessário para NativeEventEmitter sem warnings no React Native
  }

  @ReactMethod
  fun startTracking(
    routeShortName: String,
    stopName: String,
    etaLabel: String,
    distanceLabel: String,
    statusText: String,
    sourceLabel: String,
    progressPercent: Int
  ) {
    val intent = Intent(reactContext, BusTrackingForegroundService::class.java).apply {
      putExtra(BusTrackingForegroundService.EXTRA_ROUTE_SHORT_NAME, routeShortName)
      putExtra(BusTrackingForegroundService.EXTRA_STOP_NAME, stopName)
      putExtra(BusTrackingForegroundService.EXTRA_ETA_LABEL, etaLabel)
      putExtra(BusTrackingForegroundService.EXTRA_DISTANCE_LABEL, distanceLabel)
      putExtra(BusTrackingForegroundService.EXTRA_STATUS_TEXT, statusText)
      putExtra(BusTrackingForegroundService.EXTRA_SOURCE_LABEL, sourceLabel)
      putExtra(BusTrackingForegroundService.EXTRA_PROGRESS_PERCENT, progressPercent)
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      reactContext.startForegroundService(intent)
    } else {
      reactContext.startService(intent)
    }
  }

  @ReactMethod
  fun updateTracking(
    routeShortName: String,
    stopName: String,
    etaLabel: String,
    distanceLabel: String,
    statusText: String,
    sourceLabel: String,
    progressPercent: Int
  ) {
    startTracking(
      routeShortName,
      stopName,
      etaLabel,
      distanceLabel,
      statusText,
      sourceLabel,
      progressPercent
    )
  }

  @ReactMethod
  fun stopTracking() {
    autoEnterPip = false
    reactContext.currentActivity?.let { applyAutoPipParams(it, false) }
    val intent = Intent(reactContext, BusTrackingForegroundService::class.java)
    reactContext.stopService(intent)
  }

  @ReactMethod
  fun notifyAlightAlert(title: String, body: String, severity: String) {
    try {
      BusTrackingForegroundService.showAlightAlertNotification(
        reactContext,
        title,
        body,
        severity
      )
    } catch (_: Throwable) {
      // Ignora caso o sistema bloqueie notificações
    }
  }

  @ReactMethod
  fun cancelAlightAlert() {
    try {
      BusTrackingForegroundService.cancelAlightAlertNotification(reactContext)
    } catch (_: Throwable) {
      // Ignora silenciosamente
    }
  }

  @ReactMethod
  fun setPipAutoEnterEnabled(enabled: Boolean) {
    autoEnterPip = enabled
    reactContext.currentActivity?.let { activity ->
      activity.runOnUiThread {
        applyAutoPipParams(activity, enabled)
      }
    }
  }

  companion object {
    @Volatile
    private var autoEnterPip: Boolean = false

    @Volatile
    private var activeReactContext: ReactApplicationContext? = null

    fun applyAutoPipParams(activity: Activity, enabled: Boolean) {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
        activity.packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)
      ) {
        try {
          val builder = PictureInPictureParams.Builder()
            .setAspectRatio(Rational(16, 9))
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            builder.setAutoEnterEnabled(enabled)
          }
          activity.setPictureInPictureParams(builder.build())
        } catch (_: Throwable) {
          // Alguns fabricantes bloqueiam PiP quando restrito pelo usuário
        }
      }
    }

    fun onUserLeaveHint(activity: Activity) {
      if (!autoEnterPip) return
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
        activity.packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)
      ) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
          // Android 12+ usa setAutoEnterEnabled(true) configurado em setPictureInPictureParams
          return
        }
        try {
          val params = PictureInPictureParams.Builder()
            .setAspectRatio(Rational(16, 9))
            .build()
          activity.enterPictureInPictureMode(params)
        } catch (_: Throwable) {
          // Ignora silenciosamente se não puder entrar em PiP
        }
      }
    }

    fun emitPipModeChanged(isInPip: Boolean) {
      val ctx = activeReactContext ?: return
      if (!ctx.hasActiveReactInstance()) return
      val map = Arguments.createMap().apply {
        putBoolean("isInPip", isInPip)
      }
      ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
        .emit("LiveBusTrackingPipChanged", map)
    }

    fun emitStopAction() {
      autoEnterPip = false
      val ctx = activeReactContext ?: return
      if (!ctx.hasActiveReactInstance()) return
      ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
        .emit("LiveBusTrackingStoppedFromNotification", null)
    }

    fun emitAlightAlertDismissed() {
      val ctx = activeReactContext ?: return
      if (!ctx.hasActiveReactInstance()) return
      ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
        .emit("LiveBusTrackingAlightAlertDismissed", null)
    }
  }
}
