package club.no1.tvlauncher

import android.app.Activity
import android.content.Context
import android.hardware.input.InputManager
import android.os.SystemClock
import android.view.KeyEvent
import android.view.View

/**
 * Blanks or wakes the panel without cutting the box off the network.
 * KEYCODE_POWER and CEC standby on this R4G drop Wi-Fi, so the ERP
 * would no longer be able to reach the station.
 */
object TvPower {
    fun sleep(activity: Activity) {
        inject(activity, KeyEvent.KEYCODE_SLEEP)
    }

    fun wake(activity: Activity) {
        if (android.os.Build.VERSION.SDK_INT >= 27) {
            activity.setTurnScreenOn(true)
            activity.setShowWhenLocked(true)
        }
        val pm = activity.getSystemService(Context.POWER_SERVICE) as android.os.PowerManager
        @Suppress("DEPRECATION")
        val bright = pm.newWakeLock(
            android.os.PowerManager.SCREEN_BRIGHT_WAKE_LOCK or android.os.PowerManager.ACQUIRE_CAUSES_WAKEUP,
            "no1:tv-wake"
        )
        bright.acquire(4_000)
        // Do not inject KEYCODE_WAKEUP on this R4G: it hands the panel
        // back to HDMI/CEC (PS5) and the ERP lock/open UI disappears.
        activity.window.addFlags(
            android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON or
                android.view.WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON or
                android.view.WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
        )
        activity.window.decorView.systemUiVisibility =
            View.SYSTEM_UI_FLAG_FULLSCREEN or
                View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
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
