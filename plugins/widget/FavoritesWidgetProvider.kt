package com.livebusrmr.app.widget

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.os.Bundle

/**
 * App Widget da tela inicial para próximas partidas das paradas/linhas favoritas.
 * Separado do Foreground Service e do PiP do Modo Foco (`com.livebusrmr.app.livetracking`).
 */
class FavoritesWidgetProvider : AppWidgetProvider() {

  override fun onEnabled(context: Context) {
    super.onEnabled(context)
    FavoritesWidgetWorker.schedulePeriodic(context)
  }

  override fun onDisabled(context: Context) {
    super.onDisabled(context)
    FavoritesWidgetWorker.cancelPeriodic(context)
  }

  override fun onUpdate(
    context: Context,
    appWidgetManager: AppWidgetManager,
    appWidgetIds: IntArray
  ) {
    val payload = FavoritesWidgetSqlReader.readPayload(context)
    for (widgetId in appWidgetIds) {
      FavoritesWidgetUpdater.updateWidget(context, appWidgetManager, widgetId, payload)
    }
    FavoritesWidgetWorker.schedulePeriodic(context)
  }

  override fun onAppWidgetOptionsChanged(
    context: Context,
    appWidgetManager: AppWidgetManager,
    appWidgetId: Int,
    newOptions: Bundle
  ) {
    super.onAppWidgetOptionsChanged(context, appWidgetManager, appWidgetId, newOptions)
    FavoritesWidgetUpdater.updateWidget(context, appWidgetManager, appWidgetId)
  }

  override fun onReceive(context: Context, intent: Intent) {
    super.onReceive(context, intent)
    if (intent.action == ACTION_REFRESH_WIDGET) {
      FavoritesWidgetUpdater.refreshAllWidgets(context)
      FavoritesWidgetWorker.enqueueImmediate(context)
    }
  }

  companion object {
    const val ACTION_REFRESH_WIDGET = "com.livebusrmr.app.widget.ACTION_REFRESH"
  }
}
