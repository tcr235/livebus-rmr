package com.livebusrmr.app.widget

import android.content.Context
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit

/**
 * Worker periódico (15 min) via WorkManager para recalcular offline
 * as próximas partidas dos favoritos diretamente do SQLite local.
 */
class FavoritesWidgetWorker(
  appContext: Context,
  workerParams: WorkerParameters
) : Worker(appContext, workerParams) {

  override fun doWork(): Result {
    return try {
      FavoritesWidgetUpdater.refreshAllWidgets(applicationContext)
      Result.success()
    } catch (_: Throwable) {
      Result.retry()
    }
  }

  companion object {
    const val UNIQUE_PERIODIC_WORK_NAME = "favorites_widget_periodic_refresh"
    private const val REPEAT_INTERVAL_MINUTES = 15L

    fun schedulePeriodic(context: Context) {
      try {
        val request = PeriodicWorkRequestBuilder<FavoritesWidgetWorker>(
          REPEAT_INTERVAL_MINUTES,
          TimeUnit.MINUTES
        ).build()

        WorkManager.getInstance(context).enqueueUniquePeriodicWork(
          UNIQUE_PERIODIC_WORK_NAME,
          ExistingPeriodicWorkPolicy.KEEP,
          request
        )
      } catch (_: Throwable) {
        // Ignora caso WorkManager não esteja inicializado em ambiente de teste
      }
    }

    fun enqueueImmediate(context: Context) {
      try {
        val request = OneTimeWorkRequestBuilder<FavoritesWidgetWorker>().build()
        WorkManager.getInstance(context).enqueue(request)
      } catch (_: Throwable) {
        // Ignora silenciosamente
      }
    }

    fun cancelPeriodic(context: Context) {
      try {
        WorkManager.getInstance(context).cancelUniqueWork(UNIQUE_PERIODIC_WORK_NAME)
      } catch (_: Throwable) {
        // Ignora silenciosamente
      }
    }
  }
}
