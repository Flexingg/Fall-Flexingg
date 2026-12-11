package cc.randalls.gauntlet.background

import android.content.Context
import android.util.Log
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import java.io.IOException
import java.time.Instant
import java.time.LocalDate

/**
 * Every ~30 minutes, while the app is closed:
 *  1. raise today's and yesterday's numbers in running challenges from Health Connect (only up:
 *     the app, when opened, publishes the exact figures with your chosen sources), and
 *  2. show inbox notifications the Cloud Functions delivered since the last run.
 */
class BackgroundWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {

    override suspend fun doWork(): Result {
        val store = BackgroundStore(applicationContext)
        if (!store.configured) return Result.success()
        val cloud = CloudClient(store)
        return try {
            if (store.healthSync) syncScores(store, cloud)
            if (store.notifications) pollInbox(store, cloud)
            store.lastRun = Instant.now().toString()
            Result.success()
        } catch (e: SignedOutException) {
            // Signed out or deleted elsewhere: stop until the app sets things up again.
            store.clear()
            BackgroundScheduler.stop(applicationContext)
            Result.success()
        } catch (e: IOException) {
            Log.w(TAG, "offline or refused: ${e.message}")
            Result.retry()
        } catch (e: Exception) {
            Log.w(TAG, "background run failed", e)
            Result.success()
        }
    }

    private suspend fun syncScores(store: BackgroundStore, cloud: CloudClient) {
        val health = HealthReader(applicationContext)
        if (!health.available()) return
        val granted = health.granted()
        if (HealthReader.BACKGROUND_PERMISSION !in granted) return
        val today = LocalDate.now()
        val from = today.minusDays(1)
        for (ch in store.challenges) {
            if (ch.metric !in HealthReader.METRICS) continue
            if (HealthReader.readPermission(ch.metric) !in granted) continue
            val start = maxOf(from, LocalDate.parse(ch.startDate))
            val end = minOf(today, LocalDate.parse(ch.endDate))
            if (end < start) continue
            val fresh = health.dayTotals(ch.metric, start, end)
            if (fresh.isEmpty()) continue
            val published = cloud.scoreDays(ch.id) ?: continue
            val raise = fresh.filter { (date, v) -> v > (published[date] ?: 0.0) + 0.005 }
            cloud.raiseDays(ch.id, raise)
        }
    }

    private fun pollInbox(store: BackgroundStore, cloud: CloudClient) {
        if (store.inboxSeenMs == 0L) {
            // First run for this account: start from now, don't replay old notifications.
            store.inboxSeenMs = System.currentTimeMillis()
            return
        }
        val items = cloud.inboxAfter(store.inboxSeenMs)
        for (item in items) if (!item.read) InboxNotifier.show(applicationContext, item)
        items.maxOfOrNull { it.createdMs }?.let { store.inboxSeenMs = it }
    }

    companion object {
        private const val TAG = "GauntletBackground"
    }
}
