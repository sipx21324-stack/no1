package club.no1.tvlauncher

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.hardware.input.InputManager
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.KeyEvent
import java.util.concurrent.atomic.AtomicInteger

/**
 * Switches this R4G box onto the live PlayStation HDMI feed.
 * Hardware port 3 / CEC source HDMI300004 is the PS5 input on this set.
 */
object HdmiInput {
    private const val REALTEK_TV = "com.realtek.tv"
    private const val REALTEK_MAIN = "com.realtek.tv.MainActivity"
    private val CANDIDATES = listOf(
        Uri.parse("content://android.media.tv/cec_active_source"),
        Uri.parse(
            "content://android.media.tv/passthrough/" +
                "com.realtek.tv.passthrough/.hdmiinput.HDMITvInputService/HDMI300004"
        ),
        Uri.parse(
            "content://android.media.tv/passthrough/" +
                "com.realtek.tv.passthrough/.hdmiinput.HDMITvInputService/HW151520000"
        ),
    )

    private val handler = Handler(Looper.getMainLooper())
    private val generation = AtomicInteger(0)

    fun switchToPlaystation(context: Context) {
        val app = context.applicationContext
        val gen = generation.incrementAndGet()
        // Fire now and retry — Realtek sometimes ignores the first VIEW while
        // our lock activity is still finishing its UI transition.
        attemptSwitch(app)
        handler.postDelayed({ if (generation.get() == gen) attemptSwitch(app) }, 400)
        handler.postDelayed({ if (generation.get() == gen) attemptSwitch(app) }, 1200)
    }

    private fun attemptSwitch(context: Context) {
        for (uri in CANDIDATES) {
            try {
                val intent = Intent(Intent.ACTION_VIEW, uri).apply {
                    component = ComponentName(REALTEK_TV, REALTEK_MAIN)
                    addFlags(
                        Intent.FLAG_ACTIVITY_NEW_TASK or
                            Intent.FLAG_ACTIVITY_CLEAR_TOP or
                            Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED
                    )
                }
                context.startActivity(intent)
                return
            } catch (_: Exception) {
            }
        }
        try {
            val inputId =
                "com.realtek.tv.passthrough/.hdmiinput.HDMITvInputService/HDMI300004"
            val intent = Intent(Intent.ACTION_VIEW).apply {
                component = ComponentName(REALTEK_TV, REALTEK_MAIN)
                putExtra("android.intent.extra.TV_INPUT_ID", inputId)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            }
            context.startActivity(intent)
        } catch (_: Exception) {
            try {
                val fallback = Intent().apply {
                    component = ComponentName(REALTEK_TV, REALTEK_MAIN)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
                }
                context.startActivity(fallback)
            } catch (_: Exception) {
            }
        }
    }

    fun showLauncher(context: Context) {
        // Realtek + PS5 CEC reclaim HDMI. HOME bounce, then re-front NO1.
        // LockOverlay covers whatever stays underneath.
        val app = context.applicationContext
        val gen = generation.incrementAndGet()
        fun launch() {
            if (generation.get() != gen) return
            try {
                val intent = Intent(app, MainActivity::class.java).apply {
                    addFlags(
                        Intent.FLAG_ACTIVITY_NEW_TASK or
                            Intent.FLAG_ACTIVITY_REORDER_TO_FRONT or
                            Intent.FLAG_ACTIVITY_SINGLE_TOP or
                            Intent.FLAG_ACTIVITY_CLEAR_TOP
                    )
                }
                app.startActivity(intent)
            } catch (_: Exception) {
            }
        }
        inject(app, KeyEvent.KEYCODE_HOME)
        handler.postDelayed({ if (generation.get() == gen) inject(app, KeyEvent.KEYCODE_HOME) }, 200)
        handler.postDelayed({ launch() }, 600)
        handler.postDelayed({ launch() }, 1400)
        handler.postDelayed({ launch() }, 2800)
    }

    /** Cancel pending HOME / HDMI retries (e.g. when lock state flips). */
    fun cancelPending() {
        generation.incrementAndGet()
    }

    private fun inject(context: Context, code: Int) {
        try {
            val now = SystemClock.uptimeMillis()
            val down = KeyEvent(now, now, KeyEvent.ACTION_DOWN, code, 0)
            val up = KeyEvent(now, now, KeyEvent.ACTION_UP, code, 0)
            val im = context.getSystemService(Context.INPUT_SERVICE) as InputManager
            val method = InputManager::class.java.getMethod(
                "injectInputEvent",
                KeyEvent::class.java,
                Int::class.javaPrimitiveType
            )
            method.invoke(im, down, 0)
            method.invoke(im, up, 0)
        } catch (_: Exception) {
            try {
                Runtime.getRuntime().exec(arrayOf("input", "keyevent", code.toString())).waitFor()
            } catch (_: Exception) {
            }
        }
    }
}
