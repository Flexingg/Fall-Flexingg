package cc.randalls.gauntlet.background

import android.os.Build
import androidx.activity.result.ActivityResult
import androidx.health.connect.client.HealthConnectFeatures
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/**
 * The web layer's handle on the background job (src/lib/background.ts): hand it the account and the
 * challenges to keep fresh, ask Android for notifications and Health Connect for background reads.
 */
@CapacitorPlugin(
    name = "GauntletBackground",
    permissions =
        [
            Permission(
                strings = ["android.permission.POST_NOTIFICATIONS"],
                alias = BackgroundPlugin.NOTIFICATIONS,
            ),
        ],
)
class BackgroundPlugin : Plugin() {
    companion object {
        const val NOTIFICATIONS = "notifications"
    }

    private val scope = CoroutineScope(Dispatchers.Main)

    /** Save { apiKey, projectId, uid, refreshToken, notifications, healthSync, challenges } and start. */
    @PluginMethod
    fun configure(call: PluginCall) {
        val data = call.data
        val store = BackgroundStore(context)
        val wasConfigured = store.configured
        store.save(data)
        if (!store.configured) {
            call.reject("An account is required.", "bad_arguments")
            return
        }
        if (store.notifications || store.healthSync) BackgroundScheduler.start(context, !wasConfigured)
        else BackgroundScheduler.stop(context)
        call.resolve()
    }

    /** Signing out: forget the account and stop. */
    @PluginMethod
    fun stop(call: PluginCall) {
        BackgroundStore(context).clear()
        BackgroundScheduler.stop(context)
        call.resolve()
    }

    @PluginMethod
    fun status(call: PluginCall) {
        val store = BackgroundStore(context)
        val out = JSObject()
        out.put("configured", store.configured)
        out.put("notifications", store.notifications)
        out.put("healthSync", store.healthSync)
        out.put("notificationPermission", notificationPermission())
        out.put("lastRun", store.lastRun)
        val health = HealthReader(context)
        if (!health.available()) {
            out.put("healthBackground", "unavailable")
            call.resolve(out)
            return
        }
        scope.launch {
            try {
                val supported =
                    HealthConnectClient.getOrCreate(context)
                        .features
                        .getFeatureStatus(HealthConnectFeatures.FEATURE_READ_HEALTH_DATA_IN_BACKGROUND) ==
                        HealthConnectFeatures.FEATURE_STATUS_AVAILABLE
                out.put(
                    "healthBackground",
                    when {
                        !supported -> "unavailable"
                        HealthReader.BACKGROUND_PERMISSION in health.granted() -> "granted"
                        else -> "prompt"
                    },
                )
            } catch (e: Exception) {
                out.put("healthBackground", "unavailable")
            }
            call.resolve(out)
        }
    }

    // ---------- Notifications ----------

    @PluginMethod
    fun requestNotifications(call: PluginCall) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            getPermissionState(NOTIFICATIONS) != PermissionState.GRANTED
        ) {
            requestPermissionForAlias(NOTIFICATIONS, call, "notificationsResult")
            return
        }
        resolveGranted(call, notificationPermission() == "granted")
    }

    @PermissionCallback
    private fun notificationsResult(call: PluginCall) {
        resolveGranted(call, notificationPermission() == "granted")
    }

    private fun notificationPermission(): String =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            when (getPermissionState(NOTIFICATIONS)) {
                PermissionState.GRANTED -> "granted"
                PermissionState.DENIED -> "denied"
                else -> "prompt"
            }
        } else if (InboxNotifier.canNotify(context)) "granted" else "denied"

    // ---------- Health Connect: reading in the background ----------

    @PluginMethod
    fun requestHealthBackground(call: PluginCall) {
        if (!HealthReader(context).available()) {
            resolveGranted(call, false)
            return
        }
        val intent =
            PermissionController.createRequestPermissionResultContract()
                .createIntent(context, setOf(HealthReader.BACKGROUND_PERMISSION))
        startActivityForResult(call, intent, "healthBackgroundResult")
    }

    @ActivityCallback
    private fun healthBackgroundResult(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        val granted =
            PermissionController.createRequestPermissionResultContract()
                .parseResult(result.resultCode, result.data)
        resolveGranted(call, HealthReader.BACKGROUND_PERMISSION in granted)
    }

    private fun resolveGranted(call: PluginCall, granted: Boolean) {
        val out = JSObject()
        out.put("granted", granted)
        call.resolve(out)
    }
}
