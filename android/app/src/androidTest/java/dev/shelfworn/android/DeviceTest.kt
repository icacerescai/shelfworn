package dev.shelfworn.android

import android.app.Notification
import android.app.NotificationManager
import android.content.ComponentName
import android.content.Context
import android.content.pm.ActivityInfo
import android.graphics.Bitmap
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.view.KeyEvent
import android.webkit.WebView
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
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

    @Test fun selectedTreeListsAndReadsRangesButRejectsOtherPaths() {
        val prefs = context.getSharedPreferences("folders", Context.MODE_PRIVATE)
        val old = prefs.getString("roots", "{}")
        prefs.edit().putString("roots", "{}").commit()
        val device = UiDevice.getInstance(instrumentation)
        try {
            ActivityScenario.launch(MainActivity::class.java).use { scenario ->
                var web: WebView? = null
                scenario.onActivity { web = (it.findViewById<android.view.ViewGroup>(android.R.id.content).getChildAt(0) as android.view.ViewGroup).getChildAt(0) as WebView }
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
                    // What the page goes by once an order to play is answered: the music sounds, or is on its way.
                    js("window.__said=[]; window.__old=android.onmessage; android.onmessage=(m)=>{window.__said.push(JSON.parse(m.data));window.__old(m)}; true")
                    js("android.postMessage(JSON.stringify({id:918275,do:'play',album:{id:'b',title:'B',artist:'C'},tracks:[{id:'t2',title:'T',path:${JSONObject.quote(song)},seconds:1}],index:0,at:0,paused:false})); true")
                    waitUntil { js("window.__said.some((m)=>m.id===918275)") == "true" }
                    val before = "window.__said.slice(0,window.__said.findIndex((m)=>m.id===918275)).filter((m)=>m.event==='now').at(-1)"
                    assertEquals("true", js("Boolean($before && $before.albumId==='b' && ($before.playing || $before.loading))"))
                    // The system is given the cover itself, and no address in our folder, which it would try to open and cannot.
                    val jpeg = java.io.ByteArrayOutputStream().also { Bitmap.createBitmap(64, 64, Bitmap.Config.ARGB_8888).compress(Bitmap.CompressFormat.JPEG, 80, it) }.toByteArray()
                    js("android.postMessage(JSON.stringify({id:918276,do:'artwork',albumId:'b',jpeg:'${Base64.encodeToString(jpeg, Base64.NO_WRAP)}'})); true")
                    val shown = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
                    @Suppress("DEPRECATION")
                    fun told() = shown.activeNotifications.firstNotNullOfOrNull { it.notification.extras.getParcelable<MediaSession.Token>(Notification.EXTRA_MEDIA_SESSION) }
                        ?.let { android.media.session.MediaController(context, it).metadata }
                    waitUntil { told()?.getBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART) != null }
                    for (key in listOf(MediaMetadata.METADATA_KEY_ALBUM_ART_URI, MediaMetadata.METADATA_KEY_ART_URI, MediaMetadata.METADATA_KEY_DISPLAY_ICON_URI)) {
                        val address = told()!!.getString(key)
                        assertFalse("$key: $address", address.orEmpty().startsWith("file:"))
                    }
                    // Stopped, nothing is on its way.
                    main { controller.stop() }
                    waitUntil { js("(()=>{const m=window.__said.filter((m)=>m.event==='now').at(-1); return m.playing===false && m.loading===false})()") == "true" }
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

    @Test fun aSongThatCannotBeReadIsLeftBehindAndTheNextOneSounds() {
        val broken = File(context.cacheDir, "instrumented-broken.wav").apply { writeBytes(ByteArray(4096) { 7 }) }
        val wav = File(context.cacheDir, "instrumented-next.wav").apply { writeBytes(TestDocuments.wav()) }
        val controller = MediaController.Builder(context, SessionToken(context, ComponentName(context, PlaybackService::class.java))).buildAsync().get(15, TimeUnit.SECONDS)
        var toldAt = -1
        try {
            main {
                controller.addListener(object : Player.Listener { override fun onPlayerError(error: PlaybackException) { toldAt = controller.currentMediaItemIndex } })
                controller.setMediaItems(listOf(broken, wav).map { MediaItem.fromUri(Uri.fromFile(it)) }); controller.prepare(); controller.play()
            }
            waitUntil { var sounds = false; main { sounds = controller.currentMediaItemIndex == 1 && controller.isPlaying }; sounds }
            // And the activity still hears of it, while the song that failed is the current one: it says which it was.
            var at = -1
            waitUntil { main { at = toldAt }; at >= 0 }
            assertEquals(0, at)
        } finally {
            main { controller.stop(); controller.clearMediaItems(); controller.release() }
            broken.delete()
            wav.delete()
        }
    }

    /** Why the page asks for a new line once the queue ran out: what is only added after its last song does not sound. */
    @Test fun whatIsAddedAfterTheQueueRanOutDoesNotSoundByItself() {
        val wav = File(context.cacheDir, "instrumented-end.wav").apply { writeBytes(TestDocuments.wav()) }
        val controller = MediaController.Builder(context, SessionToken(context, ComponentName(context, PlaybackService::class.java))).buildAsync().get(15, TimeUnit.SECONDS)
        val song = { id: String -> MediaItem.Builder().setUri(Uri.fromFile(wav)).setMediaId(id).build() }
        try {
            main { controller.setMediaItem(song("a"), 29_000); controller.prepare(); controller.play() }
            waitUntil { var ended = false; main { ended = controller.playbackState == Player.STATE_ENDED }; ended }
            main { controller.addMediaItems(listOf(song("b"))) }
            // There is nothing to wait for: it is given the time in which it would have begun.
            Thread.sleep(2000)
            main {
                assertTrue("It was told to sound, and still is", controller.playWhenReady)
                assertEquals("a", controller.currentMediaItem?.mediaId)
                assertEquals(Player.STATE_ENDED, controller.playbackState)
                assertFalse(controller.isPlaying)
            }
        } finally {
            main { controller.stop(); controller.clearMediaItems(); controller.release() }
            wav.delete()
        }
    }

    @Test fun aTvCanOpenItAndItsRemoteReachesTheMenu() {
        assertNotNull(context.packageManager.getLeanbackLaunchIntentForPackage(context.packageName))
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            var web: WebView? = null
            scenario.onActivity { web = (it.findViewById<android.view.ViewGroup>(android.R.id.content).getChildAt(0) as android.view.ViewGroup).getChildAt(0) as WebView }
            fun js(script: String): String {
                val latch = CountDownLatch(1)
                var value = ""
                main { web!!.evaluateJavascript(script) { value = it; latch.countDown() } }
                assertTrue(latch.await(10, TimeUnit.SECONDS))
                return value
            }
            // Events reach the page once it has said hello: by then it shows the folders or the shelf.
            waitUntil { js("Boolean(document.querySelector('#music[open]') || window.cds)") == "true" }
            js("window.__menus=0; window.__oldHandler=android.onmessage; android.onmessage=(m)=>{if(JSON.parse(m.data).event==='menu')window.__menus++;window.__oldHandler(m)}; true")
            fun key(code: Int, repeat: Int) = scenario.onActivity {
                it.dispatchKeyEvent(KeyEvent(0, 0, KeyEvent.ACTION_DOWN, code, repeat))
                it.dispatchKeyEvent(KeyEvent(0, 0, KeyEvent.ACTION_UP, code, 0))
            }
            key(KeyEvent.KEYCODE_MENU, 0)
            waitUntil { js("window.__menus") == "1" }
            // OK held down: the first repeat says it, and the others say nothing more.
            for (repeat in 1..3) key(KeyEvent.KEYCODE_DPAD_CENTER, repeat)
            waitUntil { js("window.__menus") == "2" }
            Thread.sleep(500)
            assertEquals("2", js("window.__menus"))
        }
    }

    @Test fun rotationKeepsPageAndBackIsDelivered() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            var web: WebView? = null
            scenario.onActivity { web = (it.findViewById<android.view.ViewGroup>(android.R.id.content).getChildAt(0) as android.view.ViewGroup).getChildAt(0) as WebView }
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
