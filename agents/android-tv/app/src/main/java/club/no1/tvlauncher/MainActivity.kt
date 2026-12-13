package club.no1.tvlauncher

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.KeyEvent
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject

class MainActivity : AppCompatActivity() {
    private lateinit var config: StationConfig
    private lateinit var api: ApiClient
    private val scope = CoroutineScope(Dispatchers.Main + Job())
    private val handler = Handler(Looper.getMainLooper())
    private var locked = true

    private lateinit var lockPanel: LinearLayout
    private lateinit var playingPanel: LinearLayout
    private lateinit var statusText: TextView
    private lateinit var networkText: TextView
    private lateinit var gamesText: TextView
    private lateinit var playingText: TextView
    private lateinit var usernameInput: EditText
    private lateinit var passwordInput: EditText

    private val stateReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            val json = intent?.getStringExtra(HeartbeatService.EXTRA_JSON) ?: return
            applyServerState(JSONObject(json))
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        if (Build.VERSION.SDK_INT >= 27) {
            setTurnScreenOn(true)
            setShowWhenLocked(true)
        }
        setContentView(R.layout.activity_main)

        lockPanel = findViewById(R.id.lockPanel)
        playingPanel = findViewById(R.id.playingPanel)
        statusText = findViewById(R.id.statusText)
        networkText = findViewById(R.id.networkText)
        gamesText = findViewById(R.id.gamesText)
        playingText = findViewById(R.id.playingText)
        usernameInput = findViewById(R.id.usernameInput)
        passwordInput = findViewById(R.id.passwordInput)

        try {
            config = StationConfig.load(this)
            api = ApiClient(this, config)
        } catch (error: Exception) {
            statusText.text = "station.json پیدا نشد — کنترل LAN هنوز فعال است: ${error.message}"
        }

        findViewById<Button>(R.id.loginButton).setOnClickListener { scope.launch { login() } }
        findViewById<Button>(R.id.logoutButton).setOnClickListener { scope.launch { logout() } }
        findViewById<Button>(R.id.endSessionButton).setOnClickListener { scope.launch { logout() } }
        findViewById<Button>(R.id.staffButton).setOnClickListener { askStaffExit() }

        showLocked("تلویزیون قفل است. Admin روی LAN می‌تواند باز/بسته کند.")
        // Start heartbeat after first frame so cold-start ANR cannot kill
        // the service before it reaches startForeground().
        window.decorView.post {
            LanControlServer.start(this)
            HeartbeatService.start(this)
            TvPower.wake(this)
            when (LanControlServer.overrideState(this)) {
                "open" -> applyServerState(
                    JSONObject().put("ok", true).put("lock", false).put("displayName", "LAN").put("lan", true)
                )
                "locked" -> showLocked("بسته از Admin (LAN)")
            }
        }
        intent?.getStringExtra(HeartbeatService.EXTRA_JSON)?.let {
            applyServerState(JSONObject(it))
        }
    }

    override fun onStart() {
        super.onStart()
        val filter = IntentFilter(HeartbeatService.ACTION_STATE)
        if (Build.VERSION.SDK_INT >= 33) {
            registerReceiver(stateReceiver, filter, RECEIVER_NOT_EXPORTED)
        } else {
            @Suppress("UnspecifiedRegisterReceiverFlag")
            registerReceiver(stateReceiver, filter)
        }
    }

    override fun onStop() {
        try {
            unregisterReceiver(stateReceiver)
        } catch (_: Exception) {
        }
        super.onStop()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        intent.getStringExtra(HeartbeatService.EXTRA_JSON)?.let {
            applyServerState(JSONObject(it))
        }
        TvPower.wake(this)
    }

    override fun onBackPressed() {
        // Keep kiosk locked. Staff exit uses the button + PIN.
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
        if (keyCode == KeyEvent.KEYCODE_HOME || keyCode == KeyEvent.KEYCODE_APP_SWITCH) {
            return true
        }
        return super.onKeyDown(keyCode, event)
    }

    private fun applyServerState(result: JSONObject) {
        updateNetwork()
        applyCatalog(result.optJSONObject("catalog"))
        val serverLocked = result.optBoolean("lock", true)
        if (!serverLocked) {
            val name = result.optString("displayName")
            val balance = result.optLong("balance")
            val wasLocked = locked
            locked = false
            lockPanel.visibility = View.GONE
            playingPanel.visibility = View.VISIBLE
            playingText.text = if (name.isNotBlank()) "در حال بازی · $name · مانده $balance" else "سشن از ERP باز شد"
            statusText.text = "باز"
            if (wasLocked) {
                TvPower.wake(this)
                HdmiInput.cancelPending()
                // Overlay is owned by HeartbeatService; switch HDMI here too.
                handler.post { HdmiInput.switchToPlaystation(this) }
            }
            return
        }
        if (!locked) {
            val msg = result.optString("error", "از ERP قفل شد.")
            showLocked(msg)
            TvPower.wake(this)
            // HeartbeatService owns overlay + leave-HDMI; avoid a second HOME race.
        } else if (statusText.text.isNullOrBlank() || statusText.text == "تلویزیون قفل است. برای بازی وارد شوید.") {
            // keep default locked copy unless server sent a specific error
            val err = result.optString("error")
            if (err.isNotBlank()) statusText.text = err
        }
    }

    private suspend fun login() {
        if (!::api.isInitialized) {
            showLocked("API آماده نیست — از Admin روی LAN باز کن.")
            return
        }
        val user = usernameInput.text.toString().trim()
        val pass = passwordInput.text.toString()
        val result = withContext(Dispatchers.IO) {
            api.post(
                "login",
                JSONObject().put("username", user).put("password", pass)
            )
        }
        passwordInput.setText("")
        applyServerState(result)
        if (result.optInt("_status") != 200 || result.optBoolean("lock", true)) {
            showLocked(result.optString("error", "ورود انجام نشد"))
        }
    }

    private suspend fun logout() {
        LanControlServer.applyOverride(this, locked = true)
        if (::api.isInitialized) {
            withContext(Dispatchers.IO) { api.post("logout") }
        }
        showLocked("قفل شد.")
        TvPower.wake(this)
    }

    private fun showLocked(message: String) {
        locked = true
        lockPanel.visibility = View.VISIBLE
        playingPanel.visibility = View.GONE
        statusText.text = message
        updateNetwork()
    }

    private fun updateNetwork() {
        if (!::api.isInitialized || !::config.isInitialized) return
        val ips = api.localIps().joinToString(", ").ifBlank { "—" }
        val mode = when (api.linkMode) {
            "lan" -> "شبکه داخلی"
            "wan" -> "اینترنت"
            else -> "آفلاین"
        }
        networkText.text = "ایستگاه: ${config.stationCode}\n$mode · ${api.activeServer}\nIP: $ips"
    }

    private fun applyCatalog(catalog: JSONObject?) {
        if (catalog == null) {
            gamesText.text = "فهرست بازی از ERP نیامد."
            return
        }
        val categories = catalog.optJSONArray("categories") ?: return
        val lines = mutableListOf<String>()
        for (i in 0 until categories.length()) {
            val category = categories.getJSONObject(i)
            val games = category.optJSONArray("games")
            val names = mutableListOf<String>()
            if (games != null) {
                for (g in 0 until games.length()) {
                    names += games.getJSONObject(g).optString("name")
                }
            }
            lines += "${category.optString("nameFa")}: ${names.joinToString("، ").ifBlank { "—" }}"
        }
        gamesText.text = lines.joinToString("\n").ifBlank { "بازی‌ای ثبت نشده است." }
    }

    private fun askStaffExit() {
        if (!::config.isInitialized) {
            Toast.makeText(this, "station.json نیست", Toast.LENGTH_SHORT).show()
            return
        }
        val input = EditText(this).apply {
            hint = getString(R.string.staff_pin_hint)
            inputType = android.text.InputType.TYPE_CLASS_TEXT or android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD
        }
        AlertDialog.Builder(this)
            .setTitle(R.string.staff_exit)
            .setView(input)
            .setPositiveButton(R.string.confirm) { _, _ ->
                if (input.text.toString() == config.staffPin) {
                    stopService(Intent(this, HeartbeatService::class.java))
                    finishAffinity()
                } else {
                    Toast.makeText(this, "رمز اشتباه است", Toast.LENGTH_SHORT).show()
                }
            }
            .setNegativeButton(android.R.string.cancel, null)
            .show()
    }
}
