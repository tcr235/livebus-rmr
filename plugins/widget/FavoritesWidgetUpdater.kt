package com.livebusrmr.app.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.view.View
import android.widget.RemoteViews
import com.livebusrmr.app.R

/**
 * Monta e atualiza o RemoteViews responsivo (2x2 compacto / 4x2 completo)
 * com selo obrigatório "Estimado · Tabela", deep links diretos via `ACTION_VIEW`
 * (compatível com restrições de trampoline Android 12+) e recálculo local ao tocar.
 */
object FavoritesWidgetUpdater {
  private const val COMPACT_WIDTH_THRESHOLD_DP = 220

  fun refreshAllWidgets(context: Context) {
    val manager = AppWidgetManager.getInstance(context)
    val component = ComponentName(context, FavoritesWidgetProvider::class.java)
    val appWidgetIds = manager.getAppWidgetIds(component)
    if (appWidgetIds.isEmpty()) return

    val payload = FavoritesWidgetSqlReader.readPayload(context)
    for (widgetId in appWidgetIds) {
      updateWidget(context, manager, widgetId, payload)
    }
  }

  fun updateWidget(
    context: Context,
    appWidgetManager: AppWidgetManager,
    appWidgetId: Int,
    payload: NativeWidgetPayload = FavoritesWidgetSqlReader.readPayload(context)
  ) {
    val options = appWidgetManager.getAppWidgetOptions(appWidgetId)
    val minWidthDp = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 250)
    val isCompact = minWidthDp < COMPACT_WIDTH_THRESHOLD_DP

    val views = RemoteViews(context.packageName, R.layout.widget_favorites_departures)
    views.setTextViewText(R.id.widget_source_badge, payload.sourceLabel)
    views.setTextViewText(R.id.widget_updated_at, "Atualizado ${payload.updatedTimeLabel}")

    val refreshIntent = Intent(context, FavoritesWidgetProvider::class.java).apply {
      action = FavoritesWidgetProvider.ACTION_REFRESH_WIDGET
    }
    val refreshPendingIntent = PendingIntent.getBroadcast(
      context,
      appWidgetId * 10 + 1,
      refreshIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
    views.setOnClickPendingIntent(R.id.widget_refresh_button, refreshPendingIntent)

    val configIntent = buildDeepLinkPendingIntent(
      context,
      appWidgetId * 10 + 2,
      payload.configureDeepLink
    )
    views.setOnClickPendingIntent(R.id.widget_header_title, configIntent)

    if (payload.blocks.isEmpty()) {
      views.setViewVisibility(R.id.widget_empty_text, View.VISIBLE)
      views.setTextViewText(
        R.id.widget_empty_text,
        payload.emptyMessage ?: "Favorite paradas ou linhas no Busão RMR para ver as próximas partidas."
      )
      views.setOnClickPendingIntent(R.id.widget_empty_text, configIntent)
      views.setViewVisibility(R.id.widget_stop_1_container, View.GONE)
      views.setViewVisibility(R.id.widget_stop_2_container, View.GONE)
      appWidgetManager.updateAppWidget(appWidgetId, views)
      return
    }

    views.setViewVisibility(R.id.widget_empty_text, View.GONE)
    val visibleBlocks = if (isCompact) payload.blocks.take(1) else payload.blocks.take(2)
    val maxRowsPerBlock = if (isCompact) 2 else 3

    bindStopBlock(
      context = context,
      views = views,
      appWidgetId = appWidgetId,
      slotIndex = 0,
      block = visibleBlocks.getOrNull(0),
      maxRows = maxRowsPerBlock,
      containerId = R.id.widget_stop_1_container,
      titleId = R.id.widget_stop_1_name,
      emptyId = R.id.widget_stop_1_empty,
      rowIds = listOf(
        RowViewIds(R.id.widget_s1_r1, R.id.widget_s1_r1_line, R.id.widget_s1_r1_headsign, R.id.widget_s1_r1_eta, R.id.widget_s1_r1_clock),
        RowViewIds(R.id.widget_s1_r2, R.id.widget_s1_r2_line, R.id.widget_s1_r2_headsign, R.id.widget_s1_r2_eta, R.id.widget_s1_r2_clock),
        RowViewIds(R.id.widget_s1_r3, R.id.widget_s1_r3_line, R.id.widget_s1_r3_headsign, R.id.widget_s1_r3_eta, R.id.widget_s1_r3_clock)
      )
    )

    bindStopBlock(
      context = context,
      views = views,
      appWidgetId = appWidgetId,
      slotIndex = 1,
      block = visibleBlocks.getOrNull(1),
      maxRows = maxRowsPerBlock,
      containerId = R.id.widget_stop_2_container,
      titleId = R.id.widget_stop_2_name,
      emptyId = R.id.widget_stop_2_empty,
      rowIds = listOf(
        RowViewIds(R.id.widget_s2_r1, R.id.widget_s2_r1_line, R.id.widget_s2_r1_headsign, R.id.widget_s2_r1_eta, R.id.widget_s2_r1_clock),
        RowViewIds(R.id.widget_s2_r2, R.id.widget_s2_r2_line, R.id.widget_s2_r2_headsign, R.id.widget_s2_r2_eta, R.id.widget_s2_r2_clock),
        RowViewIds(R.id.widget_s2_r3, R.id.widget_s2_r3_line, R.id.widget_s2_r3_headsign, R.id.widget_s2_r3_eta, R.id.widget_s2_r3_clock)
      )
    )

    appWidgetManager.updateAppWidget(appWidgetId, views)
  }

  private fun bindStopBlock(
    context: Context,
    views: RemoteViews,
    appWidgetId: Int,
    slotIndex: Int,
    block: NativeWidgetStopBlock?,
    maxRows: Int,
    containerId: Int,
    titleId: Int,
    emptyId: Int,
    rowIds: List<RowViewIds>
  ) {
    if (block == null) {
      views.setViewVisibility(containerId, View.GONE)
      return
    }

    views.setViewVisibility(containerId, View.VISIBLE)
    views.setTextViewText(titleId, block.stopName)

    val stopPendingIntent = buildDeepLinkPendingIntent(
      context,
      appWidgetId * 100 + slotIndex * 10 + 1,
      block.stopDeepLink
    )
    views.setOnClickPendingIntent(titleId, stopPendingIntent)

    val deps = block.departures.take(maxRows)
    views.setViewVisibility(emptyId, if (deps.isEmpty()) View.VISIBLE else View.GONE)

    for ((idx, ids) in rowIds.withIndex()) {
      val dep = deps.getOrNull(idx)
      if (dep == null) {
        views.setViewVisibility(ids.containerId, View.GONE)
      } else {
        views.setViewVisibility(ids.containerId, View.VISIBLE)
        views.setTextViewText(ids.lineId, dep.routeShortName)
        views.setTextViewText(ids.headsignId, dep.tripHeadsign)
        views.setTextViewText(ids.etaId, dep.etaLabel)
        views.setTextViewText(ids.clockId, dep.scheduledTime)

        val focusPendingIntent = buildDeepLinkPendingIntent(
          context,
          appWidgetId * 100 + slotIndex * 10 + idx + 2,
          dep.focusDeepLink
        )
        views.setOnClickPendingIntent(ids.containerId, focusPendingIntent)
      }
    }
  }

  private fun buildDeepLinkPendingIntent(
    context: Context,
    requestCode: Int,
    uriString: String
  ): PendingIntent {
    val intent = Intent(Intent.ACTION_VIEW, Uri.parse(uriString)).apply {
      setPackage(context.packageName)
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
    }
    return PendingIntent.getActivity(
      context,
      requestCode,
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
  }

  private data class RowViewIds(
    val containerId: Int,
    val lineId: Int,
    val headsignId: Int,
    val etaId: Int,
    val clockId: Int
  )
}
