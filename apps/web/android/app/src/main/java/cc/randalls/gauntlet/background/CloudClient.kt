package cc.randalls.gauntlet.background

import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import org.json.JSONArray
import org.json.JSONObject

/** The account was signed out or deleted: the job should stop until the app configures it again. */
class SignedOutException : Exception("signed out")

/**
 * The few Firebase calls the background job makes, over plain HTTPS (the Firebase JS SDK lives in
 * the WebView, which isn't running): refresh the sign-in, read and raise score days, read the inbox.
 * Firestore's security rules apply exactly as they do to the app.
 */
class CloudClient(private val store: BackgroundStore) {
    private var idToken: String? = null

    private val base: String
        get() = "https://firestore.googleapis.com/v1/projects/${store.projectId}/databases/(default)/documents"

    private fun token(): String {
        idToken?.let { return it }
        val body =
            "grant_type=refresh_token&refresh_token=" +
                URLEncoder.encode(store.refreshToken ?: throw SignedOutException(), "UTF-8")
        val (status, text) =
            http(
                "https://securetoken.googleapis.com/v1/token?key=${store.apiKey}",
                "POST",
                body,
                "application/x-www-form-urlencoded",
                auth = false,
            )
        if (status == 400 || status == 401 || status == 403) throw SignedOutException()
        if (status != 200) throw IOException("token refresh: $status")
        val o = JSONObject(text)
        idToken = o.getString("id_token")
        return idToken!!
    }

    private fun http(
        url: String,
        method: String,
        body: String?,
        type: String = "application/json",
        auth: Boolean = true,
    ): Pair<Int, String> {
        val conn = URL(url).openConnection() as HttpURLConnection
        try {
            conn.connectTimeout = 15_000
            conn.readTimeout = 20_000
            conn.requestMethod = method
            if (auth) conn.setRequestProperty("Authorization", "Bearer ${token()}")
            if (body != null) {
                conn.doOutput = true
                conn.setRequestProperty("Content-Type", type)
                conn.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
            }
            val status = conn.responseCode
            val stream = if (status in 200..299) conn.inputStream else conn.errorStream
            val text = stream?.bufferedReader()?.use { it.readText() } ?: ""
            return status to text
        } finally {
            conn.disconnect()
        }
    }

    /** My published days for a challenge (empty when there's no score doc yet or I can't read it). */
    fun scoreDays(challengeId: String): Map<String, Double>? {
        val (status, text) = http("$base/challenges/$challengeId/scores/${store.uid}", "GET", null)
        if (status == 404 || status == 403) return null
        if (status != 200) throw IOException("read score: $status")
        val fields =
            JSONObject(text).optJSONObject("fields")?.optJSONObject("daily")?.optJSONObject("mapValue")
                ?.optJSONObject("fields") ?: return emptyMap()
        val out = HashMap<String, Double>()
        for (k in fields.keys()) {
            val v = fields.getJSONObject(k)
            out[k] =
                when {
                    v.has("integerValue") -> v.getString("integerValue").toDouble()
                    v.has("doubleValue") -> v.getDouble("doubleValue")
                    else -> continue
                }
        }
        return out
    }

    /** Set just these days in my score doc (the rest of it stays as the app wrote it). */
    fun raiseDays(challengeId: String, days: Map<String, Double>) {
        if (days.isEmpty()) return
        val name = "projects/${store.projectId}/databases/(default)/documents/challenges/$challengeId/scores/${store.uid}"
        val dayFields = JSONObject()
        val paths = JSONArray()
        for ((date, value) in days) {
            dayFields.put(
                date,
                if (value == Math.floor(value) && value < 1e15) JSONObject().put("integerValue", value.toLong().toString())
                else JSONObject().put("doubleValue", value),
            )
            paths.put("daily.`$date`")
        }
        val write =
            JSONObject()
                .put(
                    "update",
                    JSONObject()
                        .put("name", name)
                        .put("fields", JSONObject().put("daily", JSONObject().put("mapValue", JSONObject().put("fields", dayFields)))),
                )
                .put("updateMask", JSONObject().put("fieldPaths", paths))
                .put(
                    "updateTransforms",
                    JSONArray().put(JSONObject().put("fieldPath", "updated").put("setToServerValue", "REQUEST_TIME")),
                )
                .put("currentDocument", JSONObject().put("exists", true))
        val (status, text) =
            http("$base:commit", "POST", JSONObject().put("writes", JSONArray().put(write)).toString())
        if (status != 200) throw IOException("write score: $status $text")
    }

    data class InboxItem(
        val id: String,
        val title: String,
        val body: String,
        val url: String?,
        val createdMs: Long,
        val read: Boolean,
    )

    /** Inbox items created after `afterMs`, oldest first. */
    fun inboxAfter(afterMs: Long): List<InboxItem> {
        val ts = java.time.Instant.ofEpochMilli(afterMs).toString()
        val q =
            JSONObject().put(
                "structuredQuery",
                JSONObject()
                    .put("from", JSONArray().put(JSONObject().put("collectionId", "inbox")))
                    .put(
                        "where",
                        JSONObject().put(
                            "fieldFilter",
                            JSONObject()
                                .put("field", JSONObject().put("fieldPath", "created"))
                                .put("op", "GREATER_THAN")
                                .put("value", JSONObject().put("timestampValue", ts)),
                        ),
                    )
                    .put(
                        "orderBy",
                        JSONArray().put(
                            JSONObject()
                                .put("field", JSONObject().put("fieldPath", "created"))
                                .put("direction", "ASCENDING"),
                        ),
                    )
                    .put("limit", 20),
            )
        val (status, text) =
            http("$base/users/${store.uid}/apps/gauntlet:runQuery", "POST", q.toString())
        if (status == 403) return emptyList()
        if (status != 200) throw IOException("inbox: $status")
        val rows = JSONArray(text)
        val out = ArrayList<InboxItem>()
        for (i in 0 until rows.length()) {
            val d = rows.getJSONObject(i).optJSONObject("document") ?: continue
            val f = d.getJSONObject("fields")
            fun str(k: String) = f.optJSONObject(k)?.optString("stringValue", null)
            val created = f.optJSONObject("created")?.optString("timestampValue", null) ?: continue
            out.add(
                InboxItem(
                    id = d.getString("name").substringAfterLast('/'),
                    title = str("title") ?: "Gauntlet",
                    body = str("body") ?: "",
                    url = str("url"),
                    createdMs = java.time.Instant.parse(created).toEpochMilli(),
                    read = f.optJSONObject("read")?.optBoolean("booleanValue", false) ?: false,
                ),
            )
        }
        return out
    }
}
