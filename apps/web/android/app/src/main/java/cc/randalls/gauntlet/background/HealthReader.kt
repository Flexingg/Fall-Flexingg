package cc.randalls.gauntlet.background

import android.content.Context
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.ActiveCaloriesBurnedRecord
import androidx.health.connect.client.records.DistanceRecord
import androidx.health.connect.client.records.FloorsClimbedRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.request.AggregateGroupByPeriodRequest
import androidx.health.connect.client.time.TimeRangeFilter
import java.time.LocalDate
import java.time.Period

/**
 * Day totals straight from Health Connect, for the metrics the background job keeps fresh. Days
 * are this phone's calendar days, as in the app. Values are in the units challenges are scored in.
 */
class HealthReader(private val context: Context) {
    companion object {
        /** Metrics simple enough to add up here; everything else waits for the app to open. */
        val METRICS = setOf("steps", "distance", "active_calories", "floors")

        const val BACKGROUND_PERMISSION = HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND

        fun readPermission(metric: String): String? =
            when (metric) {
                "steps" -> HealthPermission.getReadPermission(StepsRecord::class)
                "distance" -> HealthPermission.getReadPermission(DistanceRecord::class)
                "active_calories" -> HealthPermission.getReadPermission(ActiveCaloriesBurnedRecord::class)
                "floors" -> HealthPermission.getReadPermission(FloorsClimbedRecord::class)
                else -> null
            }
    }

    fun available(): Boolean =
        HealthConnectClient.getSdkStatus(context) == HealthConnectClient.SDK_AVAILABLE

    private val client by lazy { HealthConnectClient.getOrCreate(context) }

    suspend fun granted(): Set<String> = client.permissionController.getGrantedPermissions()

    /** Totals per day from `from` to `to` (inclusive). Days with nothing recorded are left out. */
    suspend fun dayTotals(metric: String, from: LocalDate, to: LocalDate): Map<String, Double> {
        val agg =
            when (metric) {
                "steps" -> StepsRecord.COUNT_TOTAL
                "distance" -> DistanceRecord.DISTANCE_TOTAL
                "active_calories" -> ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL
                "floors" -> FloorsClimbedRecord.FLOORS_CLIMBED_TOTAL
                else -> return emptyMap()
            }
        val buckets =
            client.aggregateGroupByPeriod(
                AggregateGroupByPeriodRequest(
                    metrics = setOf(agg),
                    timeRangeFilter =
                        TimeRangeFilter.between(from.atStartOfDay(), to.plusDays(1).atStartOfDay()),
                    timeRangeSlicer = Period.ofDays(1),
                ),
            )
        val out = LinkedHashMap<String, Double>()
        for (b in buckets) {
            val date = b.startTime.toLocalDate().toString()
            val value: Double =
                when (metric) {
                    "steps" -> b.result[StepsRecord.COUNT_TOTAL]?.toDouble()
                    "distance" -> b.result[DistanceRecord.DISTANCE_TOTAL]?.inKilometers
                    "active_calories" ->
                        b.result[ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL]?.inKilocalories
                    "floors" -> b.result[FloorsClimbedRecord.FLOORS_CLIMBED_TOTAL]
                    else -> null
                } ?: continue
            if (value > 0) out[date] = Math.round(value * 10_000) / 10_000.0
        }
        return out
    }
}
