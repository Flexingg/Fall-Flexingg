package cc.randalls.gauntlet.background

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/** A challenge the background job may update: only plain day totals Health Connect can add up. */
data class PlannedChallenge(
    val id: String,
    val metric: String,
    val startDate: String,
    val endDate: String,
)

/**
 * What the app hands the background job (src/lib/background.ts): the Cor925 account it signs in
 * as, and which challenges to keep fresh. Kept in this app's private storage.
 */
class BackgroundStore(context: Context) {
    private val prefs = context.getSharedPreferences("gauntlet.background", Context.MODE_PRIVATE)

    val apiKey: String? get() = prefs.getString("apiKey", null)
    val projectId: String? get() = prefs.getString("projectId", null)
    val uid: String? get() = prefs.getString("uid", null)
    val refreshToken: String? get() = prefs.getString("refreshToken", null)
    val notifications: Boolean get() = prefs.getBoolean("notifications", false)
    val healthSync: Boolean get() = prefs.getBoolean("healthSync", false)

    val challenges: List<PlannedChallenge>
        get() {
            val raw = prefs.getString("challenges", null) ?: return emptyList()
            return try {
                val arr = JSONArray(raw)
                (0 until arr.length()).map { i ->
                    val o = arr.getJSONObject(i)
                    PlannedChallenge(
                        o.getString("id"),
                        o.getString("metric"),
                        o.getString("startDate"),
                        o.getString("endDate"),
                    )
                }
            } catch (e: Exception) {
                emptyList()
            }
        }

    /** When the newest inbox item already shown was created (epoch ms; 0 = never polled). */
    var inboxSeenMs: Long
        get() = prefs.getLong("inboxSeenMs", 0L)
        set(v) {
            prefs.edit().putLong("inboxSeenMs", v).apply()
        }

    var lastRun: String?
        get() = prefs.getString("lastRun", null)
        set(v) {
            prefs.edit().putString("lastRun", v).apply()
        }

    val configured: Boolean
        get() = apiKey != null && projectId != null && uid != null && refreshToken != null

    fun save(o: JSONObject) {
        val e = prefs.edit()
        if (o.has("apiKey")) e.putString("apiKey", o.getString("apiKey"))
        if (o.has("projectId")) e.putString("projectId", o.getString("projectId"))
        if (o.has("uid")) {
            // A different account starts its inbox from now, not from the last one's position.
            if (o.getString("uid") != uid) e.putLong("inboxSeenMs", 0L)
            e.putString("uid", o.getString("uid"))
        }
        if (o.has("refreshToken")) e.putString("refreshToken", o.getString("refreshToken"))
        if (o.has("notifications")) e.putBoolean("notifications", o.getBoolean("notifications"))
        if (o.has("healthSync")) e.putBoolean("healthSync", o.getBoolean("healthSync"))
        if (o.has("challenges")) e.putString("challenges", o.getJSONArray("challenges").toString())
        e.apply()
    }

    fun clear() {
        prefs.edit().clear().apply()
    }
}
