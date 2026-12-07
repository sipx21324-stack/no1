package club.no1.tvlauncher

import android.app.Activity
import android.content.Context
import android.hardware.input.InputManager
import android.os.SystemClock
import android.view.KeyEvent
import android.view.View

/**
 * Puts the TV panel to sleep / wakes it when the box supports CEC or key injection.
 * Always shows the lock UI regardless. Sleep is best-effort on stock Android TV.
 */
object TvPower {
    fun sleep(activity: Activity) {
        inject(activity, KeyEvent.KEYCODE_SLEEP)
        inject(activity, KeyEvent.KEYCODE_POWER)
        tryCec(activity, powerOn = false)
    }

    fun wake(activity: Activity) {
        inject(activity, KeyEvent.KEYCODE_WAKEUP)
        tryCec(activity, powerOn = true)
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

    private fun tryCec(context: Context, powerOn: Boolean) {
        try {
            val clazz = Class.forName("android.hardware.hdmi.HdmiControlManager")
            val service = context.getSystemService("hdmi_control") ?: return
            if (powerOn) {
                val method = clazz.methods.firstOrNull { it.name == "setStandbyMode" && it.parameterTypes.size == 1 }
                method?.invoke(service, false)
            } else {
                val method = clazz.methods.firstOrNull { it.name == "setStandbyMode" && it.parameterTypes.size == 1 }
                method?.invoke(service, true)
                val off = clazz.methods.firstOrNull { it.name.contains("powerOff", ignoreCase = true) }
                off?.invoke(service)
            }
        } catch (_: Exception) {
        }
    }
}
