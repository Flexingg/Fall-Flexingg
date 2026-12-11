package cc.randalls.gauntlet.background

import android.content.Context
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import java.util.concurrent.TimeUnit

/** Starts and stops the background job. WorkManager keeps it across restarts and reboots. */
object BackgroundScheduler {
    private const val PERIODIC = "gauntlet-background"
    private const val NOW = "gauntlet-background-now"
    /** The old server-polling job, removed with the server. */
    private const val LEGACY = "gauntlet-notification-poll"

    private val online = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()

    fun start(context: Context, runNow: Boolean) {
        val wm = WorkManager.getInstance(context.applicationContext)
        wm.cancelUniqueWork(LEGACY)
        val periodic =
            PeriodicWorkRequestBuilder<BackgroundWorker>(30, TimeUnit.MINUTES)
                .setConstraints(online)
                .build()
        wm.enqueueUniquePeriodicWork(PERIODIC, ExistingPeriodicWorkPolicy.UPDATE, periodic)
        if (runNow)
            wm.enqueueUniqueWork(
                NOW,
                ExistingWorkPolicy.REPLACE,
                OneTimeWorkRequestBuilder<BackgroundWorker>().setConstraints(online).build(),
            )
    }

    fun stop(context: Context) {
        val wm = WorkManager.getInstance(context.applicationContext)
        wm.cancelUniqueWork(PERIODIC)
        wm.cancelUniqueWork(NOW)
        wm.cancelUniqueWork(LEGACY)
    }
}
