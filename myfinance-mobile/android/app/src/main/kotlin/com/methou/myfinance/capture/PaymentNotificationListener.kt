package com.methou.myfinance.capture

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.util.Log
import org.json.JSONObject
import java.io.File

/**
 * Collects the notifications of payment apps (Google Wallet, Samsung Wallet,
 * Trade Republic…) so the Dart side can send them to the server.
 *
 * Runs only once the user has allowed "Notification access" for MyFinance in
 * Android's settings, and records nothing unless "Send my payment
 * notifications" is on in the app. Android hands it every notification; it
 * keeps only those of the apps listed in [CaptureFiles.apps], which the app
 * fetches from the server.
 *
 * Deliberately does no networking and holds no credentials: it appends one
 * JSON line per notification to a queue file, and the Dart side (which has
 * the access key) sends that file. See lib/bridge/payment_capture.dart.
 */
class PaymentNotificationListener : NotificationListenerService() {

    override fun onNotificationPosted(sbn: StatusBarNotification) {
        try {
            val files = CaptureFiles(filesDir)
            if (!files.isEnabled()) return
            if (sbn.packageName !in files.apps()) return
            val n = sbn.notification ?: return
            // A group summary repeats the notifications it groups.
            if (n.flags and Notification.FLAG_GROUP_SUMMARY != 0) return

            val extras = n.extras
            fun text(key: String): String? =
                extras?.getCharSequence(key)?.toString()?.takeIf { it.isNotBlank() }

            val line = JSONObject()
                .put("package", sbn.packageName)
                .put("title", text(Notification.EXTRA_TITLE) ?: JSONObject.NULL)
                .put("text", text(Notification.EXTRA_TEXT) ?: JSONObject.NULL)
                .put("big_text", text(Notification.EXTRA_BIG_TEXT) ?: JSONObject.NULL)
                .put("sub_text", text(Notification.EXTRA_SUB_TEXT) ?: JSONObject.NULL)
                .put("posted_at", sbn.postTime)
                .put("key", sbn.key)
            files.append(line.toString())
        } catch (e: Exception) {
            // Never let one odd notification stop the listener.
            Log.w(TAG, "Could not record a notification", e)
        }
    }

    companion object {
        private const val TAG = "PaymentCapture"
    }
}

/**
 * The files shared with the Dart side, in the app's private storage
 * (`getApplicationSupportDirectory()` in Dart is this `filesDir`).
 *
 * - `capture/enabled`: present when the user turned collection on.
 * - `capture/apps.txt`: one package per line; [DEFAULT_APPS] until the app
 *   has fetched the server's list.
 * - `capture/queue.jsonl`: notifications waiting to be sent. Dart renames it
 *   before reading, so an append never lands in a file being sent.
 */
class CaptureFiles(filesDir: File) {
    private val dir = File(filesDir, "capture")

    fun isEnabled(): Boolean = File(dir, "enabled").exists()

    fun apps(): Set<String> {
        val file = File(dir, "apps.txt")
        if (!file.exists()) return DEFAULT_APPS
        val listed = file.readLines().map { it.trim() }.filter { it.isNotEmpty() }.toSet()
        return listed.ifEmpty { DEFAULT_APPS }
    }

    fun append(jsonLine: String) {
        synchronized(LOCK) {
            dir.mkdirs()
            File(dir, "queue.jsonl").appendText(jsonLine.replace('\n', ' ') + "\n")
        }
    }

    companion object {
        private val LOCK = Any()
        val DEFAULT_APPS = setOf(
            "com.google.android.apps.walletnfcrel",
            "com.samsung.android.spay",
            "de.traderepublic.app",
        )
    }
}
