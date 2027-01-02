package dev.shelfworn.android

import android.app.AlarmManager
import android.app.Application
import android.app.AutomaticZenRule
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.service.notification.Condition
import android.service.notification.ZenPolicy

internal fun stillWanted(chosen: Boolean, access: Boolean, playing: Boolean, reading: Boolean, visible: Boolean): Boolean =
    chosen && access && (playing || reading && visible)

/** A system-held rule, never the person's own Do Not Disturb setting. */
internal object Still {
    private val handler = Handler(Looper.getMainLooper())
    private lateinit var context: Context
    private var playing = false
    private var reading = false
    private var visible = false
    private var active = false
    private val again = Runnable { reconcile() }
    private val watch = object : Runnable {
        override fun run() { if (active) { alarm(); handler.postDelayed(this, 5000) } }
    }
    private val prefs get() = context.getSharedPreferences("still", Context.MODE_PRIVATE)
    private val manager get() = context.getSystemService(NotificationManager::class.java)
    private val condition get() = Uri.parse("condition://${context.packageName}/reading")
    val available get() = Build.VERSION.SDK_INT >= 29
    val chosen get() = prefs.getBoolean("chosen", false) && available && manager.isNotificationPolicyAccessGranted

    fun start(app: Context) {
        context = app.applicationContext
        clear()
        val before = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { thread, error ->
            try { clear() } catch (_: Exception) { }
            before?.uncaughtException(thread, error)
        }
    }

    fun choose(on: Boolean) {
        prefs.edit().putBoolean("chosen", on && available && manager.isNotificationPolicyAccessGranted).apply()
        reconcile()
    }
    fun music(on: Boolean) { playing = on; changed() }
    fun book(on: Boolean) { reading = on; if (!on && !playing) reconcile() else changed() }
    fun seen(on: Boolean) { visible = on; changed() }
    private fun changed() {
        handler.removeCallbacks(again)
        if (playing || reading && visible) reconcile() else handler.postDelayed(again, 3000)
    }
    private fun reconcile() {
        if (Build.VERSION.SDK_INT < 29 || !stillWanted(chosen, manager.isNotificationPolicyAccessGranted, playing, reading, visible)) { clear(); return }
        try {
            val id = rule() ?: return
            manager.setAutomaticZenRuleState(id, Condition(condition, "Shelfworn", Condition.STATE_TRUE))
            if (!active) { active = true; handler.post(watch) }
        } catch (_: RuntimeException) { clear() }
    }
    private fun rule(): String? {
        if (Build.VERSION.SDK_INT < 29) return null
        val saved = prefs.getString("rule", null)
        if (saved != null && manager.getAutomaticZenRule(saved) != null) return saved
        // Unspecified calls, repeat callers and alarms follow the person's own policy, including later changes.
        val builder = ZenPolicy.Builder().allowMedia(true).allowMessages(ZenPolicy.PEOPLE_TYPE_NONE)
            .allowEvents(false).allowReminders(false).showPeeking(false)
        if (Build.VERSION.SDK_INT >= 30) builder.allowConversations(ZenPolicy.CONVERSATION_SENDERS_NONE)
        val policy = builder.build()
        val rule = AutomaticZenRule(context.getString(R.string.still_rule_name), null, ComponentName(context, MainActivity::class.java), condition, policy, NotificationManager.INTERRUPTION_FILTER_PRIORITY, true)
        return manager.addAutomaticZenRule(rule).also { prefs.edit().putString("rule", it).apply() }
    }
    fun clear() {
        if (!::context.isInitialized) return
        active = false
        handler.removeCallbacks(again)
        handler.removeCallbacks(watch)
        val id = prefs.getString("rule", null)
        if (Build.VERSION.SDK_INT >= 29 && id != null && manager.isNotificationPolicyAccessGranted) try {
            manager.setAutomaticZenRuleState(id, Condition(condition, "Shelfworn", Condition.STATE_FALSE))
        } catch (_: RuntimeException) { }
        context.getSystemService(AlarmManager::class.java).cancel(pending())
    }
    fun wake() { if (active && stillWanted(chosen, available && manager.isNotificationPolicyAccessGranted, playing, reading, visible)) alarm() else clear() }
    private fun pending(): PendingIntent = PendingIntent.getBroadcast(context, 0, Intent(context, StillWake::class.java), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    private fun alarm() { context.getSystemService(AlarmManager::class.java).setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, SystemClock.elapsedRealtime() + 15000, pending()) }
}

class ShelfwornApplication : Application() {
    override fun onCreate() { super.onCreate(); Still.start(this) }
}

class StillWake : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) { if (intent.action == Intent.ACTION_BOOT_COMPLETED || intent.action == Intent.ACTION_MY_PACKAGE_REPLACED) Still.clear() else Still.wake() }
}
