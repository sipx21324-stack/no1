package club.no1.tvlauncher

import android.content.Context
import android.net.ConnectivityManager
import android.net.LinkProperties
import android.os.Build
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.net.Inet4Address
import java.util.concurrent.TimeUnit

class ApiClient(private val context: Context, private val config: StationConfig) {
    private val http = OkHttpClient.Builder()
        .connectTimeout(2, TimeUnit.SECONDS)
        .readTimeout(4, TimeUnit.SECONDS)
        .writeTimeout(4, TimeUnit.SECONDS)
        .retryOnConnectionFailure(true)
        .build()

    var activeServer: String = config.server.ifBlank { config.lanServer }
        private set
    var linkMode: String = if (activeServer.isNotBlank()) "wan" else "offline"
        private set

    private fun preferServer(): String {
        if (config.lanServer.isNotBlank() && (linkMode == "lan" || activeServer == config.lanServer)) {
            return config.lanServer
        }
        if (config.server.isNotBlank()) return config.server
        return config.lanServer
    }

    fun localIps(): List<String> {
        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val ips = linkedSetOf<String>()
        if (Build.VERSION.SDK_INT >= 23) {
            for (network in cm.allNetworks) {
                val lp: LinkProperties = cm.getLinkProperties(network) ?: continue
                for (addr in lp.linkAddresses) {
                    val ip = addr.address
                    if (ip is Inet4Address && !ip.isLoopbackAddress) {
                        ips += ip.hostAddress ?: continue
                    }
                }
            }
        }
        return ips.toList()
    }

    fun post(action: String, extra: JSONObject = JSONObject()): JSONObject {
        val candidates = linkedSetOf<String>()
        preferServer().takeIf { it.isNotBlank() }?.let(candidates::add)
        config.lanServer.takeIf { it.isNotBlank() }?.let(candidates::add)
        config.server.takeIf { it.isNotBlank() }?.let(candidates::add)
        if (candidates.isEmpty()) {
            linkMode = "offline"
            return JSONObject(mapOf("ok" to false, "error" to "سرور در دسترس نیست", "lock" to true))
        }

        var lastError = "سرور در دسترس نیست"
        for (base in candidates) {
            try {
                val body = JSONObject()
                    .put("action", action)
                    .put("stationCode", config.stationCode)
                    .put("token", config.token)
                    .put("hostname", Build.MODEL)
                    .put("os", "android-tv")
                    .put("localIps", JSONArray(localIps()))
                    .put("linkMode", if (base == config.lanServer) "lan" else "wan")
                    .put("launcherVersion", "2")
                extra.keys().forEach { key -> body.put(key, extra.get(key)) }

                val req = Request.Builder()
                    .url("$base/api/gamenet/agent")
                    .post(body.toString().toRequestBody("application/json; charset=utf-8".toMediaType()))
                    .build()
                http.newCall(req).execute().use { res ->
                    val text = res.body?.string().orEmpty()
                    activeServer = base
                    linkMode = if (base == config.lanServer) "lan" else "wan"
                    return try {
                        JSONObject(text).put("_status", res.code)
                    } catch (_: Exception) {
                        JSONObject(mapOf("error" to text, "lock" to true, "_status" to res.code))
                    }
                }
            } catch (error: Exception) {
                lastError = error.message ?: lastError
            }
        }
        linkMode = "offline"
        return JSONObject(mapOf("ok" to false, "error" to lastError, "lock" to true))
    }
}
