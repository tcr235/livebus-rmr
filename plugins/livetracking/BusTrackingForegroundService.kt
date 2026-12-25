package com.livebusrmr.app.livetracking

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import com.livebusrmr.app.MainActivity

class BusTrackingForegroundService : Service() {
  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP_ALIGHT_ALERT) {
      cancelAlightAlertNotification(this)
      LiveBusTrackingModule.emitAlightAlertDismissed()
      return START_NOT_STICKY
    }

    if (intent?.action == ACTION_STOP) {
      LiveBusTrackingModule.emitStopAction()
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
        stopForeground(STOP_FOREGROUND_REMOVE)
      } else {
        @Suppress("DEPRECATION")
        stopForeground(true)
      }
      stopSelf()
      return START_NOT_STICKY
    }

    ensureChannel()

    val routeShortName = intent?.getStringExtra(EXTRA_ROUTE_SHORT_NAME) ?: "Ônibus"
    val stopName = intent?.getStringExtra(EXTRA_STOP_NAME) ?: "Parada"
    val etaLabel = intent?.getStringExtra(EXTRA_ETA_LABEL) ?: "-- min"
    val distanceLabel = intent?.getStringExtra(EXTRA_DISTANCE_LABEL) ?: ""
    val statusText = intent?.getStringExtra(EXTRA_STATUS_TEXT) ?: ""
    val sourceLabel = intent?.getStringExtra(EXTRA_SOURCE_LABEL) ?: "Estimado"
    val progressPercent = (intent?.getIntExtra(EXTRA_PROGRESS_PERCENT, 5) ?: 5).coerceIn(0, 100)

    val notification = buildNotification(
      routeShortName = routeShortName,
      stopName = stopName,
      etaLabel = etaLabel,
      distanceLabel = distanceLabel,
      statusText = statusText,
      sourceLabel = sourceLabel,
      progressPercent = progressPercent
    )

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      startForeground(
        NOTIFICATION_ID,
        notification,
        ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
      )
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }

    return START_NOT_STICKY
  }

  private fun ensureChannel() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      val existing = manager.getNotificationChannel(CHANNEL_ID)
      if (existing == null) {
        val channel = NotificationChannel(
          CHANNEL_ID,
          "Acompanhamento de ônibus ao vivo",
          NotificationManager.IMPORTANCE_LOW
        ).apply {
          description = "Exibe a previsão de chegada e barra de progresso enquanto acompanha uma linha."
          setShowBadge(false)
        }
        manager.createNotificationChannel(channel)
      }
    }
  }

  private fun buildNotification(
    routeShortName: String,
    stopName: String,
    etaLabel: String,
    distanceLabel: String,
    statusText: String,
    sourceLabel: String,
    progressPercent: Int
  ): Notification {
    val openIntent = Intent(this, MainActivity::class.java).apply {
      this.flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
    }
    val openPendingIntent = PendingIntent.getActivity(
      this,
      1001,
      openIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    val stopIntent = Intent(this, BusTrackingForegroundService::class.java).apply {
      action = ACTION_STOP
    }
    val stopPendingIntent = PendingIntent.getService(
      this,
      1002,
      stopIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    val distanceSuffix = if (distanceLabel.isNotBlank()) " · $distanceLabel" else ""
    val title = "Linha $routeShortName · $etaLabel$distanceSuffix"
    val body = if (statusText.isNotBlank()) {
      "$statusText · $sourceLabel"
    } else {
      "Até $stopName · $sourceLabel"
    }

    val builder = NotificationCompat.Builder(this, CHANNEL_ID)
      .setSmallIcon(applicationInfo.icon)
      .setContentTitle(title)
      .setContentText(body)
      .setSubText(sourceLabel)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setSilent(true)
      .setCategory(NotificationCompat.CATEGORY_PROGRESS)
      .setPriority(NotificationCompat.PRIORITY_LOW)
      .setProgress(100, progressPercent, false)
      .setContentIntent(openPendingIntent)
      .addAction(0, "Encerrar", stopPendingIntent)

    // Android 16+ (API 36) ProgressStyle via reflection segura para compatibilidade com compileSdk anterior
    if (Build.VERSION.SDK_INT >= 36) {
      try {
        val styleClass = Class.forName("android.app.Notification\$ProgressStyle")
        val styleInstance = styleClass.getConstructor().newInstance()
        val setProgressMethod = styleClass.getMethod("setProgress", Int::class.javaPrimitiveType)
        setProgressMethod.invoke(styleInstance, progressPercent)
        val notification = builder.build()
        val nativeBuilder = Notification.Builder.recoverBuilder(this, notification)
        val setStyleMethod = nativeBuilder.javaClass.getMethod("setStyle", Notification.Style::class.java)
        setStyleMethod.invoke(nativeBuilder, styleInstance)
        return nativeBuilder.build()
      } catch (_: Throwable) {
        // Fallback para NotificationCompat padrão caso API não esteja presente no dispositivo
      }
    }

    return builder.build()
  }

  companion object {
    const val CHANNEL_ID = "bus_live_tracking"
    const val ALERT_CHANNEL_ID = "bus_alight_alert"
    const val NOTIFICATION_ID = 2920
    const val ALERT_NOTIFICATION_ID = 2921
    const val ACTION_STOP = "com.livebusrmr.app.STOP_LIVE_TRACKING"
    const val ACTION_STOP_ALIGHT_ALERT = "com.livebusrmr.app.STOP_ALIGHT_ALERT"

    const val EXTRA_ROUTE_SHORT_NAME = "routeShortName"
    const val EXTRA_STOP_NAME = "stopName"
    const val EXTRA_ETA_LABEL = "etaLabel"
    const val EXTRA_DISTANCE_LABEL = "distanceLabel"
    const val EXTRA_STATUS_TEXT = "statusText"
    const val EXTRA_SOURCE_LABEL = "sourceLabel"
    const val EXTRA_PROGRESS_PERCENT = "progressPercent"

    private fun ensureAlertChannel(context: Context) {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val existing = manager.getNotificationChannel(ALERT_CHANNEL_ID)
        if (existing == null) {
          val channel = NotificationChannel(
            ALERT_CHANNEL_ID,
            "Alerta de desembarque",
            NotificationManager.IMPORTANCE_HIGH
          ).apply {
            description = "Avisa com vibração quando você estiver perto do seu ponto de desembarque."
            enableVibration(true)
            setShowBadge(true)
          }
          manager.createNotificationChannel(channel)
        }
      }
    }

    fun showAlightAlertNotification(
      context: Context,
      title: String,
      body: String,
      severity: String
    ) {
      ensureAlertChannel(context)
      val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

      val openIntent = Intent(context, MainActivity::class.java).apply {
        this.flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
      }
      val openPendingIntent = PendingIntent.getActivity(
        context,
        1011,
        openIntent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      )

      val dismissIntent = Intent(context, BusTrackingForegroundService::class.java).apply {
        action = ACTION_STOP_ALIGHT_ALERT
      }
      val dismissPendingIntent = PendingIntent.getService(
        context,
        1012,
        dismissIntent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      )

      val isUrgent = severity == "imminent" || severity == "arrived"
      val vibrationPattern = if (isUrgent) {
        longArrayOf(0, 300, 150, 350, 150, 400)
      } else {
        longArrayOf(0, 220, 120, 220)
      }

      val notification = NotificationCompat.Builder(context, ALERT_CHANNEL_ID)
        .setSmallIcon(context.applicationInfo.icon)
        .setContentTitle(title)
        .setContentText(body)
        .setStyle(NotificationCompat.BigTextStyle().bigText(body))
        .setAutoCancel(true)
        .setCategory(if (isUrgent) NotificationCompat.CATEGORY_ALARM else NotificationCompat.CATEGORY_NAVIGATION)
        .setPriority(NotificationCompat.PRIORITY_HIGH)
        .setVibrate(vibrationPattern)
        .setContentIntent(openPendingIntent)
        .addAction(0, "Encerrar alerta", dismissPendingIntent)
        .build()

      manager.notify(ALERT_NOTIFICATION_ID, notification)
    }

    fun cancelAlightAlertNotification(context: Context) {
      val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      manager.cancel(ALERT_NOTIFICATION_ID)
    }
  }
}
