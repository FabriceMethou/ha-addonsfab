package com.methou.myfinance

import android.content.ComponentName
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.FileProvider
import java.io.File
import java.security.MessageDigest
import com.methou.myfinance.capture.PaymentNotificationListener
import io.flutter.embedding.android.FlutterFragmentActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

/**
 * Hosts the Flutter app.
 *
 * Extends FlutterFragmentActivity rather than FlutterActivity because
 * local_auth shows the biometric prompt through AndroidX BiometricPrompt, which
 * needs a FragmentActivity. With the plain FlutterActivity the app compiles and
 * runs fine and then throws the first time someone is asked to unlock — a
 * failure that only appears on a device, and only on that one code path.
 */
class MainActivity : FlutterFragmentActivity() {

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        // Payment capture: whether Android lets the listener read
        // notifications, and a way to the screen where the user allows it.
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "com.methou.myfinance/capture")
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "hasAccess" -> result.success(
                        NotificationManagerCompat.getEnabledListenerPackages(this)
                            .contains(packageName)
                    )
                    "openAccessSettings" -> {
                        val component = ComponentName(this, PaymentNotificationListener::class.java)
                        val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                            Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS)
                                .putExtra(
                                    Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME,
                                    component.flattenToString(),
                                )
                        } else {
                            Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)
                        }
                        try {
                            startActivity(intent)
                        } catch (e: Exception) {
                            // Some phones lack the detail screen: open the list.
                            startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
                        }
                        result.success(null)
                    }
                    else -> result.notImplemented()
                }
            }

        // Updates from the user's own server (lib/bridge/app_update.dart).
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "com.methou.myfinance/update")
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "versionCode" -> {
                        val info = packageManager.getPackageInfo(packageName, 0)
                        val code = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                            info.longVersionCode
                        } else {
                            @Suppress("DEPRECATION") info.versionCode.toLong()
                        }
                        result.success(code)
                    }
                    "install" -> {
                        val path = call.argument<String>("path")!!
                        val expected = call.argument<String>("sha256")!!.lowercase()
                        val file = File(path)
                        // The file must be exactly the one the server offered.
                        if (sha256(file) != expected) {
                            file.delete()
                            result.error("checksum", "The download is damaged. Try again.", null)
                            return@setMethodCallHandler
                        }
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
                            !packageManager.canRequestPackageInstalls()
                        ) {
                            // Android asks once to allow installs from MyFinance.
                            startActivity(
                                Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                    Uri.parse("package:$packageName"))
                            )
                            result.success("permission")
                            return@setMethodCallHandler
                        }
                        val uri = FileProvider.getUriForFile(this, "$packageName.updates", file)
                        startActivity(
                            Intent(Intent.ACTION_VIEW)
                                .setDataAndType(uri, "application/vnd.android.package-archive")
                                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        )
                        result.success("installing")
                    }
                    else -> result.notImplemented()
                }
            }
    }

    private fun sha256(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val buffer = ByteArray(1 shl 16)
            while (true) {
                val n = input.read(buffer)
                if (n < 0) break
                digest.update(buffer, 0, n)
            }
        }
        return digest.digest().joinToString("") { "%02x".format(it) }
    }
}
