package club.no1.tvlauncher

import android.content.Context
import android.graphics.Color
import android.graphics.PixelFormat
import android.os.Build
import android.provider.Settings
import android.view.Gravity
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView

/**
 * Full-screen overlay shown while ERP locks the station.
 * PS5 CEC keeps reclaiming Realtek HDMI underneath; this stays on top
 * without needing FORCE_STOP_PACKAGES.
 */
object LockOverlay {
    @Volatile
    private var view: FrameLayout? = null

    fun canDraw(context: Context): Boolean {
        return if (Build.VERSION.SDK_INT >= 23) {
            Settings.canDrawOverlays(context)
        } else {
            true
        }
    }

    fun show(context: Context, message: String) {
        val app = context.applicationContext
        if (!canDraw(app)) return
        val wm = app.getSystemService(Context.WINDOW_SERVICE) as WindowManager
        synchronized(this) {
            val existing = view
            if (existing != null) {
                val status = existing.findViewWithTag<TextView>("status")
                status?.text = message
                return
            }
            val root = FrameLayout(app).apply {
                setBackgroundColor(Color.parseColor("#E6101010"))
                // Must stay non-focusable: a focusable overlay in :heartbeat
                // causes InputDispatcher ANR and a 30-minute service backoff.
                isClickable = false
                isFocusable = false
            }
            val col = LinearLayout(app).apply {
                orientation = LinearLayout.VERTICAL
                gravity = Gravity.CENTER_HORIZONTAL
                setPadding(48, 48, 48, 48)
            }
            val title = TextView(app).apply {
                text = "NO1 TECH CLUB"
                setTextColor(Color.parseColor("#E53935"))
                textSize = 34f
                gravity = Gravity.CENTER
            }
            val status = TextView(app).apply {
                tag = "status"
                text = message
                setTextColor(Color.WHITE)
                textSize = 20f
                gravity = Gravity.CENTER
                setPadding(0, 32, 0, 0)
            }
            val hint = TextView(app).apply {
                text = "تلویزیون قفل است. برای بازی از ERP باز کنید."
                setTextColor(Color.parseColor("#AAAAAA"))
                textSize = 15f
                gravity = Gravity.CENTER
                setPadding(0, 24, 0, 0)
            }
            col.addView(title)
            col.addView(status)
            col.addView(hint)
            root.addView(
                col,
                FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.WRAP_CONTENT,
                    FrameLayout.LayoutParams.WRAP_CONTENT,
                    Gravity.CENTER
                )
            )
            val type = if (Build.VERSION.SDK_INT >= 26) {
                WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
            } else {
                @Suppress("DEPRECATION")
                WindowManager.LayoutParams.TYPE_SYSTEM_ALERT
            }
            val params = WindowManager.LayoutParams(
                WindowManager.LayoutParams.MATCH_PARENT,
                WindowManager.LayoutParams.MATCH_PARENT,
                type,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                    WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or
                    WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                    WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS or
                    WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON,
                PixelFormat.TRANSLUCENT
            )
            params.gravity = Gravity.TOP or Gravity.START
            try {
                wm.addView(root, params)
                view = root
            } catch (_: Exception) {
                view = null
            }
        }
    }

    fun hide(context: Context) {
        val app = context.applicationContext
        val wm = app.getSystemService(Context.WINDOW_SERVICE) as WindowManager
        synchronized(this) {
            val existing = view ?: return
            try {
                wm.removeView(existing)
            } catch (_: Exception) {
            }
            view = null
        }
    }
}
