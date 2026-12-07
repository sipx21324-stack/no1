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
        .connectTimeout(4, TimeUnit.SECONDS)
        .readTimeout(8, TimeUnit.SECONDS)
        .build()

    var activeServer: String = config.server
        private set
    var linkMode: String = "offline"
        private set

    fun pickServer() {
        if (config.lanServer.isNotBlank() && health(config.lanServer)) {
            activeServer = config.lanServer
            linkMode = "lan"
            return
        }
        if (health(config.server)) {
            activeServer = config.server
            linkMode = "wan"
            return
        }
        linkMode = "offline"
    }

    private fun health(base: String): Boolean {
        return try {
            val req = Request.Builder().url("$base/api/health").get().build()
            http.newCall(req).execute().use { it.isSuccessful }
        } catch (_: Exception) {
            false
        }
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
        pickServer()
        if (linkMode == "offline") {
            return JSONObject(mapOf("ok" to false, "error" to "سرور در دسترس نیست", "lock" to true))
        }
        val body = JSONObject()
            .put("action", action)
            .put("stationCode", config.stationCode)
            .put("token", config.token)
            .put("hostname", Build.MODEL)
            .put("os", "android-tv")
            .put("localIps", JSONArray(localIps()))
            .put("linkMode", linkMode)
            .put("launcherVersion", "1")
        extra.keys().forEach { key -> body.put(key, extra.get(key)) }

        val req = Request.Builder()
            .url("$activeServer/api/gamenet/agent")
            .post(body.toString().toRequestBody("application/json; charset=utf-8".toMediaType()))
            .build()
        http.newCall(req).execute().use { res ->
            val text = res.body?.string().orEmpty()
            return try {
                JSONObject(text).put("_status", res.code)
            } catch (_: Exception) {
                JSONObject(mapOf("error" to text, "lock" to true, "_status" to res.code))
            }
        }
    }
}
