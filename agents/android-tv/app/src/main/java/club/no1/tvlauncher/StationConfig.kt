package club.no1.tvlauncher

import android.content.Context
import org.json.JSONObject
import java.io.File

data class StationConfig(
    val server: String,
    val lanServer: String,
    val stationCode: String,
    val token: String,
    val staffPin: String,
) {
    companion object {
        fun load(context: Context): StationConfig {
            val candidates = listOf(
                File(context.filesDir, "station.json"),
                File(context.getExternalFilesDir(null), "station.json"),
                File("/sdcard/Download/NO1-station.json"),
                File("/sdcard/Download/station.json"),
            )
            val fromDisk = candidates.firstOrNull { it.exists() }
            val text = when {
                fromDisk != null -> fromDisk.readText()
                else -> context.assets.open("station.json").bufferedReader().use { it.readText() }
            }
            val json = JSONObject(text)
            return StationConfig(
                server = json.optString("server").trimEnd('/'),
                lanServer = json.optString("lanServer").trimEnd('/'),
                stationCode = json.optString("stationCode"),
                token = json.optString("token"),
                staffPin = json.optString("staffPin"),
            )
        }
    }
}
