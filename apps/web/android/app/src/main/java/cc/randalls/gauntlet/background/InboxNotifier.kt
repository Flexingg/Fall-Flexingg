package cc.randalls.gauntlet.background

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import cc.randalls.gauntlet.MainActivity
import cc.randalls.gauntlet.R

/** Shows inbox items as phone notifications; a tap opens the app at the item's page. */
object InboxNotifier {
    const val CHANNEL_ID = "gauntlet"
    private const val ORIGIN = "https://gauntlet.cor925.com"

    fun canNotify(context: Context): Boolean =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU)
            context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) ==
                PackageManager.PERMISSION_GRANTED
        else NotificationManagerCompat.from(context).areNotificationsEnabled()

    private fun ensureChannel(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = context.getSystemService(NotificationManager::class.java) ?: return
        if (nm.getNotificationChannel(CHANNEL_ID) != null) return
        val channel =
            NotificationChannel(CHANNEL_ID, "Gauntlet", NotificationManager.IMPORTANCE_DEFAULT)
        channel.description = "Lead changes, results, invites, nudges and friend requests"
        nm.createNotificationChannel(channel)
    }

    fun show(context: Context, item: CloudClient.InboxItem) {
        if (!canNotify(context)) return
        ensureChannel(context)
        var page = item.url?.takeIf { it.isNotEmpty() } ?: "/notifications"
        if (!page.startsWith("/")) page = "/$page"
        // An explicit VIEW intent: Capacitor's App plugin turns it into "appUrlOpen", which the
        // web layer maps to a screen (NativeBridge in App.tsx).
        val open =
            Intent(Intent.ACTION_VIEW, Uri.parse(ORIGIN + page)).apply {
                setClass(context, MainActivity::class.java)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            }
        val code = item.id.hashCode()
        val tap =
            PendingIntent.getActivity(
                context,
                code,
                open,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
        val n =
            NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_gauntlet)
                .setContentTitle(item.title)
                .setContentText(item.body)
                .setStyle(NotificationCompat.BigTextStyle().bigText(item.body))
                .setAutoCancel(true)
                .setContentIntent(tap)
                .setPriority(NotificationCompat.PRIORITY_DEFAULT)
                .build()
        try {
            NotificationManagerCompat.from(context).notify(code, n)
        } catch (e: SecurityException) {
            // Notifications were switched off between the check and now.
        }
    }
}
