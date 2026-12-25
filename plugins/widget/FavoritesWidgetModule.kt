package com.livebusrmr.app.widget

import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class FavoritesWidgetModule(
  private val reactContext: ReactApplicationContext
) : ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "FavoritesWidget"

  @ReactMethod
  fun syncWidgetPayload(payloadJson: String) {
    try {
      FavoritesWidgetSqlReader.saveCachedPayload(reactContext, payloadJson)
      FavoritesWidgetUpdater.refreshAllWidgets(reactContext)
    } catch (_: Throwable) {
      // Falha silenciosa para não interromper o app
    }
  }

  @ReactMethod
  fun requestRefresh() {
    try {
      FavoritesWidgetUpdater.refreshAllWidgets(reactContext)
      FavoritesWidgetWorker.enqueueImmediate(reactContext)
    } catch (_: Throwable) {
      // Falha silenciosa
    }
  }

  @ReactMethod
  fun schedulePeriodicUpdates() {
    FavoritesWidgetWorker.schedulePeriodic(reactContext)
  }
}
