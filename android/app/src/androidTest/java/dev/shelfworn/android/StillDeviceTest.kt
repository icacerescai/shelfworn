package dev.shelfworn.android

import android.content.ComponentName
import android.app.NotificationManager
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import android.util.Log
import androidx.media3.common.MediaItem
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Test
import org.junit.Assume.assumeTrue
import org.junit.Assert.assertEquals
import org.junit.runner.RunWith
import java.io.File
import java.util.concurrent.TimeUnit

/** The runner outside this process posts a notification and kills it after READY. */
@RunWith(AndroidJUnit4::class)
class StillDeviceTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val context = instrumentation.targetContext
    private fun main(block: () -> Unit) = instrumentation.runOnMainSync(block)

    @Test fun aPersonsExistingDoNotDisturbIsLeftOn() {
        assumeTrue(Build.VERSION.SDK_INT >= 29)
        fun shell(command: String) { instrumentation.uiAutomation.executeShellCommand(command).close() }
        val manager = context.getSystemService(NotificationManager::class.java)
        shell("cmd notification allow_dnd ${context.packageName}")
        shell("cmd notification set_dnd priority")
        try {
            main { Still.music(true); Still.choose(true); Still.choose(false); Still.music(false) }
            assertEquals(NotificationManager.INTERRUPTION_FILTER_PRIORITY, manager.currentInterruptionFilter)
        } finally {
            shell("cmd notification set_dnd off")
        }
    }

    @Test fun holdsUntilTheSystemEndsIt() {
        val mode = InstrumentationRegistry.getArguments().getString("mode")
        assumeTrue("This exercise is driven by the external device runner", mode != null)
        ActivityScenario.launch(MainActivity::class.java).use {
            main { Still.choose(true); Still.seen(true) }
            if (mode == "playing") {
                val file = File(context.cacheDir, "still-tones.wav")
                instrumentation.context.assets.open("tones.wav").use { from -> file.outputStream().use { from.copyTo(it) } }
                val controller = MediaController.Builder(context, SessionToken(context, ComponentName(context, PlaybackService::class.java))).buildAsync().get(20, TimeUnit.SECONDS)
                main { controller.setMediaItem(MediaItem.fromUri(Uri.fromFile(file))); controller.repeatMode = androidx.media3.common.Player.REPEAT_MODE_ONE; controller.prepare(); controller.play() }
                val until = SystemClock.elapsedRealtime() + 30000
                while (SystemClock.elapsedRealtime() < until) {
                    var playing = false
                    main { playing = controller.isPlaying }
                    if (playing) break
                    Thread.sleep(100)
                }
                var playing = false
                main { playing = controller.isPlaying }
                check(playing)
            } else main { Still.book(true) }
            Log.i("StillDevice", "READY $mode")
            Thread.sleep(120000)
        }
    }
}
