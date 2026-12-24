package dev.shelfworn.android

import android.app.NotificationManager
import android.content.ComponentName
import android.content.Context
import android.content.pm.ActivityInfo
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.view.KeyEvent
import android.webkit.WebView
import androidx.media3.common.MediaItem
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.By
import androidx.test.uiautomator.BySelector
import androidx.test.uiautomator.StaleObjectException
import androidx.test.uiautomator.Until
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.regex.Pattern

@RunWith(AndroidJUnit4::class)
class DeviceTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val context = instrumentation.targetContext

    private fun waitUntil(condition: () -> Boolean) {
        val deadline = System.currentTimeMillis() + 15000
        while (System.currentTimeMillis() < deadline) {
            if (condition()) return
            Thread.sleep(100)
        }
        fail("Timed out waiting for device state")
    }
    /**
     * The picker draws itself again while it loads: what was found may be gone by the time it is touched, or not listen yet.
     * It was heard when what comes `next` is there.
     */
    private fun press(device: UiDevice, what: String, where: BySelector, next: BySelector? = null) {
        val deadline = System.currentTimeMillis() + 20000
        while (System.currentTimeMillis() < deadline) {
            try { device.wait(Until.findObject(where), 2000)?.let { it.click(); if (next == null || device.wait(Until.hasObject(next), 5000) == true) return } } catch (_: StaleObjectException) { }
        }
        InstrumentationRegistry.getArguments().getString("additionalTestOutputDir")?.let { device.dumpWindowHierarchy(java.io.File(it, "picker.xml")) }
        fail("The picker did not offer $what: picker.xml has what was on the screen")
    }
    private fun main(block: () -> Unit) = instrumentation.runOnMainSync(block)
    @Suppress("DEPRECATION")
    private fun everything(value: Any?): String = if (value is android.os.Bundle) value.keySet().joinToString { "$it=${everything(value.get(it))}" } else value.toString()

    /** Only measures, for paused.txt: how many times the song stays open, by the player and by the disc's reader. */
    @Test fun measuresWhatStaysOpenWhilePaused() {
        val rate = 44100
        val data = rate * 4 * 180
        val wav = File(context.cacheDir, "paused-tone.wav")
        wav.outputStream().use { out ->
            val head = java.nio.ByteBuffer.allocate(44).order(java.nio.ByteOrder.LITTLE_ENDIAN)
            head.put("RIFF".toByteArray()).putInt(36 + data).put("WAVEfmt ".toByteArray()).putInt(16).putShort(1).putShort(2)
                .putInt(rate).putInt(rate * 4).putShort(4).putShort(16).put("data".toByteArray()).putInt(data)
            out.write(head.array())
            val second = ByteArray(rate * 4)
            repeat(180) { out.write(second) }
        }
        fun open() = File("/proc/self/fd").listFiles()!!.count { runCatching { android.system.Os.readlink(it.path) }.getOrNull()?.endsWith(wav.name) == true }
        val said = StringBuilder()
        val controller = MediaController.Builder(context, SessionToken(context, ComponentName(context, PlaybackService::class.java))).buildAsync().get(15, TimeUnit.SECONDS)
        fun playing(): Boolean { var yes = false; main { yes = controller.isPlaying }; return yes }
        fun note(when_: String) { var buffered = 0L; var at = 0L; main { buffered = controller.bufferedPosition; at = controller.currentPosition }; said.appendLine("$when_: open ${open()} times, at ${at / 1000} s, buffered to ${buffered / 1000} s") }
        try {
            main { controller.setMediaItem(MediaItem.fromUri(Uri.fromFile(wav)), 90_000); controller.prepare(); controller.play() }
            waitUntil { playing() }
            Thread.sleep(3000)
            note("playing")
            main { PlaybackService.deck!!.away(false); PlaybackService.deck!!.ready(true) }
            Thread.sleep(3000)
            note("playing with the case open")
            main { controller.pause() }
            Thread.sleep(3000)
            note("paused 3 s with the case open")
            Thread.sleep(60_000)
            note("paused 63 s with the case open")
            main { PlaybackService.deck!!.ready(false) }
            Thread.sleep(2000)
            note("paused, case shut")
            main { controller.stop() }
            Thread.sleep(2000)
            note("stopped")
            val began = android.os.SystemClock.elapsedRealtime()
            main { controller.prepare(); controller.play() }
            while (!playing() && android.os.SystemClock.elapsedRealtime() - began < 15000) Thread.sleep(5)
            said.appendLine("from stopped to playing again: ${android.os.SystemClock.elapsedRealtime() - began} ms")
        } finally {
            InstrumentationRegistry.getArguments().getString("additionalTestOutputDir")?.let { File(it, "paused.txt").writeText(said.toString()) }
            android.util.Log.i("paused", said.toString())
            main { PlaybackService.deck?.ready(false); controller.stop(); controller.clearMediaItems(); controller.release() }
            wav.delete()
        }
    }

    @Test fun selectedTreeListsAndReadsRangesButRejectsOtherPaths() {
        val prefs = context.getSharedPreferences("folders", Context.MODE_PRIVATE)
        val old = prefs.getString("roots", "{}")
        prefs.edit().putString("roots", "{}").commit()
        val device = UiDevice.getInstance(instrumentation)
        try {
            ActivityScenario.launch(MainActivity::class.java).use { scenario ->
                var web: WebView? = null
                scenario.onActivity { web = it.findViewById<android.view.ViewGroup>(android.R.id.content).getChildAt(0) as WebView }
                fun js(script: String): String {
                    val latch = CountDownLatch(1); var result = ""
                    main { web!!.evaluateJavascript(script) { result = it; latch.countDown() } }
                    assertTrue(latch.await(10, TimeUnit.SECONDS)); return result
                }
                waitUntil { js("typeof android === 'object' && typeof android.onmessage === 'function'") == "true" }
                js("android.postMessage(JSON.stringify({id:918273,do:'choose'})); true")
                press(device, "the picker's roots", By.descContains("Show roots"))
                press(device, "the test's folder", By.text("Shelfworn test"))
                val allow = By.text(Pattern.compile("(?i)allow"))
                press(device, "to use it", By.text(Pattern.compile("(?i)use this folder")), allow)
                press(device, "to allow it", allow)
                waitUntil { JSONObject(prefs.getString("roots", "{}")!!).length() == 1 }
                val roots = JSONObject(prefs.getString("roots", "{}")!!)
                val path = roots.keys().next()
                val tree = Uri.parse(roots.getString(path))
                assertTrue(context.contentResolver.persistedUriPermissions.any { it.uri == tree && it.isReadPermission })
                val files = MusicFiles(context)
                val entries = files.list(path)
                assertEquals(1, entries.length())
                assertEquals("track.wav", entries.getJSONObject(0).getString("name"))
                val (bytes, length) = files.read("$path/track.wav", 17, 77)
                assertEquals(TestDocuments.wav().size.toLong(), length)
                assertArrayEquals(TestDocuments.wav().copyOfRange(17, 94), bytes)
                // It plays, and what goes with the song, which other apps can read, says nothing of where it lies.
                val song = "$path/track.wav"
                js("android.postMessage(JSON.stringify({id:918274,do:'play',album:{id:'a',title:'A',artist:'B'},tracks:[{id:'t1',title:'T',path:${JSONObject.quote(song)},seconds:1}],index:0,at:0,paused:true})); true")
                val controller = MediaController.Builder(context, SessionToken(context, ComponentName(context, PlaybackService::class.java))).buildAsync().get(15, TimeUnit.SECONDS)
                try {
                    waitUntil { var id: String? = null; main { id = controller.currentMediaItem?.mediaId }; id == "t1" }
                    var said = ""
                    main { said = everything(controller.currentMediaItem!!.toBundle()) }
                    assertTrue("The bundle was not read: $said", "albumId" in said)
                    assertFalse(said, "track.wav" in said || path in said)
                } finally { main { controller.stop(); controller.clearMediaItems(); controller.release() } }
                try { files.resolve("$path/../private"); fail("Traversal was accepted") } catch (_: SecurityException) { }
                try { files.resolve("/another/folder"); fail("Unselected path was accepted") } catch (_: SecurityException) { }
                files.keep(emptySet())
                assertFalse(context.contentResolver.persistedUriPermissions.any { it.uri == tree && it.isReadPermission })
            }
        } finally { prefs.edit().putString("roots", old).commit() }
    }

    @Test fun playbackSurvivesScreenOffAndRespondsToFocusAndMediaButtons() {
        val wav = File(context.cacheDir, "instrumented-tone.wav").apply { writeBytes(TestDocuments.wav()) }
        val future = MediaController.Builder(context, SessionToken(context, ComponentName(context, PlaybackService::class.java))).buildAsync()
        val controller = future.get(15, TimeUnit.SECONDS)
        val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val device = UiDevice.getInstance(instrumentation)
        var focus: AudioFocusRequest? = null
        try {
            main { controller.setMediaItem(MediaItem.fromUri(Uri.fromFile(wav))); controller.prepare(); controller.play() }
            waitUntil { var playing = false; main { playing = controller.isPlaying }; playing }
            val notification = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            waitUntil { notification.activeNotifications.isNotEmpty() }
            var before = 0L
            main { before = controller.currentPosition }
            device.sleep()
            Thread.sleep(1200)
            var after = 0L
            main { after = controller.currentPosition }
            assertTrue("Playback did not advance with the screen off", after > before + 500)
            focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).build())
                .setOnAudioFocusChangeListener({ }, Handler(Looper.getMainLooper())).build()
            assertEquals(AudioManager.AUDIOFOCUS_REQUEST_GRANTED, audio.requestAudioFocus(focus))
            waitUntil { var playing = true; main { playing = controller.isPlaying }; !playing }
            audio.abandonAudioFocusRequest(focus)
            focus = null
            main { controller.play() }
            waitUntil { var playing = false; main { playing = controller.isPlaying }; playing }
            audio.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_MEDIA_PAUSE))
            audio.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_UP, KeyEvent.KEYCODE_MEDIA_PAUSE))
            waitUntil { var playing = true; main { playing = controller.isPlaying }; !playing }
        } finally {
            focus?.let { audio.abandonAudioFocusRequest(it) }
            device.wakeUp()
            main { controller.stop(); controller.release() }
            wav.delete()
        }
    }

    @Test fun rotationKeepsPageAndBackIsDelivered() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            var web: WebView? = null
            scenario.onActivity { web = it.findViewById<android.view.ViewGroup>(android.R.id.content).getChildAt(0) as WebView }
            fun js(script: String): String {
                val latch = CountDownLatch(1)
                var value = ""
                main { web!!.evaluateJavascript(script) { value = it; latch.countDown() } }
                assertTrue(latch.await(10, TimeUnit.SECONDS))
                return value
            }
            waitUntil { js("typeof android === 'object' && typeof android.onmessage === 'function'") == "true" }
            js("window.__testMarker=41; window.__backSeen=false; window.__oldHandler=android.onmessage; android.onmessage=(m)=>{if(JSON.parse(m.data).event==='back')window.__backSeen=true;window.__oldHandler(m)}; true")
            scenario.onActivity { it.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE }
            Thread.sleep(1000)
            assertEquals("41", js("window.__testMarker"))
            scenario.onActivity { it.onBackPressedDispatcher.onBackPressed() }
            waitUntil { js("window.__backSeen") == "true" }
        }
    }
}
