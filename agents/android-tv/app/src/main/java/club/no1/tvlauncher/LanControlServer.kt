package club.no1.tvlauncher

import android.content.Context
import android.content.Intent
import android.os.Process
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Tiny HTTP server on :17891 so NO1 Admin can open/close this TV over LAN
 * without ERP / internet.
 */
object LanControlServer {
    const val PORT = 17891
    const val PREFS = "no1_lan"
    const val KEY_OVERRIDE = "lan_override" // "open" | "locked" | ""
    const val KEY_GUEST = "lan_guest"
    const val KEY_MINUTES = "lan_minutes"

    const val ACTION_LAN = "club.no1.tvlauncher.LAN_SESSION"
    const val EXTRA_LOCKED = "locked"
    const val EXTRA_GUEST = "guest"
    const val EXTRA_MINUTES = "minutes"

    private val running = AtomicBoolean(false)
    private var server: ServerSocket? = null
    private val pool = Executors.newCachedThreadPool()

    fun start(context: Context) {
        if (!running.compareAndSet(false, true)) return
        val app = context.applicationContext
        pool.execute {
            try {
                val ss = ServerSocket()
                ss.reuseAddress = true
                ss.bind(InetSocketAddress(PORT))
                server = ss
                while (running.get()) {
                    val socket = try {
                        ss.accept()
                    } catch (_: Exception) {
                        break
                    }
                    pool.execute { handle(app, socket) }
                }
            } catch (_: Exception) {
                running.set(false)
            }
        }
    }

    fun stop() {
        running.set(false)
        try {
            server?.close()
        } catch (_: Exception) {
        }
        server = null
    }

    fun overrideState(context: Context): String {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getString(KEY_OVERRIDE, "") ?: ""
    }

    fun clearOverride(context: Context) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString(KEY_OVERRIDE, "")
            .apply()
    }

    fun applyOverride(context: Context, locked: Boolean, guest: String = "", minutes: Int = 0) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString(KEY_OVERRIDE, if (locked) "locked" else "open")
            .putString(KEY_GUEST, guest)
            .putInt(KEY_MINUTES, minutes)
            .apply()
        context.sendBroadcast(
            Intent(ACTION_LAN).setPackage(context.packageName)
                .putExtra(EXTRA_LOCKED, locked)
                .putExtra(EXTRA_GUEST, guest)
                .putExtra(EXTRA_MINUTES, minutes)
        )
        // Also poke heartbeat UI path.
        val json = JSONObject()
            .put("ok", true)
            .put("lock", locked)
            .put("floorState", if (locked) "locked" else "open")
            .put("displayName", if (locked) "" else guest.ifBlank { "LAN" })
            .put("lan", true)
        context.sendBroadcast(
            Intent(HeartbeatService.ACTION_STATE).setPackage(context.packageName)
                .putExtra(HeartbeatService.EXTRA_LOCK, locked)
                .putExtra(HeartbeatService.EXTRA_JSON, json.toString())
        )
        if (locked) {
            LockOverlay.show(context, "بسته شد از Admin (LAN)")
            HdmiInput.showLauncher(context)
        } else {
            LockOverlay.hide(context)
            HdmiInput.switchToPlaystation(context)
        }
    }

    private fun handle(context: Context, socket: Socket) {
        try {
            socket.soTimeout = 4000
            val reader = BufferedReader(InputStreamReader(socket.getInputStream(), Charsets.UTF_8))
            val requestLine = reader.readLine() ?: return
            val parts = requestLine.split(" ")
            if (parts.size < 2) return
            val method = parts[0].uppercase()
            val path = parts[1].substringBefore('?').trimEnd('/').ifBlank { "/" }.lowercase()

            var contentLength = 0
            while (true) {
                val line = reader.readLine() ?: break
                if (line.isEmpty()) break
                if (line.startsWith("Content-Length:", ignoreCase = true)) {
                    contentLength = line.substringAfter(':').trim().toIntOrNull() ?: 0
                }
            }
            val body = if (contentLength > 0) {
                val buf = CharArray(contentLength)
                var read = 0
                while (read < contentLength) {
                    val n = reader.read(buf, read, contentLength - read)
                    if (n < 0) break
                    read += n
                }
                String(buf, 0, read)
            } else ""

            when {
                method == "OPTIONS" -> write(socket, 204, "{}")
                method == "GET" && path in listOf("/", "/no1", "/health", "/discover", "/status") -> {
                    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                    val override = prefs.getString(KEY_OVERRIDE, "") ?: ""
                    val locked = when (override) {
                        "open" -> false
                        "locked" -> true
                        else -> true
                    }
                    val cfg = try {
                        StationConfig.load(context)
                    } catch (_: Exception) {
                        null
                    }
                    val json = JSONObject()
                        .put("app", "no1-launcher")
                        .put("kind", "tv")
                        .put("version", "2")
                        .put("hostname", android.os.Build.MODEL)
                        .put("stationCode", cfg?.stationCode ?: "")
                        .put("configured", cfg != null)
                        .put("discoveryPort", PORT)
                        .put("locked", locked)
                        .put("floorState", if (locked) "locked" else "open")
                        .put("guest", prefs.getString(KEY_GUEST, "") ?: "")
                        .put("minutes", prefs.getInt(KEY_MINUTES, 0))
                        .put("lanControl", true)
                        .put("pid", Process.myPid())
                    write(socket, 200, json.toString())
                }
                method == "POST" && path in listOf("/session", "/open", "/close") -> {
                    var action = when (path) {
                        "/open" -> "open"
                        "/close" -> "close"
                        else -> ""
                    }
                    var guest = "مهمان"
                    var minutes = 60
                    if (body.isNotBlank()) {
                        try {
                            val j = JSONObject(body)
                            if (j.has("action")) action = j.optString("action", action)
                            if (j.has("guestName")) guest = j.optString("guestName", guest)
                            if (j.has("guest")) guest = j.optString("guest", guest)
                            if (j.has("minutes")) minutes = j.optInt("minutes", minutes)
                        } catch (_: Exception) {
                        }
                    }
                    action = action.trim().lowercase()
                    when (action) {
                        "open", "unlock" -> {
                            applyOverride(context, locked = false, guest = guest, minutes = minutes)
                            write(
                                socket, 200,
                                JSONObject().put("ok", true).put("locked", false)
                                    .put("floorState", "open").put("guest", guest)
                                    .put("minutes", minutes).toString()
                            )
                        }
                        "close", "lock" -> {
                            applyOverride(context, locked = true)
                            write(
                                socket, 200,
                                JSONObject().put("ok", true).put("locked", true)
                                    .put("floorState", "locked").toString()
                            )
                        }
                        else -> write(
                            socket, 400,
                            JSONObject().put("error", "action open|close required").toString()
                        )
                    }
                }
                else -> write(socket, 404, JSONObject().put("error", "not found").toString())
            }
        } catch (_: Exception) {
        } finally {
            try {
                socket.close()
            } catch (_: Exception) {
            }
        }
    }

    private fun write(socket: Socket, code: Int, body: String) {
        val bytes = body.toByteArray(Charsets.UTF_8)
        val reason = when (code) {
            200 -> "OK"
            204 -> "No Content"
            400 -> "Bad Request"
            else -> "Error"
        }
        val header = buildString {
            append("HTTP/1.1 $code $reason\r\n")
            append("Content-Type: application/json; charset=utf-8\r\n")
            append("Access-Control-Allow-Origin: *\r\n")
            append("Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n")
            append("Access-Control-Allow-Headers: Content-Type\r\n")
            append("Connection: close\r\n")
            append("Content-Length: ${bytes.size}\r\n")
            append("\r\n")
        }
        val out = socket.getOutputStream()
        OutputStreamWriter(out, Charsets.UTF_8).apply {
            write(header)
            flush()
        }
        if (code != 204) out.write(bytes)
        out.flush()
    }
}
