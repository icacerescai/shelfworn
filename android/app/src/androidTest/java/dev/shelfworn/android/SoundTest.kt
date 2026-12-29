package dev.shelfworn.android

import android.Manifest
import android.app.Instrumentation
import android.app.NotificationManager
import android.content.ComponentName
import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.MediaRecorder
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.os.SystemClock
import android.util.Log
import androidx.media3.common.MediaItem
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.UiDevice
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.util.concurrent.TimeUnit
import kotlin.math.abs
import kotlin.math.ln
import kotlin.math.max

/**
 * Whether the music comes back as it was after a hand turned the disc, and after other sounds: as fast, as high, as loud, and never
 * silent. What the whole phone sounds like is recorded, of songs that are made up: see [Tones]. The note on the left is always 1000 Hz.
 */
@RunWith(AndroidJUnit4::class)
class SoundTest {
    private val instrumentation: Instrumentation = InstrumentationRegistry.getInstrumentation()
    private val context = instrumentation.targetContext
    private val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    private lateinit var controller: MediaController
    private val deck get() = PlaybackService.deck!!
    private val wrong = ArrayList<String>()
    private var ear: Ear? = null

    private fun <T> main(block: () -> T): T { var result: Result<T>? = null; instrumentation.runOnMainSync { result = runCatching(block) }; return result!!.getOrThrow() }
    private fun until(seconds: Double, condition: () -> Boolean): Boolean {
        val end = SystemClock.elapsedRealtime() + seconds * 1000
        while (SystemClock.elapsedRealtime() < end) { if (condition()) return true; Thread.sleep(4) }
        return false
    }
    private fun need(what: String, seconds: Double = 15.0, condition: () -> Boolean) { if (!until(seconds, condition)) fail("Timed out: $what") }
    private fun say(text: String) {
        Log.i("Disc", text)
        InstrumentationRegistry.getArguments().getString("additionalTestOutputDir")?.let { File(it, "sound.txt").appendText("$text\n") }
    }
    private fun shell(command: String): String = ParcelFileDescriptor.AutoCloseInputStream(instrumentation.uiAutomation.executeShellCommand(command)).bufferedReader().use { it.readText() }
    private fun song(name: String): Uri {
        val file = File(context.cacheDir, "$name.flac")
        if (!file.exists()) instrumentation.context.assets.open("$name.flac").use { from -> file.outputStream().use { from.copyTo(it) } }
        return Uri.fromFile(file)
    }

    @Before fun connect() {
        controller = MediaController.Builder(context, SessionToken(context, ComponentName(context, PlaybackService::class.java))).buildAsync().get(15, TimeUnit.SECONDS)
        main { deck.away(false); audio.setStreamVolume(AudioManager.STREAM_MUSIC, audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC), 0) }
    }
    @After fun leave() {
        ear?.end()
        main { deck.ready(false); controller.stop(); controller.clearMediaItems(); controller.release() }
        UiDevice.getInstance(instrumentation).wakeUp()
        until(15.0) { context.getSystemService(NotificationManager::class.java).activeNotifications.isEmpty() }
        Thread.sleep(500)
    }

    private inner class Ear : Thread("ear") {
        private val sound = ArrayList<FloatArray>()
        @Volatile private var over = false
        private val record: AudioRecord
        init {
            instrumentation.uiAutomation.adoptShellPermissionIdentity(Manifest.permission.RECORD_AUDIO, "android.permission.CAPTURE_AUDIO_OUTPUT")
            val least = AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_STEREO, AudioFormat.ENCODING_PCM_16BIT)
            @Suppress("MissingPermission")
            record = AudioRecord(MediaRecorder.AudioSource.REMOTE_SUBMIX, RATE, AudioFormat.CHANNEL_IN_STEREO, AudioFormat.ENCODING_PCM_16BIT, maxOf(least, RATE * 4))
            assertEquals("the phone lets it listen", AudioRecord.STATE_INITIALIZED, record.state)
            record.startRecording()
            assertEquals("the phone lets it record now", AudioRecord.RECORDSTATE_RECORDING, record.recordingState)
            instrumentation.uiAutomation.dropShellPermissionIdentity()
            // How loud what is recorded is, is a setting of its own while it is recorded.
            Thread.sleep(300)
            main { audio.setStreamVolume(AudioManager.STREAM_MUSIC, audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC), 0) }
            start()
        }
        override fun run() {
            val some = ShortArray(960)
            while (!over) { val n = record.read(some, 0, some.size); if (n > 0) synchronized(sound) { sound.add(FloatArray(n / 2) { some[it * 2] / 32768f }) } else if (n < 0) sleep(10) }
        }
        fun heard() = synchronized(sound) { sound.sumOf { it.size } }
        /** The left side from a frame on. */
        fun since(frame: Int): FloatArray = synchronized(sound) {
            val all = FloatArray(max(0, heard() - frame)); var at = -frame
            for (s in sound) { if (at + s.size > 0) for (i in s.indices) if (at + i >= 0) all[at + i] = s[i]; at += s.size }
            all
        }
        fun end() { if (over) return; over = true; join(); record.stop(); record.release(); ear = null }
    }
    private fun listen() = Ear().also { ear = it }

    private val album get() = (0..8).map { song("part${it % 3}") }
    private fun start(songs: List<Uri>, index: Int = 0, at: Long = 0) {
        // As the app does each time it comes to the front.
        main { deck.away(false) }
        main { controller.setMediaItems(songs.mapIndexed { i, uri -> MediaItem.Builder().setUri(uri).setMediaId("song $i").build() }, index, at); controller.prepare(); controller.play() }
        need("it plays") { main { controller.isPlaying && controller.currentPosition > at + 200 } }
        main { deck.ready(true) }
        need("the disc is ready") { deck.output?.let { it.frames() > it.rate / 2 } == true }
    }
    private fun hand(seconds: Double, speed: Double) {
        val start = SystemClock.uptimeMillis()
        var said = start
        while (said - start < seconds * 1000) {
            Thread.sleep(8)
            val now = SystemClock.uptimeMillis()
            main { deck.turn(speed * (now - said) / 1000, now.toDouble()) }
            said = now
        }
    }
    /** How loud, how high in hundredths of a semitone from what it is, and the longest silence, in seconds. */
    private class Heard(val loud: Double, val cents: Double, val silent: Double, val off: Double, val worst: Double) {
        override fun toString() = "loud ${"%.3f".format(loud)}, ${"%.1f".format(cents)} cents"
    }
    private fun cents(hertz: Double) = if (hertz <= 0) 9999.0 else 1200 * ln(hertz / Tones.NOTE) / ln(2.0)
    private fun hear(sound: FloatArray, reference: Double): Heard {
        var silent = 0; var longest = 0; var off = 0; var worst = 0.0
        for (at in 0..sound.size - 4800 step 1200) {
            val part = sound.copyOfRange(at, at + 4800)
            if (Tones.loudness(part, 0, 1200) < 0.1 * reference) { silent++; longest = max(longest, silent) } else {
                silent = 0
                if (Tones.loudness(part) > 0.6 * reference) { val c = cents(Tones.pitch(part, RATE)); if (abs(c) > 5) off++; if (abs(c) > abs(worst)) worst = c }
            }
        }
        return Heard(Tones.loudness(sound), cents(Tones.pitch(sound, RATE)), longest * 1200.0 / RATE, off * 1200.0 / RATE, worst)
    }
    /** What sounds now, for as long as it takes to hear it well. */
    private fun now(e: Ear, reference: Double, seconds: Double = 0.8): Heard { val from = e.heard(); Thread.sleep((seconds * 1000).toLong()); return hear(e.since(from), reference) }

    private class How(val what: String, val speed: Double, val seconds: Double, val index: Int = 4, val at: Long = 4000, val still: Boolean = false)
    /** The disc is taken, turned and let go, `then` something happens, and in the end it has to sound as before. `plays`: it goes on by itself. */
    private fun turned(e: Ear, how: How, plays: Boolean = true, then: () -> Unit = {}) {
        for (n in 1..3) {
            main { if (!controller.isPlaying) { controller.prepare(); controller.play() }; controller.seekTo(how.index, how.at) }
            need("it plays") { main { controller.isPlaying && controller.currentMediaItemIndex == how.index && controller.currentPosition > how.at + 200 } }
            Thread.sleep(500)
            val before = now(e, 0.1, 0.4)
            if (before.loud < 0.02) { say("${how.what}: nothing was heard before it, ${before.loud}"); if (n == 3) wrong.add("${how.what}: nothing was heard before"); continue }
            need("the hand takes it") { main { deck.grab() } }
            if (!until(5.0) { deck.state == Deck.State.HELD }) { say("${how.what}: not held, ${deck.state}"); wrong.add("${how.what}: not held"); main { deck.release() }; return }
            hand(how.seconds, how.speed)
            val from = e.heard()
            val began = SystemClock.elapsedRealtime()
            main { deck.release(how.still) }
            // When the disc goes at its speed again, and when it goes from one state to another.
            val steps = StringBuilder()
            var was = deck.state
            var speed = false
            val watch = Thread { while (!Thread.interrupted()) {
                val ms = SystemClock.elapsedRealtime() - began
                val state = deck.state
                if (!speed && state >= Deck.State.LOOSE && abs((deck.output?.voice?.rate ?: 0.0) - 1) < 0.03) { speed = true; steps.append(" speed $ms") }
                if (state != was) { was = state; steps.append(" $state $ms") }
                try { Thread.sleep(3) } catch (_: InterruptedException) { return@Thread }
            } }.apply { start() }
            then()
            val back = until(70.0) { !deck.sounds }
            Thread.sleep(20); watch.interrupt(); watch.join()
            val took = (SystemClock.elapsedRealtime() - began) / 1000.0
            if (!plays) return
            until(6.0) { main { controller.isPlaying } }
            Thread.sleep(300)
            // The motor takes about half a second.
            val between = hear(e.since(from).let { if (it.size > 40000) it.copyOfRange(33600, it.size) else it }, before.loud)
            val after = now(e, before.loud)
            val state = main { "${deck.state}, volume ${controller.volume}, playing ${controller.isPlaying}, song ${controller.currentMediaItemIndex} at ${controller.currentPosition}" }
            val bad = ArrayList<String>()
            if (!back) bad.add("the disc still has it")
            if (after.loud !in 0.85 * before.loud..1.15 * before.loud) bad.add("as loud as ${"%.2f".format(after.loud / before.loud)} of before")
            if (abs(after.cents) > 5) bad.add("${"%.1f".format(after.cents)} cents off")
            if (main { controller.volume } != 1f) bad.add("the volume stays at ${main { controller.volume }}")
            if (between.silent > 0.4) bad.add("silent for ${"%.2f".format(between.silent)} s")
            say("${how.what}, take $n: back in ${"%.2f".format(took)} s ($steps ), of them out of tune ${"%.2f".format(between.off)} s by up to ${"%.1f".format(between.worst)} cents, longest silence ${"%.2f".format(between.silent)} s; before $before; after $after; $state${if (bad.isEmpty()) "" else " WRONG $bad"}")
            if (bad.isEmpty()) return
            // The machine has moments of its own: what is wrong with the app is wrong each time.
            if (n == 3) wrong.add("${how.what}: $bad")
        }
    }
    private fun right() = assertTrue(wrong.joinToString("\n"), wrong.isEmpty())

    @Test fun turnedBackAndLetGo() {
        val e = listen()
        start(album, 4, 4000)
        for (speed in listOf(-1.0, -3.0, -7.0)) for (seconds in listOf(0.25, 1.0)) for (still in listOf(false, true)) turned(e, How("back at $speed for $seconds s${if (still) ", held still" else ""}", speed, seconds, still = still))
        repeat(6) { turned(e, How("back again and again, $it", -4.0, 0.15)) }
        right()
    }
    @Test fun turnedBackAtTheBorder() {
        val e = listen()
        start(album, 4, 4000)
        for (at in listOf(300L, 1200L)) for (speed in listOf(-1.0, -4.0)) turned(e, How("into the song before, from $at ms at $speed", speed, 1.0, at = at))
        for (at in listOf(5500L, 7200L, 8000L)) turned(e, How("near the end, from $at ms", -1.0, 0.4, at = at))
        for (at in listOf(6000L, 7500L)) turned(e, How("into the next song, from $at ms", 3.0, 1.0, at = at))
        turned(e, How("at the start of the disc", -5.0, 1.0, index = 0, at = 1500))
        right()
    }
    @Test fun hiddenRightAfter() {
        val e = listen()
        start(album, 4, 3000)
        for (ms in listOf(0L, 100L, 400L, 900L, 1800L, 3000L)) {
            turned(e, How("hidden $ms ms after", -3.0, 0.5, at = 3000)) { Thread.sleep(ms); main { deck.away(true) } }
            main { deck.away(false) }
            turned(e, How("hidden $ms ms after, and shown again", -3.0, 0.5, at = 3000)) { Thread.sleep(ms); main { deck.away(true) }; Thread.sleep(250); main { deck.away(false) } }
        }
        right()
    }

    private fun other(kind: Int, use: Int = AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE) = AudioFocusRequest.Builder(kind).setAudioAttributes(AudioAttributes.Builder().setUsage(use).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
        .setOnAudioFocusChangeListener({ }, Handler(Looper.getMainLooper())).build()
    private fun speaks(kind: Int, ms: Long) { val f = other(kind); assertEquals(AudioManager.AUDIOFOCUS_REQUEST_GRANTED, audio.requestAudioFocus(f)); Thread.sleep(ms); audio.abandonAudioFocusRequest(f) }
    private val kinds = linkedMapOf("a voice over it" to AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK, "a call" to AudioManager.AUDIOFOCUS_GAIN_TRANSIENT, "another player" to AudioManager.AUDIOFOCUS_GAIN)
    @Test fun anotherSoundInTheMiddle() {
        val e = listen()
        start(album, 4, 3000)
        for ((name, kind) in kinds) for (phase in listOf(Deck.State.LOOSE, Deck.State.SEEKING, Deck.State.NUDGING, Deck.State.MIXING)) {
            turned(e, How("$name while $phase", -3.0, 0.5, at = 3000)) {
                if (!until(20.0) { deck.state >= phase || !deck.sounds }) say("$name: never $phase")
                val was = deck.state
                speaks(kind, 500)
                // Another player keeps the sound for good: who listens starts ours again.
                if (kind == AudioManager.AUDIOFOCUS_GAIN) { until(2.0) { main { !controller.playWhenReady } }; main { controller.play() } }
                if (was != phase) say("$name while $phase: it was $was")
            }
        }
        right()
    }
    @Test fun manySoundsInARow() {
        val e = listen()
        start(listOf(song("tones")), 0, 2000)
        Thread.sleep(700)
        val before = now(e, 0.1)
        for ((name, kind) in kinds) if (kind != AudioManager.AUDIOFOCUS_GAIN) for (apart in listOf(30L, 400L)) {
            main { controller.seekTo(2000) }
            repeat(5) { speaks(kind, 200); Thread.sleep(apart) }
            Thread.sleep(1200)
            val after = now(e, before.loud)
            val state = main { "playing ${controller.isPlaying}, volume ${controller.volume}, held up by ${controller.playbackSuppressionReason}" }
            say("$name five times, $apart ms apart: before $before, after $after, $state")
            if (after.loud !in 0.9 * before.loud..1.1 * before.loud || abs(after.cents) > 5) wrong.add("$name five times, $apart ms apart: $before, then $after, $state")
        }
        // One of Android's own, from another app: there it is Android that turns the music down.
        repeat(3) { n ->
            main { controller.seekTo(2000) }
            Thread.sleep(500)
            val from = e.heard()
            shell("cmd notification post -t Title tag$n Text$n")
            Thread.sleep(2500)
            val least = hear(e.since(from), before.loud).let { e.since(from).let { s -> (0..s.size - 4800 step 1200).minOf { Tones.loudness(s, it, it + 4800) } } }
            Thread.sleep(1500)
            val after = now(e, before.loud)
            say("a message, $n: down to ${"%.3f".format(least)}, before $before, after $after, playing ${main { controller.isPlaying }}")
            if (after.loud !in 0.9 * before.loud..1.1 * before.loud) wrong.add("a message, $n: $before, then $after")
        }
        right()
    }
    /** As when the plug of the car moves for an instant. */
    @Test fun theCableLosesContact() {
        val e = listen()
        start(album, 4, 3000)
        Thread.sleep(700)
        val before = now(e, 0.1)
        val said = shell("su 0 am broadcast -a android.media.AUDIO_BECOMING_NOISY").trim()
        val stopped = until(5.0) { main { !controller.isPlaying } }
        Thread.sleep(4000)
        say("the cable lost contact ($said): stopped $stopped, and 4 s later playing ${main { controller.isPlaying }}, wanted ${main { controller.playWhenReady }}, held up by ${main { controller.playbackSuppressionReason }}")
        main { controller.play() }
        Thread.sleep(1000)
        val after = now(e, before.loud)
        say("and played again: before $before, after $after")
        if (after.loud !in 0.9 * before.loud..1.1 * before.loud) wrong.add("after the cable: $before, then $after")
        for (phase in listOf(Deck.State.HELD, Deck.State.LOOSE, Deck.State.SEEKING, Deck.State.NUDGING, Deck.State.MIXING)) turned(e, How("the cable while $phase", -3.0, 0.5, at = 3000)) {
            until(20.0) { deck.state >= phase || !deck.sounds }
            shell("su 0 am broadcast -a android.media.AUDIO_BECOMING_NOISY")
            until(5.0) { main { !controller.playWhenReady } }
            Thread.sleep(300)
            main { controller.play() }
        }
        right()
    }
    /** The page's own code of the disc, in the app's own page: what the shelf calls when a finger comes and goes. */
    private inner class Page(which: String) : java.io.Closeable {
        private val scenario = androidx.test.core.app.ActivityScenario.launch(MainActivity::class.java)
        fun web(): android.webkit.WebView { var web: android.webkit.WebView? = null; scenario.onActivity { web = it.findViewById<android.view.ViewGroup>(android.R.id.content).getChildAt(0) as android.webkit.WebView }; return web!! }
        fun js(script: String): String { val latch = java.util.concurrent.CountDownLatch(1); var result = ""; val w = web(); main { w.evaluateJavascript(script) { result = it; latch.countDown() } }; latch.await(20, TimeUnit.SECONDS); return result }
        init {
            need("the page is there", 60.0) { js("typeof android") == "\"object\"" }
            // It says hello by itself and asks its first question: past that it says nothing more.
            Thread.sleep(6000)
            js(instrumentation.context.assets.open("hand-$which.js").use { it.reader().readText() } + ";true")
            need("the hand is there") { js("typeof window.hand") == "\"object\"" }
            js("hand.ready(true); true")
            need("the disc is ready") { deck.output?.let { it.frames() > it.rate / 2 } == true }
        }
        override fun close() = scenario.close()
    }
    /** A finger that comes back before the page has read that the music is itself again, and lifts: old page and new one. */
    @Test fun aFingerThatComesBackEarly() {
        val silent = ArrayList<String>()
        for (which in listOf("old", "new")) for (busy in listOf(false, true)) {
            val what = "$which page, ${if (busy) "busy while the music came back" else "two short touches"}"
            start(album, 4, 1500)
            main { audio.setStreamVolume(AudioManager.STREAM_MUSIC, audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC), 0) }
            Page(which).use { page ->
                main { controller.seekTo(4, 1500) }
                val e = listen()
                Thread.sleep(1000)
                val before = now(e, 0.1)
                if (!busy) page.js("hand.grab(); hand.release(); window.took = hand.grab(); setTimeout(() => hand.release(), 400); true")
                else {
                    page.js("hand.grab(); true")
                    need("the disc is held") { deck.state == Deck.State.HELD }
                    // The page is busy from the moment the finger lifts until after the music is itself again.
                    page.js("setTimeout(() => { hand.release(); const end = performance.now() + 9000; while (performance.now() < end); window.took = hand.grab(); setTimeout(() => hand.release(), 400) }); true")
                    Thread.sleep(500)
                    say("$what: back in the player ${until(12.0) { deck.state == Deck.State.WARM }}")
                    need("the busy page is done", 20.0) { page.js("Boolean(window.took)") == "true" }
                }
                Thread.sleep(1500)
                val held = deck.state
                // As long as the app ever needs to give the music back, and more than anyone waits.
                val back = until(12.0) { !deck.sounds && deck.state != Deck.State.WAITING }
                Thread.sleep(1200)
                val after = now(e, 0.1)
                val plays = main { controller.isPlaying }
                e.end()
                say("$what: 1.5 s after the finger lifted $held; back $back, ${deck.state}; before $before, after $after; the player says it plays: $plays; the page: ${page.js("JSON.stringify([window.took, hand.place().scratching === true, window.failed])")}")
                if (after.loud < 0.1) silent.add(what)
                if (which == "old" && silent.isNotEmpty()) {
                    main { controller.pause() }; Thread.sleep(500); main { controller.play() }
                    val again = listen(); Thread.sleep(1200); say("$what: after pause and play ${now(again, 0.1)}, ${deck.state}"); again.end()
                }
            }
            main { controller.pause(); deck.release(); deck.ready(false) }
            Thread.sleep(500)
        }
        say("silent: $silent")
        assertTrue("the new page is silent: $silent", silent.none { it.startsWith("new") })
        assertTrue("the old page was not silent, so this proves nothing: $silent", silent.any { it.startsWith("old") })
    }
    /** The page ends, starts again or is hidden while a hand has the disc: nobody is left holding it. */
    @Test fun nobodyIsLeftHoldingIt() {
        for (how in listOf("the app is hidden", "the screen goes off", "the page is busy for ten seconds", "the page starts again", "the page ends")) {
            start(album, 4, 1500)
            Page("new").use { page ->
                page.js("hand.grab(); true")
                need("the disc is held") { deck.state == Deck.State.HELD }
                Thread.sleep(3000)
                val still = deck.state
                val began = SystemClock.elapsedRealtime()
                when (how) {
                    "the page starts again" -> page.js("location.reload(); true")
                    "the page ends" -> { val w = page.web(); main { w.loadUrl("chrome://crash") } }
                    "the app is hidden" -> UiDevice.getInstance(instrumentation).pressHome()
                    "the screen goes off" -> UiDevice.getInstance(instrumentation).sleep()
                    else -> page.js("setTimeout(() => { const end = performance.now() + 10000; setTimeout(() => hand.release()); while (performance.now() < end); }); true")
                }
                val free = until(40.0) { deck.state != Deck.State.HELD }
                val took = SystemClock.elapsedRealtime() - began
                val back = until(60.0) { !deck.sounds }
                say("$how: held still for 3 s it was $still; let go $free after $took ms, back $back, ${deck.state}, volume ${main { controller.volume }}, playing ${main { controller.isPlaying }}")
                if (still != Deck.State.HELD) wrong.add("$how: a hand that holds it still lost it")
                if (!free || !back) wrong.add("$how: it is still held")
                UiDevice.getInstance(instrumentation).wakeUp()
                shell("wm dismiss-keyguard")
            }
            main { controller.pause(); deck.release(); deck.ready(false) }
        }
        right()
    }
    /** With the app before one's eyes: Android 11 lets nobody behind it begin to record. */
    private fun inFront(what: () -> Unit) = androidx.test.core.app.ActivityScenario.launch(MainActivity::class.java).use { Thread.sleep(4000); what() }
    /** For whoever listens Android takes the sound another way: to begin and to end that is another route, as a headset is. */
    @Test fun anotherWayOut() = inFront {
        for (phase in listOf(Deck.State.WARM, Deck.State.HELD, Deck.State.LOOSE, Deck.State.SEEKING, Deck.State.NUDGING, Deck.State.MIXING)) {
            start(album, 4, 3000)
            Thread.sleep(500)
            if (phase != Deck.State.WARM) {
                need("the hand takes it") { main { deck.grab() } }
                need("held") { deck.state == Deck.State.HELD }
                hand(0.4, -3.0)
                if (phase != Deck.State.HELD) { main { deck.release() }; until(20.0) { deck.state >= phase || !deck.sounds } }
            }
            val e = listen()
            Thread.sleep(700)
            if (phase == Deck.State.HELD) main { deck.release() }
            val back = until(70.0) { !deck.sounds }
            Thread.sleep(800)
            val one = now(e, 0.1)
            e.end()
            Thread.sleep(700)
            val again = listen()
            Thread.sleep(900)
            val two = now(again, 0.1)
            again.end()
            val state = main { "${deck.state}, playing ${controller.isPlaying}, volume ${controller.volume}, song ${controller.currentMediaItemIndex} at ${controller.currentPosition}" }
            say("another way out while $phase: back $back; $one; and again $two; $state")
            for (h in listOf(one, two)) if (h.loud < 0.1 || abs(h.cents) > 5 || h.silent > 0.2) wrong.add("another way out while $phase: $h, silent for ${h.silent}, $state")
            main { controller.pause() }
        }
        right()
    }
    /** The same with Android's own player and nothing of ours: what is silent here too is not ours. */
    @Test fun anotherWayOutForAPlainPlayer() = inFront {
        val plain = android.media.MediaPlayer()
        plain.setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).build())
        plain.setDataSource(context, album[4]); plain.isLooping = true; plain.prepare(); plain.start()
        Thread.sleep(2000)
        repeat(2) { n ->
            val e = listen()
            Thread.sleep(1200)
            say("a plain player, way out $n: ${now(e, 0.1)}, it plays ${plain.isPlaying} at ${plain.currentPosition}")
            e.end()
            Thread.sleep(700)
        }
        // And one that begins once it is recorded.
        val e = listen()
        plain.pause(); plain.seekTo(0); plain.start()
        Thread.sleep(1200)
        say("a plain player that begins again while it is recorded: ${now(e, 0.1)}")
        e.end(); plain.release()
        // Ours, the same.
        start(album, 4, 1000)
        val f = listen()
        Thread.sleep(1200)
        val moved = now(f, 0.1)
        main { controller.pause() }; Thread.sleep(500); main { controller.play() }
        Thread.sleep(1200)
        val paused = now(f, 0.1)
        main { controller.seekTo(5, 1000) }
        Thread.sleep(1200)
        say("ours: moved $moved; after pause and play $paused; after another song ${now(f, 0.1)}")
        f.end()
    }
    /** The part of Android that makes the sound ends and starts again, as it does when a driver fails. */
    @Test fun theSoundOfAndroidStartsAgain() = inFront {
        for (disc in listOf(false, true)) repeat(2) { n ->
            start(album, 4, 1500)
            if (disc) { need("the hand takes it") { main { deck.grab() } }; need("held") { deck.state == Deck.State.HELD }; hand(0.3, -2.0); main { deck.release() } }
            val from = main { controller.currentMediaItemIndex }
            val said = shell("su 0 pkill -9 audioserver").trim()
            val states = ArrayList<String>()
            repeat(12) { Thread.sleep(500); val s = main { "song ${controller.currentMediaItemIndex} ${if (controller.isPlaying) "plays" else "stands (${controller.playbackState}, ${controller.playerError?.errorCodeName})"} ${deck.state}" }; if (states.lastOrNull() != s) states.add(s) }
            until(60.0) { !deck.sounds }
            main { audio.setStreamVolume(AudioManager.STREAM_MUSIC, audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC), 0) }
            val e = listen()
            Thread.sleep(1000)
            val after = now(e, 0.1)
            e.end()
            val now = main { controller.currentMediaItemIndex }
            say("Android's sound started again${if (disc) " with the disc let go" else ""}, $n ($said): from song $from, $states, in the end song $now, $after, volume ${main { controller.volume }}")
            if (after.loud < 0.1 || abs(after.cents) > 5) wrong.add("silent after Android's sound started again: $states, $after")
            main { controller.pause() }
            Thread.sleep(1000)
        }
        right()
    }
    private companion object { const val RATE = 48000 }
}
