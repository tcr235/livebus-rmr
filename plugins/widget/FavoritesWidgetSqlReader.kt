package com.livebusrmr.app.widget

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.net.Uri
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.Calendar
import java.util.Locale
import java.util.TimeZone

data class NativeWidgetDeparture(
  val tripId: String,
  val routeId: String,
  val routeShortName: String,
  val tripHeadsign: String,
  val directionId: Int,
  val stopId: String,
  val arrivalSeconds: Int,
  val scheduledTime: String,
  val etaSeconds: Int,
  val etaLabel: String,
  val focusDeepLink: String
)

data class NativeWidgetStopBlock(
  val stopId: String,
  val stopName: String,
  val stopCategory: String,
  val stopDeepLink: String,
  val departures: List<NativeWidgetDeparture>
)

data class NativeWidgetPayload(
  val sourceLabel: String,
  val updatedTimeLabel: String,
  val isEmpty: Boolean,
  val emptyMessage: String?,
  val configureDeepLink: String,
  val blocks: List<NativeWidgetStopBlock>
)

private data class ServiceContext(
  val dateStr: String,
  val dayColumn: String,
  val effectiveSeconds: Int
)

private data class RawConfig(
  val selectedStopIds: List<String>,
  val onlyFavoriteRoutes: Boolean,
  val selectedRouteIds: List<String>
)

private data class RawStop(
  val stopId: String,
  val stopName: String,
  val stopCategory: String
)

/**
 * Lê offline `filesDir/SQLite/rmr-user.db` e `filesDir/SQLite/rmr-transit.db`
 * (mesmo diretório usado pelo `expo-sqlite`) sem depender do runtime JS.
 * Respeita fuso America/Recife (UTC-3), carryover >= 24:00:00, calendar/calendar_dates
 * e plataformas filhas (`parent_station`) de Terminais Integrados.
 */
object FavoritesWidgetSqlReader {
  const val SOURCE_LABEL = "Estimado · Tabela"
  const val CONFIG_PREF_KEY = "favorites_widget_config_v1"
  const val MAX_STOPS = 2
  const val MAX_DEPARTURES = 3
  private const val WINDOW_SECONDS = 180 * 60
  private const val PREFS_NAME = "busao_rmr_favorites_widget"
  private const val KEY_CACHED_PAYLOAD = "cached_payload_json"
  private val RECIFE_TZ: TimeZone = TimeZone.getTimeZone("America/Recife")

  fun saveCachedPayload(context: Context, payloadJson: String) {
    context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      .edit()
      .putString(KEY_CACHED_PAYLOAD, payloadJson)
      .apply()
  }

  fun readPayload(context: Context, nowMillis: Long = System.currentTimeMillis()): NativeWidgetPayload {
    val sqliteDir = File(context.filesDir, "SQLite")
    val transitFile = File(sqliteDir, "rmr-transit.db")
    val userFile = File(sqliteDir, "rmr-user.db")

    if (transitFile.exists() && userFile.exists()) {
      try {
        return readFromSqlite(transitFile, userFile, nowMillis)
      } catch (_: Throwable) {
        // Fallback para último payload sincronizado pelo JS
      }
    }

    val cached = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      .getString(KEY_CACHED_PAYLOAD, null)
    if (!cached.isNullOrBlank()) {
      try {
        return parsePayloadJson(cached)
      } catch (_: Throwable) {
        // Fallback para estado vazio seguro
      }
    }

    return emptyPayload(
      updatedTimeLabel = formatRecifeClock(nowMillis),
      message = "Favorite paradas ou linhas no Busão RMR para ver as próximas partidas aqui."
    )
  }

  private fun readFromSqlite(
    transitFile: File,
    userFile: File,
    nowMillis: Long
  ): NativeWidgetPayload {
    val updatedLabel = formatRecifeClock(nowMillis)
    var favoriteStopIds = emptyList<String>()
    var favoriteRouteIds = emptyList<String>()
    var config = RawConfig(emptyList(), false, emptyList())

    SQLiteDatabase.openDatabase(userFile.absolutePath, null, SQLiteDatabase.OPEN_READONLY).use { userDb ->
      favoriteStopIds = queryStringList(
        userDb,
        "SELECT stop_id FROM user_favorite_stops ORDER BY created_at DESC"
      )
      favoriteRouteIds = queryStringList(
        userDb,
        "SELECT route_id FROM user_favorite_routes ORDER BY created_at DESC"
      )
      config = readConfig(userDb)
    }

    SQLiteDatabase.openDatabase(transitFile.absolutePath, null, SQLiteDatabase.OPEN_READONLY).use { transitDb ->
      var targetStops = emptyList<RawStop>()
      var fromRouteFallback = false

      val configuredStops = fetchStopsByIds(transitDb, config.selectedStopIds)
      if (configuredStops.isNotEmpty()) {
        targetStops = configuredStops.take(MAX_STOPS)
      } else {
        val favStops = fetchStopsByIds(transitDb, favoriteStopIds)
        if (favStops.isNotEmpty()) {
          targetStops = favStops.take(MAX_STOPS)
        } else {
          val fallbackRoutes = config.selectedRouteIds.ifEmpty { favoriteRouteIds }
          if (fallbackRoutes.isNotEmpty()) {
            targetStops = queryPrimaryStopsForRoutes(transitDb, fallbackRoutes, MAX_STOPS)
            fromRouteFallback = targetStops.isNotEmpty()
          }
        }
      }

      if (targetStops.isEmpty()) {
        return emptyPayload(
          updatedTimeLabel = updatedLabel,
          message = "Favorite paradas ou linhas no Busão RMR para ver as próximas partidas aqui."
        )
      }

      val filterRoutes = when {
        config.selectedRouteIds.isNotEmpty() -> config.selectedRouteIds
        (config.onlyFavoriteRoutes || fromRouteFallback) && favoriteRouteIds.isNotEmpty() -> favoriteRouteIds
        else -> emptyList()
      }

      val contexts = buildRecifeServiceContexts(nowMillis)
      val blocks = mutableListOf<NativeWidgetStopBlock>()
      var totalDepartures = 0

      for (stop in targetStops) {
        val departures = queryUpcomingForStop(transitDb, stop.stopId, contexts, filterRoutes)
        totalDepartures += departures.size
        blocks.add(
          NativeWidgetStopBlock(
            stopId = stop.stopId,
            stopName = stop.stopName,
            stopCategory = stop.stopCategory,
            stopDeepLink = buildStopDeepLink(stop.stopId, filterRoutes.singleOrNull()),
            departures = departures
          )
        )
      }

      return NativeWidgetPayload(
        sourceLabel = SOURCE_LABEL,
        updatedTimeLabel = updatedLabel,
        isEmpty = totalDepartures == 0,
        emptyMessage = if (totalDepartures == 0) "Sem partidas previstas nas próximas horas." else null,
        configureDeepLink = "busaormr:///widget-config",
        blocks = blocks
      )
    }
  }

  private fun queryUpcomingForStop(
    db: SQLiteDatabase,
    stopId: String,
    contexts: List<ServiceContext>,
    filterRouteIds: List<String>
  ): List<NativeWidgetDeparture> {
    val effectiveStopIds = resolveEffectiveStopIds(db, stopId)
    val stopPlaceholders = placeholders(effectiveStopIds.size)
    val seen = mutableSetOf<String>()
    val items = mutableListOf<NativeWidgetDeparture>()

    for (ctx in contexts) {
      val activeServices = resolveActiveServices(db, ctx.dateStr, ctx.dayColumn)
      if (activeServices.isEmpty()) continue

      val minSec = ctx.effectiveSeconds - 30
      val maxSec = ctx.effectiveSeconds + WINDOW_SECONDS
      val args = mutableListOf<String>()
      args.addAll(effectiveStopIds)
      args.add(minSec.toString())
      args.add(maxSec.toString())
      args.addAll(activeServices)

      val routeClause = if (filterRouteIds.isNotEmpty()) {
        args.addAll(filterRouteIds)
        "AND r.route_id IN (${placeholders(filterRouteIds.size)})"
      } else {
        ""
      }

      val sql = """
        SELECT t.trip_id, r.route_id, r.route_short_name, t.trip_headsign,
               t.direction_id, st.stop_sequence, st.arrival_seconds
        FROM stop_times st
        JOIN trips t ON t.trip_id = st.trip_id
        JOIN routes r ON r.route_id = t.route_id
        WHERE st.stop_id IN ($stopPlaceholders)
          AND st.arrival_seconds BETWEEN ? AND ?
          AND t.service_id IN (${placeholders(activeServices.size)})
          $routeClause
        ORDER BY st.arrival_seconds ASC
        LIMIT 12
      """.trimIndent()

      db.rawQuery(sql, args.toTypedArray()).use { cursor ->
        while (cursor.moveToNext()) {
          val tripId = cursor.getString(0)
          val routeId = cursor.getString(1)
          val routeShort = cursor.getString(2)
          val headsign = cursor.getString(3)
          val directionId = cursor.getInt(4)
          val stopSeq = cursor.getInt(5)
          val arrivalSec = cursor.getInt(6)

          val dedupeKey = "${ctx.dateStr}:$tripId:$stopSeq"
          if (!seen.add(dedupeKey)) continue

          val etaSec = (arrivalSec - ctx.effectiveSeconds).coerceAtLeast(0)
          items.add(
            NativeWidgetDeparture(
              tripId = tripId,
              routeId = routeId,
              routeShortName = routeShort,
              tripHeadsign = headsign,
              directionId = directionId,
              stopId = stopId,
              arrivalSeconds = arrivalSec,
              scheduledTime = formatSecondsToHHMM(arrivalSec),
              etaSeconds = etaSec,
              etaLabel = formatEtaLabel(etaSec),
              focusDeepLink = buildFocusDeepLink(stopId, routeId, directionId, tripId)
            )
          )
        }
      }
    }

    return items.sortedBy { it.etaSeconds }.take(MAX_DEPARTURES)
  }

  private fun resolveActiveServices(
    db: SQLiteDatabase,
    dateStr: String,
    dayColumn: String
  ): List<String> {
    val active = mutableSetOf<String>()
    db.rawQuery(
      "SELECT service_id FROM calendar WHERE $dayColumn = 1 AND start_date <= ? AND end_date >= ?",
      arrayOf(dateStr, dateStr)
    ).use { cursor ->
      while (cursor.moveToNext()) {
        active.add(cursor.getString(0))
      }
    }

    db.rawQuery(
      "SELECT service_id, exception_type FROM calendar_dates WHERE date = ?",
      arrayOf(dateStr)
    ).use { cursor ->
      while (cursor.moveToNext()) {
        val serviceId = cursor.getString(0)
        when (cursor.getInt(1)) {
          1 -> active.add(serviceId)
          2 -> active.remove(serviceId)
        }
      }
    }

    return active.toList()
  }

  private fun resolveEffectiveStopIds(db: SQLiteDatabase, stopId: String): List<String> {
    val ids = linkedSetOf(stopId)
    db.rawQuery(
      "SELECT stop_id FROM stops WHERE parent_station = ?",
      arrayOf(stopId)
    ).use { cursor ->
      while (cursor.moveToNext()) {
        ids.add(cursor.getString(0))
      }
    }
    return ids.toList()
  }

  private fun fetchStopsByIds(db: SQLiteDatabase, stopIds: List<String>): List<RawStop> {
    if (stopIds.isEmpty()) return emptyList()
    val unique = stopIds.distinct()
    val map = mutableMapOf<String, RawStop>()
    db.rawQuery(
      "SELECT stop_id, stop_name, stop_category FROM stops WHERE stop_id IN (${placeholders(unique.size)})",
      unique.toTypedArray()
    ).use { cursor ->
      while (cursor.moveToNext()) {
        val id = cursor.getString(0)
        map[id] = RawStop(id, cursor.getString(1), cursor.getString(2))
      }
    }
    return unique.mapNotNull { map[it] }
  }

  private fun queryPrimaryStopsForRoutes(
    db: SQLiteDatabase,
    routeIds: List<String>,
    limit: Int
  ): List<RawStop> {
    if (routeIds.isEmpty()) return emptyList()
    val unique = routeIds.distinct()
    val args = unique.toMutableList()
    args.add(limit.toString())
    val out = mutableListOf<RawStop>()
    db.rawQuery(
      """
      SELECT s.stop_id, s.stop_name, s.stop_category, MIN(CAST(st.stop_sequence AS INTEGER)) AS min_seq
      FROM trips t
      JOIN stop_times st ON st.trip_id = t.trip_id
      JOIN stops s ON s.stop_id = st.stop_id
      WHERE t.route_id IN (${placeholders(unique.size)})
      GROUP BY s.stop_id
      ORDER BY CASE s.stop_category WHEN 'ti' THEN 0 WHEN 'brt' THEN 1 ELSE 2 END, min_seq ASC, s.stop_name ASC
      LIMIT ?
      """.trimIndent(),
      args.toTypedArray()
    ).use { cursor ->
      while (cursor.moveToNext()) {
        out.add(RawStop(cursor.getString(0), cursor.getString(1), cursor.getString(2)))
      }
    }
    return out
  }

  private fun readConfig(userDb: SQLiteDatabase): RawConfig {
    return try {
      userDb.rawQuery(
        "SELECT value FROM user_preferences WHERE key = ?",
        arrayOf(CONFIG_PREF_KEY)
      ).use { cursor ->
        if (!cursor.moveToFirst()) return RawConfig(emptyList(), false, emptyList())
        val obj = JSONObject(cursor.getString(0))
        RawConfig(
          selectedStopIds = jsonArrayToList(obj.optJSONArray("selectedStopIds"), MAX_STOPS),
          onlyFavoriteRoutes = obj.optBoolean("onlyFavoriteRoutes", false),
          selectedRouteIds = jsonArrayToList(obj.optJSONArray("selectedRouteIds"), 2)
        )
      }
    } catch (_: Throwable) {
      RawConfig(emptyList(), false, emptyList())
    }
  }

  private fun queryStringList(db: SQLiteDatabase, sql: String): List<String> {
    return try {
      val list = mutableListOf<String>()
      db.rawQuery(sql, null).use { cursor ->
        while (cursor.moveToNext()) {
          list.add(cursor.getString(0))
        }
      }
      list
    } catch (_: Throwable) {
      emptyList()
    }
  }

  private fun parsePayloadJson(raw: String): NativeWidgetPayload {
    val obj = JSONObject(raw)
    val blocksJson = obj.optJSONArray("blocks") ?: JSONArray()
    val blocks = mutableListOf<NativeWidgetStopBlock>()
    for (i in 0 until blocksJson.length()) {
      val b = blocksJson.optJSONObject(i) ?: continue
      val depsJson = b.optJSONArray("departures") ?: JSONArray()
      val deps = mutableListOf<NativeWidgetDeparture>()
      for (j in 0 until depsJson.length()) {
        val d = depsJson.optJSONObject(j) ?: continue
        deps.add(
          NativeWidgetDeparture(
            tripId = d.optString("tripId"),
            routeId = d.optString("routeId"),
            routeShortName = d.optString("routeShortName"),
            tripHeadsign = d.optString("tripHeadsign"),
            directionId = d.optInt("directionId", 0),
            stopId = d.optString("stopId"),
            arrivalSeconds = d.optInt("arrivalSeconds", 0),
            scheduledTime = d.optString("scheduledTime"),
            etaSeconds = d.optInt("etaSeconds", 0),
            etaLabel = d.optString("etaLabel"),
            focusDeepLink = d.optString("focusDeepLink", "busaormr:///")
          )
        )
      }
      blocks.add(
        NativeWidgetStopBlock(
          stopId = b.optString("stopId"),
          stopName = b.optString("stopName"),
          stopCategory = b.optString("stopCategory", "stop"),
          stopDeepLink = b.optString("stopDeepLink", "busaormr:///"),
          departures = deps
        )
      )
    }

    return NativeWidgetPayload(
      sourceLabel = SOURCE_LABEL,
      updatedTimeLabel = obj.optString("updatedTimeLabel", "--:--"),
      isEmpty = obj.optBoolean("isEmpty", blocks.isEmpty()),
      emptyMessage = obj.optString("emptyMessage").takeIf { it.isNotBlank() && it != "null" },
      configureDeepLink = obj.optString("configureDeepLink", "busaormr:///widget-config"),
      blocks = blocks
    )
  }

  private fun buildRecifeServiceContexts(nowMillis: Long): List<ServiceContext> {
    val cal = Calendar.getInstance(RECIFE_TZ, Locale.US)
    cal.timeInMillis = nowMillis
    val secondsNow =
      cal.get(Calendar.HOUR_OF_DAY) * 3600 +
        cal.get(Calendar.MINUTE) * 60 +
        cal.get(Calendar.SECOND)

    val list = mutableListOf(
      ServiceContext(
        dateStr = formatDateYYYYMMDD(cal),
        dayColumn = calendarDayColumn(cal.get(Calendar.DAY_OF_WEEK)),
        effectiveSeconds = secondsNow
      )
    )

    if (secondsNow < 5 * 3600) {
      cal.add(Calendar.DAY_OF_MONTH, -1)
      list.add(
        ServiceContext(
          dateStr = formatDateYYYYMMDD(cal),
          dayColumn = calendarDayColumn(cal.get(Calendar.DAY_OF_WEEK)),
          effectiveSeconds = secondsNow + 86400
        )
      )
    }
    return list
  }

  private fun formatDateYYYYMMDD(cal: Calendar): String {
    val year = cal.get(Calendar.YEAR)
    val month = cal.get(Calendar.MONTH) + 1
    val day = cal.get(Calendar.DAY_OF_MONTH)
    return String.format(Locale.US, "%04d%02d%02d", year, month, day)
  }

  private fun calendarDayColumn(dayOfWeek: Int): String = when (dayOfWeek) {
    Calendar.SUNDAY -> "sunday"
    Calendar.MONDAY -> "monday"
    Calendar.TUESDAY -> "tuesday"
    Calendar.WEDNESDAY -> "wednesday"
    Calendar.THURSDAY -> "thursday"
    Calendar.FRIDAY -> "friday"
    else -> "saturday"
  }

  private fun formatRecifeClock(nowMillis: Long): String {
    val cal = Calendar.getInstance(RECIFE_TZ, Locale.US)
    cal.timeInMillis = nowMillis
    return String.format(Locale.US, "%02d:%02d", cal.get(Calendar.HOUR_OF_DAY), cal.get(Calendar.MINUTE))
  }

  private fun formatSecondsToHHMM(seconds: Int): String {
    val normalized = ((seconds % 86400) + 86400) % 86400
    val hh = normalized / 3600
    val mm = (normalized % 3600) / 60
    return String.format(Locale.US, "%02d:%02d", hh, mm)
  }

  private fun formatEtaLabel(etaSeconds: Int): String {
    val safe = etaSeconds.coerceAtLeast(0)
    if (safe < 60) return "Agora"
    if (safe < 3600) return "${Math.round(safe / 60f)} min"
    val h = safe / 3600
    val m = (safe % 3600) / 60
    return String.format(Locale.US, "%dh%02d", h, m)
  }

  private fun buildStopDeepLink(stopId: String, routeId: String?): String {
    val builder = Uri.parse("busaormr:///").buildUpon()
      .appendQueryParameter("action", "stop")
      .appendQueryParameter("stopId", stopId)
    if (!routeId.isNullOrBlank()) {
      builder.appendQueryParameter("routeId", routeId)
    }
    return builder.build().toString()
  }

  private fun buildFocusDeepLink(
    stopId: String,
    routeId: String,
    directionId: Int,
    tripId: String
  ): String {
    return Uri.parse("busaormr:///").buildUpon()
      .appendQueryParameter("action", "focus")
      .appendQueryParameter("stopId", stopId)
      .appendQueryParameter("routeId", routeId)
      .appendQueryParameter("directionId", directionId.toString())
      .appendQueryParameter("tripId", tripId)
      .build()
      .toString()
  }

  private fun jsonArrayToList(arr: JSONArray?, limit: Int): List<String> {
    if (arr == null) return emptyList()
    val out = mutableListOf<String>()
    val seen = mutableSetOf<String>()
    for (i in 0 until arr.length()) {
      val v = arr.optString(i).trim()
      if (v.isNotEmpty() && seen.add(v)) {
        out.add(v)
        if (out.size >= limit) break
      }
    }
    return out
  }

  private fun placeholders(count: Int): String = List(count) { "?" }.joinToString(", ")

  private fun emptyPayload(updatedTimeLabel: String, message: String) = NativeWidgetPayload(
    sourceLabel = SOURCE_LABEL,
    updatedTimeLabel = updatedTimeLabel,
    isEmpty = true,
    emptyMessage = message,
    configureDeepLink = "busaormr:///widget-config",
    blocks = emptyList()
  )
}
