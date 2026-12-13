package club.no1.tvlauncher

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import org.json.JSONObject

/**
 * Keeps ERP heartbeat alive even when MainActivity is covered by HDMI/Realtek
 * or killed after a cold-start ANR dialog.
 */
class HeartbeatService : Service() {
    private val handler = Handler(Looper.getMainLooper())
    private var api: ApiClient? = null
    private var config: StationConfig? = null
    private var cpuLock: PowerManager.WakeLock? = null
    private var lastLock: Boolean? = null
    private var lockBeat: Int = 0

    private val tick = object : Runnable {
        override fun run() {
            Thread {
                try {
                    // LAN Admin override wins over ERP while set.
                    val override = LanControlServer.overrideState(this@HeartbeatService)
                    if (override == "open" || override == "locked") {
                        val locked = override == "locked"
                        val guest = getSharedPreferences(LanControlServer.PREFS, MODE_PRIVATE)
                            .getString(LanControlServer.KEY_GUEST, "") ?: ""
                        val json = JSONObject()
                            .put("ok", true)
                            .put("lock", locked)
                            .put("floorState", if (locked) "locked" else "open")
                            .put("displayName", if (locked) "" else guest.ifBlank { "LAN" })
                            .put("lan", true)
                        handler.post { applyResult(json) }
                        return@Thread
                    }
                    val client = api ?: return@Thread
                    val result = client.post("heartbeat")
                    handler.post { applyResult(result) }
                } catch (_: Exception) {
                } finally {
                    handler.postDelayed(this, INTERVAL_MS)
                }
            }.start()
        }
    }

    override fun onCreate() {
        super.onCreate()
        createChannel()
        startForeground(NOTIF_ID, buildNotification("در حال اتصال به ERP…"))
        @Suppress("DEPRECATION")
        cpuLock = (getSystemService(POWER_SERVICE) as PowerManager)
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "no1:heartbeat")
            .apply { setReferenceCounted(false); acquire() }
        try {
            config = StationConfig.load(this)
            api = ApiClient(this, config!!)
        } catch (_: Exception) {
            // Still run LAN control even without station.json.
        }
        LanControlServer.start(this)
        handler.post(tick)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        startForeground(NOTIF_ID, buildNotification("ضربان ایستگاه ${config?.stationCode ?: ""}"))
        return START_STICKY
    }

    override fun onDestroy() {
        handler.removeCallbacks(tick)
        cpuLock?.let { if (it.isHeld) it.release() }
        // keep LAN server for Admin even if service restarts; stop only with process
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun applyResult(result: JSONObject) {
        val locked = result.optBoolean("lock", true)
        val status = if (locked) {
            result.optString("error").ifBlank { "قفل" }
        } else {
            val name = result.optString("displayName")
            if (name.isNotBlank()) "باز · $name" else "باز · سشن از ERP"
        }
        val nm = getSystemService(NOTIFICATION_SERVICE) as NotificationManager
        nm.notify(NOTIF_ID, buildNotification("ایستگاه ${config?.stationCode}: $status"))

        val changed = lastLock == null || lastLock != locked
        lastLock = locked
        sendBroadcast(
            Intent(ACTION_STATE).setPackage(packageName)
                .putExtra(EXTRA_LOCK, locked)
                .putExtra(EXTRA_JSON, result.toString())
        )

        if (locked) {
            // PS5 CEC reclaims HDMI under us — keep a lock overlay on top.
            LockOverlay.show(this, status)
            if (changed) {
                lockBeat = 0
                HdmiInput.cancelPending()
                bringUiToFront(result)
            } else if (++lockBeat % 3 == 0) {
                // Re-assert leave-HDMI every ~15s while locked.
                HdmiInput.showLauncher(this)
            }
        } else {
            lockBeat = 0
            HdmiInput.cancelPending()
            LockOverlay.hide(this)
            if (changed) {
                // Open session: jump straight to the PlayStation HDMI input.
                HdmiInput.switchToPlaystation(this)
            }
        }
    }

    private fun bringUiToFront(result: JSONObject) {
        HdmiInput.showLauncher(this)
        val launch = Intent(this, MainActivity::class.java).apply {
            addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK or
                    Intent.FLAG_ACTIVITY_REORDER_TO_FRONT or
                    Intent.FLAG_ACTIVITY_SINGLE_TOP or
                    Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED
            )
            putExtra(EXTRA_JSON, result.toString())
        }
        try {
            startActivity(launch)
        } catch (_: Exception) {
        }
        try {
            val pi = PendingIntent.getActivity(
                this,
                2,
                launch,
                PendingIntent.FLAG_UPDATE_CURRENT or
                    (if (Build.VERSION.SDK_INT >= 23) PendingIntent.FLAG_IMMUTABLE else 0)
            )
            val builder = if (Build.VERSION.SDK_INT >= 26) {
                Notification.Builder(this, CHANNEL_ID)
            } else {
                @Suppress("DEPRECATION")
                Notification.Builder(this)
            }
            val n = builder
                .setContentTitle("قفل شد")
                .setContentText("ایستگاه ${config?.stationCode}")
                .setSmallIcon(android.R.drawable.ic_menu_compass)
                .setContentIntent(pi)
                .setFullScreenIntent(pi, true)
                .setAutoCancel(true)
                .build()
            val nm = getSystemService(NOTIFICATION_SERVICE) as NotificationManager
            nm.notify(NOTIF_ID + 1, n)
        } catch (_: Exception) {
        }
    }

    private fun createChannel() {
        if (Build.VERSION.SDK_INT < 26) return
        val channel = NotificationChannel(CHANNEL_ID, "NO1 Station", NotificationManager.IMPORTANCE_LOW)
        channel.description = "سینک قفل و باز ERP"
        val nm = getSystemService(NOTIFICATION_SERVICE) as NotificationManager
        nm.createNotificationChannel(channel)
    }

    private fun buildNotification(text: String): Notification {
        val launch = Intent(this, MainActivity::class.java)
        val pi = PendingIntent.getActivity(
            this, 0, launch,
            PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 23) PendingIntent.FLAG_IMMUTABLE else 0)
        )
        val builder = if (Build.VERSION.SDK_INT >= 26) {
            Notification.Builder(this, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }
        return builder
            .setContentTitle("NO1 PS5 TV")
            .setContentText(text)
            .setSmallIcon(android.R.drawable.ic_menu_compass)
            .setContentIntent(pi)
            .setOngoing(true)
            .build()
    }

    companion object {
        const val INTERVAL_MS = 5_000L
        const val CHANNEL_ID = "no1_station"
        const val NOTIF_ID = 1001
        const val ACTION_STATE = "club.no1.tvlauncher.STATE"
        const val EXTRA_LOCK = "lock"
        const val EXTRA_JSON = "json"

        fun start(context: Context) {
            val intent = Intent(context, HeartbeatService::class.java)
            if (Build.VERSION.SDK_INT >= 26) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
        }
    }
}
