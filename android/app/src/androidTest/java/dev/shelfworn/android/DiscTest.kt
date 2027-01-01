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
import android.os.SystemClock
import android.util.Log
import android.webkit.WebView
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.UiDevice
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.sin

/** The disc under a hand, with the phone's own decoders and its own sound. The songs are made up: see [Tones]. */
@RunWith(AndroidJUnit4::class)
class DiscTest {
    private val instrumentation: Instrumentation = InstrumentationRegistry.getInstrumentation()
    private val context = instrumentation.targetContext
    private val formats = listOf("mp3", "m4a", "ogg", "opus", "flac", "wav")
    /**
     * Each night what the phone sounds like is measured to the hundredth of a second, which says something of the machine too.
     * For every change only what a person would hear counts: about a quarter of a second of music that is missing, or comes twice.
     */
    private val fine = InstrumentationRegistry.getArguments().getString("fine") == "true"
    /** Seconds the song may be off once it has changed hands. */
    private val most = if (fine) 0.03 else 0.15
    private lateinit var controller: MediaController
    private val deck get() = PlaybackService.deck!!

    private fun <T> main(block: () -> T): T { var result: Result<T>? = null; instrumentation.runOnMainSync { result = runCatching(block) }; return result!!.getOrThrow() }
    private fun waitUntil(what: String, seconds: Int = 15, condition: () -> Boolean) {
        val deadline = SystemClock.elapsedRealtime() + seconds * 1000
        while (SystemClock.elapsedRealtime() < deadline) { if (condition()) return; Thread.sleep(10) }
        fail("Timed out: $what")
    }
    private fun song(format: String, name: String = "tones"): Uri {
        val file = File(context.cacheDir, "$name.$format")
        if (!file.exists()) instrumentation.context.assets.open("$name.$format").use { from -> file.outputStream().use { from.copyTo(it) } }
        return Uri.fromFile(file)
    }
    /** For a person to read afterwards, and to listen to. */
    private fun keep(name: String, bytes: ByteArray) { InstrumentationRegistry.getArguments().getString("additionalTestOutputDir")?.let { File(it, name).writeBytes(bytes) } }
    private fun say(text: String) {
        Log.i("Disc", text)
        InstrumentationRegistry.getArguments().getString("additionalTestOutputDir")?.let { File(it, "disc.txt").appendText("$text\n") }
    }

    @Before fun connect() {
        controller = MediaController.Builder(context, SessionToken(context, ComponentName(context, PlaybackService::class.java))).buildAsync().get(15, TimeUnit.SECONDS)
        main { deck.away(false) }
    }
    @After fun leave() {
        listening?.end()
        main { deck.ready(false); controller.stop(); controller.clearMediaItems(); controller.release() }
        UiDevice.getInstance(instrumentation).wakeUp()
        // When its notification goes away Android's own screen may tell the player to stop, a moment later and whatever it is
        // doing by then: the next test does not begin before that.
        val notes = context.getSystemService(NotificationManager::class.java)
        waitUntil("its notification is gone") { notes.activeNotifications.isEmpty() }
        Thread.sleep(500)
    }
    private fun play(uri: Uri, at: Long = 0) = play(listOf(uri), 0, at)
    private fun play(songs: List<Uri>, index: Int, at: Long) {
        main { controller.setMediaItems(songs.mapIndexed { i, uri -> MediaItem.Builder().setUri(uri).setMediaId("song $i").build() }, index, at); controller.prepare(); controller.play() }
        // Android's screen can still be taking the notification of the test before away, and it tells the player to stop as it
        // does: see leave(). On a slow machine that word comes after this song has begun. It is then asked for again.
        waitUntil("it plays") { main {
            if (controller.playbackState == Player.STATE_IDLE) {
                say("something of Android stopped it as it began: asked again")
                controller.prepare()
                controller.play()
            }
            controller.isPlaying && controller.currentPosition > at + 300
        } }
    }
    /** What is around the disc is read little by little, and a hand gets no further than that: a phone that has just started takes a while. */
    private fun read(index: Int, seconds: Double) {
        val field = Deck::class.java.getDeclaredField("reader").apply { isAccessible = true }
        waitUntil("song $index is read from $seconds s on") { (field.get(deck) as AlbumReader?)?.let { reader -> reader.frame(index, seconds)?.let { reader.ready(it.toLong()) } } == true }
    }
    private fun place() = main { deck.at()?.seconds ?: (controller.currentPosition / 1000.0) }
    /** That the player is left where the disc was. This test hears of it a moment after the disc has given it back. */
    private fun stays(at: Double) {
        val until = SystemClock.elapsedRealtime() + 15_000
        while (abs(place() - at) >= 0.05 && SystemClock.elapsedRealtime() < until) Thread.sleep(10)
        assertEquals("the place", at, place(), 0.05)
    }
    private fun reader(songs: List<Uri>, index: Int, seconds: Double) = AlbumReader(songs.map { Song(it.toString()) }, index, seconds) { song, rate -> Decoder(context, Uri.parse(song.uri), rate) }.apply { start() }

    @Test fun everyFormatSoundsAsTheHandTurnsIt() {
        for (format in formats) {
            // From the middle, and back over what is read in pieces: the joins must not be heard.
            val reader = reader(listOf(song(format)), 0, 15.0)
            try {
                waitUntil("$format is read") { reader.failed || reader.window?.let { reader.ready(15L * it.rate) } == true }
                assertFalse("$format could not be read", reader.failed)
                val music = reader.window!!
                val bench = Bench(Voice(48000))
                fun keepUp() { reader.follow(bench.voice.position.toLong()); waitUntil("$format is at hand") { reader.failed || bench.voice.position.toLong().let { p -> p - music.from > 2.2 * music.rate && (music.to - p > 1.2 * music.rate || reader.left(p) < 2 * music.rate) } } }
                bench.voice.start(music, 15.0 * music.rate)
                bench.wait(0.0)
                for (speed in listOf(1.0, 2.0, 0.5, 0.0, -1.0, -4.0)) {
                    keepUp()
                    bench.hand(0.3) { speed }
                    val from = bench.frames()
                    val began = bench.voice.position
                    repeat(if (speed == -4.0) 5 else 2) { keepUp(); bench.hand(0.5) { speed } }
                    val left = bench.side(0, from)
                    val right = bench.side(1, from)
                    val went = (bench.voice.position - began) / music.rate
                    if (speed == 0.0) { assertTrue("$format is still", Tones.loudness(left) < 1e-4); assertEquals(0.0, went, 0.001); continue }
                    assertEquals("$format, pitch at $speed", Tones.NOTE * abs(speed), Tones.pitch(left, 48000), 6 * abs(speed))
                    val part = left.size / 4
                    val first = Tones.place(left.copyOf(part), right.copyOf(part))
                    val last = Tones.place(left.copyOfRange(3 * part, 4 * part), right.copyOfRange(3 * part, 4 * part))
                    assertEquals("$format, order at $speed", went * 3 / 4, last - first, 0.05 * abs(speed) + 0.02)
                    val click = maxOf(Tones.click(left), Tones.click(right))
                    say("$format at $speed: ${"%.1f".format(Tones.pitch(left, 48000))} Hz, from ${"%.2f".format(first)} to ${"%.2f".format(last)} s, worst click ${"%.4f".format(click)}")
                    assertTrue("$format clicks at $speed: $click", click < 0.06)
                }
            } finally { reader.close() }
        }
    }

    /** How many frames late the sound is, against what the song has at `from`: the best of all within 1500. */
    private fun late(pcm: ShortArray, from: Int, rate: Int, zero: Double): Int {
        fun off(late: Int, step: Int): Double { var sum = 0.0; for (i in from until from + 4000 step step) { val t = zero + (i - late).toDouble() / rate; val l = pcm[i * 2] / 32768.0 - Tones.left(t); val r = pcm[i * 2 + 1] / 32768.0 - Tones.right(t); sum += l * l + r * r }; return sum }
        return (-1500..1500).minBy { off(it, 7) }
    }
    @Test fun eachFileIsCountedFromItsFirstFrameToItsLast() {
        val wrong = ArrayList<String>()
        for (format in formats) for (n in 0..2) Decoder(context, song(format, "part$n"), null).use { file ->
            var pcm = ShortArray(0)
            var frames = 0
            var first = 0L
            fun read(most: Int) {
                frames = 0
                pcm = ShortArray(most * 2)
                while (frames < most) { val some = file.read(); if (some < 0) break; if (frames == 0) first = file.at; val taken = minOf(some, most - frames); System.arraycopy(file.pcm, 0, pcm, frames * 2, taken * 2); frames += taken }
            }
            read(500_000)
            val rate = file.rate
            val length = frames
            val start = late(pcm, 1600, rate, 9.0 * n)
            val end = late(pcm, frames - 6000, rate, 9.0 * n)
            // The end is read again, as going on past it must do no harm, and then a place in the middle.
            val more = file.read()
            file.seek(4L * rate)
            read(20_000)
            val middle = late(pcm, 8000, rate, 9.0 * n + first.toDouble() / rate)
            say("$format, song ${n + 1} alone: $length frames, rate $rate, late at the start by $start, at the end by $end, after a seek by $middle, then $more")
            if (abs(start) > 1 || abs(end) > 1) wrong.add("$format, song ${n + 1}: $start frames late at the start, $end at the end")
            // Some files only say how long they last to the millisecond.
            if (abs(length - 9 * rate) > rate / 1000) wrong.add("$format, song ${n + 1} has $length frames")
            if (more >= 0) wrong.add("$format, song ${n + 1} goes on after its end")
        }
        assertTrue(wrong.joinToString("\n"), wrong.isEmpty())
    }

    @Test fun theSongsOfADiscFollowOneAnotherBothWays() {
        val wrong = ArrayList<String>()
        for (format in formats) {
            val reader = reader((0..2).map { song(format, "part$it") }, 1, 4.0)
            try {
                waitUntil("$format is read") { reader.failed || reader.frame(1, 4.0)?.let { reader.ready(it.toLong()) } == true }
                assertFalse("$format could not be read", reader.failed)
                val bench = Bench(Voice(48000))
                bench.voice.start(reader.window!!, reader.frame(1, 4.0)!!)
                bench.wait(0.0)
                // From the middle one into the first, and from there into the last: each border is heard at normal speed.
                for (speed in listOf(-2.0, -1.0, 4.0, 1.0)) {
                    val from = bench.frames()
                    repeat(if (speed == 1.0) 30 else if (speed == 4.0) 7 else 10) {
                        val at = bench.voice.position.toLong()
                        reader.follow(at)
                        waitUntil("$format is at hand") { reader.failed || reader.ready(at) && reader.window!!.let { w -> at - w.from > w.rate * 1.2 && w.to - at > w.rate * 1.2 } }
                        bench.hand(0.25) { speed }
                    }
                    val left = bench.side(0, from + 2400)
                    val right = bench.side(1, from + 2400)
                    val click = maxOf(Tones.click(left), Tones.click(right)) / maxOf(1.0, abs(speed))
                    var least = 1.0
                    for (at in 0 until left.size - 240 step 120) least = minOf(least, Tones.loudness(left, at, at + 240) / (Tones.LOUD * 0.7071))
                    val end = left.size - 1440
                    val heard = Tones.place(left.copyOfRange(end - 9600, end), right.copyOfRange(end - 9600, end))
                    val now = reader.place(bench.voice.position)!!
                    val lost = heard - (13 + bench.turned - speed * 6240 / 48000)
                    say("$format, three songs at $speed: in song ${now.index + 1} at ${"%.2f".format(now.seconds)} s, heard at ${"%.3f".format(heard)}, ${"%.1f".format(lost * 1000)} ms from where it should; worst click ${"%.4f".format(click)}, least loud ${"%.2f".format(least)}")
                    if (click > 0.1) wrong.add("$format clicks at $speed: $click")
                    if (least < 0.5) wrong.add("$format has a hole at $speed: $least")
                    if (abs(lost) > 0.05 + 0.02 * abs(speed)) wrong.add("$format is $lost s off at $speed")
                    if (click > 0.1 || least < 0.5) keep("border-$format-$speed.wav", wav(FloatArray(left.size * 2) { if (it % 2 == 0) left[it / 2] else right[it / 2] }))
                }
            } finally { reader.close() }
        }
        assertTrue(wrong.joinToString("\n"), wrong.isEmpty())
    }

    @Test fun aHandGoesFromSongToSongAndAndroidSaysWhichOne() {
        val songs = (0..2).map { song("flac", "part$it") }
        val ear = listen()
        play(songs, 1, 1500)
        warm()
        read(0, 5.5)
        var said = ""
        main { deck.listener = { said = it.song } }
        assertTrue(main { deck.grab() })
        waitUntil("the disc is held") { deck.state == Deck.State.HELD }
        val before = place()
        val back = hand(1.5) { -3.0 }
        waitUntil("the player is in the song the hand went back to") { main { controller.currentMediaItem?.mediaId } == "song 0" }
        Thread.sleep(500) // what is on its way out
        assertEquals("song 0", said)
        assertEquals("where the hand left it", 9 + before + back, place(), 0.05)
        assertEquals("still under the hand", Deck.State.HELD, deck.state)
        val on = hand(1.5) { 4.0 }
        waitUntil("and on again") { main { controller.currentMediaItem?.mediaId } == "song 1" }
        Thread.sleep(500)
        assertEquals(before + back + on, place(), 0.08)
        // Let go right before the end of the first song: the disc takes it over the border, and the player after it. With two
        // more songs to go, however long the player takes.
        goesOn("over the border", ear) {
            if (deck.state != Deck.State.HELD) { assertTrue(main { deck.grab() }); waitUntil("the disc is held") { deck.state == Deck.State.HELD } }
            hand((main { deck.at()!!.let { it.index * 9 + it.seconds } } - 5) / 4) { -4.0 }
            waitUntil("in the first song") { main { controller.currentMediaItem?.mediaId } == "song 0" }
            Thread.sleep(500)
            hand(((9 - place() - 0.8) / 2).coerceAtLeast(0.1)) { 2.0 }
            main { deck.release() }
            waitUntil("in the next song") { main { controller.currentMediaItem?.mediaId } == "song 1" }
        }
        assertTrue(main { controller.isPlaying })
        // A pause keeps what was read, and only lets go of the way out. From a place of its own: how long it took to give it back
        // is not to say how much of the song is left.
        main { controller.seekTo(2, 1000) }
        waitUntil("it plays there") { main { controller.isPlaying && controller.currentPosition in 1100..3000 } }
        main { controller.pause() }
        waitUntil("the way out is shut") { deck.output == null }
        main { controller.play() }
        warm()
        read(1, 6.0)
        assertTrue(main { deck.grab() })
        waitUntil("the disc is held") { deck.state == Deck.State.HELD }
        val here = place()
        val far = hand(1.0) { -(here + 2) }
        waitUntil("back before the pause, and before the song") { main { controller.currentMediaItem?.mediaId } == "song 1" }
        Thread.sleep(500)
        assertEquals(9 + here + far, place(), 0.1)
        main { deck.listener = null; deck.release() }
    }

    @Test fun aSongThatIsAskedForTakesTheDiscFromTheHand() {
        val songs = (0..2).map { song("flac", "part$it") }
        val wrong = ArrayList<String>()
        for (moment in listOf(Deck.State.HELD, Deck.State.LOOSE, Deck.State.SEEKING, Deck.State.MEETING)) {
            play(songs, 0, 3000)
            warm()
            assertTrue(main { deck.grab() })
            waitUntil("the disc is held") { deck.state == Deck.State.HELD }
            hand(0.3) { 1.0 }
            if (moment != Deck.State.HELD) { main { deck.release() }; waitUntil("$moment") { deck.state >= moment } }
            // As the page does when another song of the same disc is touched: the same songs, from that one.
            main { controller.setMediaItems(songs.mapIndexed { i, uri -> MediaItem.Builder().setUri(uri).setMediaId("song $i").build() }, 2, 0); controller.prepare(); controller.play() }
            Thread.sleep(3000)
            val now = main { controller.currentMediaItem?.mediaId }
            val sounds = deck.state
            say("another song while the disc is $moment: $now, $sounds, at ${"%.2f".format(place())} s")
            if (now != "song 2" || sounds != Deck.State.WARM || place() !in 1.0..4.0) wrong.add("$moment: $now, $sounds, at ${place()}")
            main { deck.release(); controller.pause() }
            waitUntil("nobody has it") { deck.state <= Deck.State.WARM }
        }
        assertTrue(wrong.joinToString("\n"), wrong.isEmpty())
    }

    /** What the whole phone sounds like, with the player and the disc in it: only the shell may listen to that. */
    private inner class Ear : Thread("ear") {
        private val rate = 48000
        private val sound = ArrayList<FloatArray>()
        @Volatile private var over = false
        private val record: AudioRecord
        init {
            instrumentation.uiAutomation.adoptShellPermissionIdentity(Manifest.permission.RECORD_AUDIO, "android.permission.CAPTURE_AUDIO_OUTPUT")
            val least = AudioRecord.getMinBufferSize(rate, AudioFormat.CHANNEL_IN_STEREO, AudioFormat.ENCODING_PCM_16BIT)
            @Suppress("MissingPermission")
            record = AudioRecord(MediaRecorder.AudioSource.REMOTE_SUBMIX, rate, AudioFormat.CHANNEL_IN_STEREO, AudioFormat.ENCODING_PCM_16BIT, maxOf(least, rate * 4))
            assertEquals("the phone lets it listen", AudioRecord.STATE_INITIALIZED, record.state)
            record.startRecording()
            // Only for that: with it Android does not let the player be heard.
            instrumentation.uiAutomation.dropShellPermissionIdentity()
            start()
        }
        override fun run() {
            val some = ShortArray(960)
            while (!over) { val n = record.read(some, 0, some.size); if (n > 0) synchronized(sound) { sound.add(FloatArray(n) { some[it] / 32768f }) } }
        }
        fun heard() = synchronized(sound) { sound.sumOf { it.size } } / 2
        fun soFar(): FloatArray = synchronized(sound) { val all = FloatArray(heard() * 2); var at = 0; for (s in sound) { s.copyInto(all, at); at += s.size }; all }
        fun end(): FloatArray { listening = null; over = true; join(); record.stop(); record.release(); return soFar() }
    }
    private var listening: Ear? = null
    /** Before anything plays: for whoever listens Android takes the sound another way, and what was on its way out is lost. */
    private fun listen() = Ear().also { listening = it }
    private fun wav(both: FloatArray): ByteArray {
        val b = ByteBuffer.allocate(44 + both.size * 2).order(ByteOrder.LITTLE_ENDIAN)
        b.put("RIFF".toByteArray()).putInt(36 + both.size * 2).put("WAVEfmt ".toByteArray()).putInt(16).putShort(1).putShort(2).putInt(48000).putInt(192000).putShort(4).putShort(16).put("data".toByteArray()).putInt(both.size * 2)
        for (x in both) b.putShort((x * 32767).toInt().coerceIn(-32768, 32767).toShort())
        return b.array()
    }
    /**
     * Seconds of music the needle is ahead of what it would be had it only gone on at normal speed since the way out was opened:
     * both are counted by the sound itself, however slow the machine is. The songs have 44100 frames a second.
     */
    private fun ahead(): Double {
        val out = deck.output!!
        while (true) {
            val frames = out.frames()
            val at = out.voice.position
            // The place comes before the count: only what stays the same for a moment is of the same block.
            Thread.sleep(2)
            if (out.frames() == frames && out.voice.position == at) return at / 44100 - frames.toDouble() / out.rate
        }
    }
    /**
     * `steady` and `after`: frames of the recording, with the disc back at speed and with the player long back. `mixed`: the frame at which one began to give way to the other, or 0 if there was no time for that.
     * `stood`: seconds the sound of the whole phone stood still meanwhile.
     */
    private class Given(val steady: Int, val after: Int, val mixed: Int, val told: Double, val toldAt: Int, val stood: Double)
    /** From when the hand let go until the player has it. */
    private fun giveBack(ear: Ear): Given {
        waitUntil("the disc is back at speed") { deck.state >= Deck.State.SEEKING }
        val steady = ear.heard() + 4800
        // By the phone's clock of its sound, when a frame is heard: it only changes if some of it was late.
        val out = deck.output!!
        val frame = out.frames()
        val due = out.heardAt(frame)!!
        var mixed = 0
        waitUntil("the player has it back", BACK) {
            val now = main { deck.state }
            if (now == Deck.State.MIXING && mixed == 0) mixed = ear.heard()
            now == Deck.State.WARM
        }
        waitUntil("it plays") { main { controller.isPlaying } }
        Thread.sleep(400)
        var told = 0.0
        val toldAt = ear.heard()
        main { told = controller.currentMediaItemIndex * 9 + controller.currentPosition / 1000.0 }
        Thread.sleep(500)
        return Given(steady, ear.heard() - 14400, mixed, told, toldAt, (out.heardAt(frame)!! - due) / 1e9)
    }
    /**
     * What is heard from when the hand lets go until long after the player has it. The machine these tests run on has moments of
     * its own, in which nothing of the phone sounds: those say nothing of the disc, and it is done again. When there were none, it has to be right.
     */
    private fun goesOn(what: String, ear: Ear, letGo: () -> Unit) {
        repeat(3) { n ->
            letGo()
            val given = giveBack(ear)
            if (n == 2 || abs(given.stood) < 0.01) return assertGoesOn(what, given, ear.soFar())
            say("$what: the sound of the phone stood still for ${"%.1f".format(given.stood * 1000)} ms, once more")
        }
    }
    /** What was heard is one song that goes on, as many seconds of it as the recording lasts. */
    private fun assertGoesOn(what: String, given: Given, sound: FloatArray) {
        val left = Tones.side(sound, 0)
        val right = Tones.side(sound, 1)
        fun at(frame: Int) = Tones.place(left.copyOfRange(frame, frame + 9600), right.copyOfRange(frame, frame + 9600))
        val jump = at(given.after) - at(given.steady) - (given.after - given.steady) / 48000.0
        val told = given.told - at(given.toldAt - 4800)
        say("$what: at ${"%.2f".format(at(given.steady))} s, and ${"%.2f".format((given.after - given.steady) / 48000.0)} s later at ${"%.2f".format(at(given.after))}: a jump of ${"%.1f".format(jump * 1000)} ms, with the phone standing still for ${"%.1f".format(given.stood * 1000)}${if (given.mixed > 0) "" else ", in a hurry"}; the player says ${"%.0f".format(told * 1000)} ms more")
        if (given.mixed == 0 || abs(jump) > most) {
            keep("${what.replace(' ', '-')}.wav", wav(sound))
            say("$what: kept what was heard. Of its ${left.size} frames, compared at ${given.steady} and ${given.after}, handed over from ${given.mixed}; ${deck.output?.underruns} underruns")
        }
        // With no time to find the player's place the disc stops and the player goes on from there once it can: that is heard, but nothing is lost.
        if (given.mixed > 0) assertEquals("$what, the song goes on as if nothing had changed hands", 0.0, jump, most)
        else assertTrue("$what, the song goes on from where the disc stopped: $jump", jump in -1.5..0.1)
        // The player only looks at its clock now and then: what it says may be a quarter of a second old.
        assertEquals("$what, the player says where it is", 0.0, told, 0.4)
    }
    /** As a page would, from the thread of the page. */
    private fun hand(seconds: Double, speed: (Double) -> Double): Double {
        val start = SystemClock.uptimeMillis()
        var said = start
        var by = 0.0
        while (said - start < seconds * 1000) {
            Thread.sleep(8)
            val now = SystemClock.uptimeMillis()
            val some = speed((now - start) / 1000.0) * (now - said) / 1000
            by += some
            main { deck.turn(some, now.toDouble()) }
            said = now
        }
        return by
    }
    private fun warm() {
        main { deck.ready(true) }
        waitUntil("the disc is ready") { deck.output?.let { it.frames() > it.rate / 2 } == true }
    }

    @Test fun takesTheMusicAndGivesItBackWithNoGapAndNoClick() {
        val problems = ArrayList<String>()
        for (format in listOf("flac", "mp3", "m4a", "opus")) {
            // The machine these tests run on has moments of its own: what is wrong with the disc is wrong each time.
            var wrong = emptyList<String>()
            for (n in 1..3) { wrong = once(format, n); if (wrong.isEmpty()) break }
            if (wrong.isNotEmpty()) problems.add("$format: $wrong")
        }
        assertTrue(problems.joinToString("\n"), problems.isEmpty())
    }
    private fun once(format: String, n: Int): List<String> {
        val wrong = ArrayList<String>()
        val ear = Ear()
        val sound: FloatArray
        val grabbed: Int
        val dropped: Int
        val back: Int
        try {
            // What is recorded is as loud as the phone is set to, which is a setting of its own while it is recorded.
            val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
            main { audio.setStreamVolume(AudioManager.STREAM_MUSIC, audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC), 0) }
            play(song(format), 5000)
            warm()
            Thread.sleep(700)
            grabbed = ear.heard()
            assertTrue(main { deck.grab() })
            waitUntil("the disc is held") { deck.state == Deck.State.HELD }
            Thread.sleep(200)
            hand(1.2) { t -> 2 * sin(2 * PI * 2.5 * t) }
            Thread.sleep(150)
            dropped = ear.heard()
            main { deck.release() }
            waitUntil("the player has it back", BACK) { deck.state == Deck.State.WARM }
            back = ear.heard()
            Thread.sleep(900)
        } finally { sound = ear.end(); main { controller.pause(); deck.ready(false) } }
        keep("disc-$format-$n.wav", wav(sound))
        // Whatever that was, the player before the hand is what all of it is compared with.
        val loud = Tones.loudness(Tones.side(sound, 0), grabbed - 24000, grabbed - 9600) / (Tones.LOUD * 0.7071)
        assertTrue("nothing was recorded: $loud", loud > 0.01)
        for (i in sound.indices) sound[i] = (sound[i] / loud).toFloat()
        val left = Tones.side(sound, 0)
        val right = Tones.side(sound, 1)
        // What is recorded comes a little after it is asked for: from well before the grab to well after the end.
        val click = maxOf(Tones.click(left, grabbed - 9600, left.size - 4800), Tones.click(right, grabbed - 9600, right.size - 4800))
        if (fine && click > 0.12) wrong.add("click of $click")
        // From when the disc is back at speed, never a hole.
        var least = 1.0
        val piece = if (fine) 480 else 7200
        for (at in dropped + 28800 until left.size - 9600 step 480) least = minOf(least, Tones.loudness(left, at, at + piece) / (Tones.LOUD * 0.7071))
        if (least < 0.6) wrong.add("falls to $least")
        // The song goes on as if nothing had changed hands: the same place, before and after.
        fun at(frame: Int) = Tones.place(left.copyOfRange(frame, frame + 9600), right.copyOfRange(frame, frame + 9600))
        val before = back - 24000
        val after = left.size - 19200
        val jump = at(after) - at(before) - (after - before) / 48000.0
        if (abs(jump) > most) wrong.add("jumps $jump s")
        say("$format, take $n: worst click ${"%.4f".format(click)}, least loud ${"%.2f".format(least)}, jump of ${"%.1f".format(jump * 1000)} ms, back in ${"%.2f".format((back - dropped) / 48000.0)} s, ${deck.output?.underruns ?: "?"} underruns ${if (wrong.isEmpty()) "" else "WRONG $wrong"}")
        return wrong
    }

    @Test fun keepsThePlaceWhereTheHandLeftIt() {
        val ear = listen()
        goesOn("let go", ear) {
            play(song("flac"), 8000)
            warm()
            assertTrue(main { deck.grab() })
            waitUntil("the disc is held") { deck.state == Deck.State.HELD }
            Thread.sleep(300)
            val before = place()
            val by = hand(1.0) { -3.0 }
            Thread.sleep(400)
            val left = place()
            assertEquals("the disc went where the hand took it", before + by, left, 0.03)
            Thread.sleep(500)
            assertEquals("and stays under it", left, place(), 0.002)
            // Still, it only loses time; let go, it loses what the motor takes to speed it up, and no more.
            val still = main { ahead().also { deck.release() } }
            waitUntil("the disc is back at speed") { deck.output!!.voice.steady }
            val block = deck.output!!.burst.toDouble() / deck.output!!.rate
            assertEquals("the disc goes on from there", still - Voice.CATCH, ahead(), if (fine) 2 * block + 0.005 else most)
        }
        assertTrue(main { controller.isPlaying })
        assertEquals(1f, main { controller.volume }, 0f)
    }

    /** Where on the disc the last of the music was, out of what was recorded until it stopped. */
    private fun lastHeard(sound: FloatArray): Double {
        val left = Tones.side(sound, 0)
        val right = Tones.side(sound, 1)
        val pieces = left.size / 240
        val loud = (0 until pieces).maxOf { Tones.loudness(left, it * 240, it * 240 + 240) } / 2
        fun lastLoud(before: Int) = (before - 1 downTo 0).first { Tones.loudness(left, it * 240, it * 240 + 240) > loud }
        var last = lastLoud(pieces)
        var since = 0.0
        while (true) {
            // Only what sounded with no silence in between: before another place there is always one.
            var first = last
            while (last - first < 20 && lastLoud(first) == first - 1) first--
            // Its first and its last piece may be half silent. How high the note is says where the middle of the others is.
            val from = (first + 1) * 240
            val to = last * 240
            if (last - first >= 5) return Tones.place(left.copyOfRange(from, to), right.copyOfRange(from, to)) + ((to - from) / 2 + 240) / 48000.0 + since
            // Too little to tell: it is that much after what sounded before the silence.
            since += (last - first + 1) * 240 / 48000.0
            last = lastLoud(first)
        }
    }
    /** Where on the disc it stops when a hand takes it as soon as it can be taken. */
    private fun take(): Double {
        waitUntil("the hand takes it") { main { deck.grab() } }
        waitUntil("the disc is held") { deck.state == Deck.State.HELD }
        Thread.sleep(500)
        return main { deck.at()!!.let { it.index * 9 + it.seconds } }
    }
    private fun letGo() { main { controller.pause(); deck.ready(false); controller.setPlaybackSpeed(1f) }; waitUntil("nobody has it") { deck.state == Deck.State.OFF } }

    @Test fun stopsWhereItWasHeard() {
        val songs = (0..2).map { song("flac", "part$it") }
        val wrong = ArrayList<String>()
        fun stops(what: String, index: Int, at: Long, speed: Float = 1f, until: () -> Unit) {
            val ear = listen()
            play(songs, index, at)
            warm()
            main { controller.setPlaybackSpeed(speed) }
            until()
            val place = take()
            val off = place - lastHeard(ear.end())
            letGo()
            say("a hand on it, $what: it stops at ${"%.3f".format(place)}, ${"%.0f".format(off * 1000)} ms after what was heard")
            // What was on its way out is still heard for a moment after the disc has stopped. At another speed the player itself knows
            // less well where it is: that it is not taken for ahead is what counts there.
            if (off !in (if (speed != 1f) -0.3 else if (fine) -0.12 else -0.25)..(if (fine) 0.03 else 0.1)) wrong.add("$what: $off")
        }
        // Each time at another moment of what the player does by turns.
        for (n in 0..if (fine) 5 else 0) stops("as it plays", 1, 1000) { Thread.sleep(1000 + n * 37L) }
        for (n in 0..if (fine) 1 else 0) stops("at the end of a song", 0, 6000) { waitUntil("the end is near") { main { controller.currentMediaItemIndex == 1 || controller.currentPosition > 8650 + n * 100 } } }
        stops("at the end of the last one", 2, 6000) { waitUntil("the end is near") { main { controller.currentPosition > 8650 } } }
        stops("half as fast again", 1, 1000, 1.5f) { Thread.sleep(1500) }
        assertTrue("the disc stops where it was heard: $wrong", wrong.isEmpty())
    }

    @Test fun nothingOfBeforeCountsWhereItStops() {
        val songs = (0..2).map { song("flac", "part$it") }
        val wrong = ArrayList<String>()
        fun begins(what: String, from: Double?, move: () -> Unit) {
            val ear = listen()
            play(songs, 1, 1000)
            warm()
            Thread.sleep(1000)
            move()
            val place = take()
            val last = lastHeard(ear.end())
            letGo()
            // Taken before anything of the new place was heard, or nearly: the last there was is still of the old one.
            val heard = if (from != null && abs(last - from) > 0.5) from else last
            say("a hand on it right after $what: it stops at ${"%.3f".format(place)}, ${"%.0f".format((place - heard) * 1000)} ms after what was heard")
            // Never on ahead: that would be time that went by before. It may be behind, until the player has looked at its clock twice.
            if (place - heard !in -0.25..0.1 || from != null && place < from - 0.002) wrong.add("$what: ${place - heard}")
        }
        repeat(if (fine) 3 else 1) {
            begins("a seek", 15.0) { main { controller.seekTo(6000) } }
            begins("another song", 18.0) { main { controller.seekTo(2, 0) } }
            begins("a pause", null) { main { controller.pause() }; Thread.sleep(700); main { controller.play() } }
        }
        assertTrue("it stops where it had got to: $wrong", wrong.isEmpty())
    }

    /**
     * Once let go, the music comes back to its speed and stays there: nobody hears it look for the player. Ten ways of turning it, each
     * from another place; `turns` asks for more of them. The held note on the left says how fast it goes, every tenth of a second.
     */
    @Test fun isBackAtItsSpeedAndStaysThere() {
        val ways = listOf<Triple<String, Double, (Double) -> Double>>(
            Triple("thrown on", 0.85) { 6.5 }, Triple("thrown back", 0.85) { -6.5 }, Triple("slowly on", 3.1) { 0.7 }, Triple("slowly back", 3.1) { -0.7 },
            Triple("fast on", 0.4) { 8.0 }, Triple("fast back", 0.4) { -8.0 }, Triple("on and held", 1.2) { t -> if (t < 0.6) 1.0 else 0.0 }, Triple("back and held", 1.2) { t -> if (t < 0.6) -1.0 else 0.0 },
            Triple("a flick on", 0.6) { 3.3 }, Triple("a flick back", 0.6) { -3.3 })
        val turns = InstrumentationRegistry.getArguments().getString("turns")?.toInt() ?: ways.size
        val wrong = ArrayList<String>()
        val soon = ArrayList<Double>()
        val worst = ArrayList<Double>()
        val settled = ArrayList<Double>()
        for (n in 0 until turns) {
            val (name, seconds, speed) = ways[n % ways.size]
            // The machine these tests run on has moments of its own: what is wrong with the disc is wrong each time.
            for (take in 1..3) {
                val ear = listen()
                play(song("flac"), 10000L + n % 7 * 137)
                warm()
                read(0, 10.0)
                assertTrue(main { deck.grab() })
                waitUntil("the disc is held") { deck.state == Deck.State.HELD }
                hand(seconds, speed)
                val dropped = ear.heard()
                main { deck.release() }
                waitUntil("the player has it back", BACK) { deck.state == Deck.State.WARM }
                val back = ear.heard()
                Thread.sleep(900)
                val left = Tones.side(ear.end(), 0)
                main { controller.pause(); deck.ready(false) }
                // Five tenths together: what gives way at one moment is not a speed.
                val tenths = (dropped until left.size - 9600 step 4800).map { at -> Tones.pitch(left.copyOfRange(at, at + 4800), 48000) / Tones.NOTE - 1 }
                val off = (0 until tenths.size - 4).map { i -> tenths.subList(i, i + 5).sorted()[2] }
                val at = off.indices.firstOrNull { i -> (i until minOf(off.size, i + 3)).all { abs(off[it]) < 0.003 } }?.let { it / 10.0 + 0.2 } ?: 99.0
                val after = off.drop(SETTLED).maxOfOrNull { abs(it) } ?: 1.0
                val last = (off.indexOfLast { abs(it) > 0.003 } + 1) / 10.0 + 0.2
                say("speed, ${n + 1}, $name: near in ${"%.1f".format(at)} s, for good in ${"%.1f".format(last)} s, then off by up to ${"%.2f".format(after * 100)} %, the player has it in ${"%.1f".format((back - dropped) / 48000.0)} s")
                if (after < 0.003 || take == 3) {
                    soon.add(at); worst.add(after); settled.add(last)
                    if (after >= 0.003) wrong.add("$name: ${"%.2f".format(after * 100)} %")
                    break
                }
                if (turns > ways.size) { soon.add(at); worst.add(after); settled.add(last); wrong.add("$name: ${"%.2f".format(after * 100)} %"); break }
            }
        }
        fun middle(all: List<Double>) = all.sorted()[all.size / 2]
        say("speed, $turns turns: near in ${middle(soon)} s (${soon.max()} at most), for good in ${middle(settled)} s (${settled.max()} at most), off by ${"%.2f".format(middle(worst) * 100)} % (${"%.2f".format(worst.max() * 100)} at most)")
        assertTrue("the speed moves after it is back: $wrong", wrong.isEmpty())
    }
    @Test fun canBeTakenAgainBeforeItIsBack() {
        play(song("flac"), 8000)
        warm()
        repeat(12) { n ->
            assertTrue(main { deck.grab() })
            waitUntil("the disc is held") { deck.state == Deck.State.HELD }
            hand(0.1) { if (n % 2 == 0) 2.0 else -2.0 }
            main { deck.release() }
            Thread.sleep(n * 150L)
        }
        waitUntil("the player has it back", BACK) { deck.state == Deck.State.WARM }
        assertEquals(1f, main { controller.volume }, 0f)
        assertTrue(main { controller.isPlaying })
    }

    @Test fun whateverEndsTheMusicEndsTheDisc() {
        val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val device = UiDevice.getInstance(instrumentation)
        fun held(): Double {
            play(song("flac"), 8000)
            warm()
            assertTrue(main { deck.grab() })
            waitUntil("the disc is held") { deck.state == Deck.State.HELD }
            hand(0.3) { -2.0 }
            Thread.sleep(200)
            return place()
        }
        // A call: another one wants to be heard for a while. It goes on after it, from where the disc was.
        for (kind in listOf(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT, AudioManager.AUDIOFOCUS_GAIN)) {
            val left = held()
            val focus = AudioFocusRequest.Builder(kind).setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION).build())
                .setOnAudioFocusChangeListener({ }, Handler(Looper.getMainLooper())).build()
            assertEquals(AudioManager.AUDIOFOCUS_REQUEST_GRANTED, audio.requestAudioFocus(focus))
            waitUntil("the disc is let go") { !deck.sounds }
            waitUntil("nothing sounds") { main { !controller.isPlaying } && deck.output == null }
            stays(left)
            assertEquals(1f, main { controller.volume }, 0f)
            assertFalse("a hand takes nothing that does not play", main { deck.grab() })
            audio.abandonAudioFocusRequest(focus)
            if (kind == AudioManager.AUDIOFOCUS_GAIN_TRANSIENT) waitUntil("it goes on after the call") { main { controller.isPlaying } }
        }
        // The player's own button, as on a headset.
        val left = held()
        main { controller.pause() }
        waitUntil("the disc is let go") { !deck.sounds }
        stays(left)
        // Another place, asked for from outside: that one counts.
        held()
        main { controller.seekTo(20000) }
        waitUntil("the disc is let go") { !deck.sounds }
        waitUntil("it plays there") { main { controller.isPlaying && controller.currentPosition in 20100..22000 } }
        // The screen: the music goes on, with nobody's hand on it.
        val there = held()
        device.sleep()
        waitUntil("the player has it back") { !deck.sounds }
        waitUntil("and the disc is put away") { deck.output == null }
        assertTrue(main { controller.isPlaying })
        assertTrue(place() > there)
        assertEquals(1f, main { controller.volume }, 0f)
    }

    @Test fun aPartOfAFileEndsWhereItEnds() {
        val clip = MediaItem.ClippingConfiguration.Builder().setStartPositionMs(10000).setEndPositionMs(18000).build()
        main { controller.setMediaItem(MediaItem.Builder().setUri(song("flac")).setClippingConfiguration(clip).build(), 500); controller.prepare(); controller.play() }
        waitUntil("it plays") { main { controller.isPlaying } }
        warm()
        assertTrue(main { deck.grab() })
        waitUntil("the disc is held") { deck.state == Deck.State.HELD }
        hand(1.0) { -4.0 }
        Thread.sleep(300)
        assertEquals("the start of the song is the end of the way back", 0.0, place(), 0.05)
        val by = hand(1.5) { 6.0 }
        assertTrue(by > 8)
        Thread.sleep(700)
        assertEquals("and its end that of the way on", 8.0, place(), 0.05)
        main { deck.release() }
        waitUntil("the song ends") { main { !controller.isPlaying } }
        assertFalse(deck.sounds)
    }

    @Test fun howLongAHandWaitsToBeHeard() {
        play(song("flac"), 5000)
        var began = System.nanoTime()
        assertTrue(main { deck.grab() })
        waitUntil("the disc is held") { deck.state == Deck.State.HELD }
        say("cold grab: ${(System.nanoTime() - began) / 1_000_000} ms until the disc has it")
        main { deck.release() }
        waitUntil("the player has it back", BACK) { !deck.sounds }
        warm()
        // When the player was not found in time the disc gives way at once, and for a moment there is nothing that plays to be taken.
        waitUntil("the hand takes it") { began = System.nanoTime(); main { deck.grab() } }
        waitUntil("the disc is held") { deck.state == Deck.State.HELD }
        say("warm grab: ${(System.nanoTime() - began) / 1_000_000} ms until the disc has it")
        Thread.sleep(300)
        val out = deck.output!!
        val waits = ArrayList<Double>()
        repeat(40) { n ->
            val asked = System.nanoTime()
            main { deck.turn(if (n % 2 == 0) 0.05 else -0.05, asked / 1e6) }
            // The first block that is worked out from here on has it.
            val from = out.frames()
            waitUntil("it is written") { out.frames() > from }
            waits.add((out.heardAt(from)!! - asked) / 1e6)
            Thread.sleep(60)
        }
        waits.sort()
        say("turn to sound: half under ${"%.0f".format(waits[20])} ms, nine in ten under ${"%.0f".format(waits[36])} ms, and ${"%.0f".format(out.delay(System.nanoTime()) * 1000)} ms of it in Android's own queue; ${out.about}; ${out.underruns} underruns")
        assertTrue("turns are not heard in time: $waits", waits[20] in 0.0..250.0)
    }

    @Test fun thePageReachesIt() {
        play(song("flac"), 5000)
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            var web: WebView? = null
            scenario.onActivity { web = (it.findViewById<android.view.ViewGroup>(android.R.id.content).getChildAt(0) as android.view.ViewGroup).getChildAt(0) as WebView }
            fun js(script: String): String {
                val latch = CountDownLatch(1); var result = ""
                main { web!!.evaluateJavascript(script) { result = it; latch.countDown() } }
                assertTrue(latch.await(10, TimeUnit.SECONDS)); return result
            }
            waitUntil("the page is there", 30) { js("typeof android === 'object' && typeof android.onmessage === 'function'") == "true" }
            js("""window.__s = []; window.__a = new Map(); window.__old = android.onmessage; android.onmessage = (m) => { const d = JSON.parse(m.data); if (d.event === 'scratch') __s.push(d); else if (__a.has(d.id)) __a.get(d.id)(d); else __old(m) }
                window.__n = 500000; window.__ask = (what) => new Promise((ok) => { const id = ++__n; __a.set(id, ok); android.postMessage(JSON.stringify({ ...what, id })) }); true""")
            js("(async () => { window.__bad = await __ask({ do: 'turn', by: 'x', at: 0 }); window.__took = (await __ask({ do: 'ready', on: true }), await new Promise((ok) => setTimeout(ok, 1500)), await __ask({ do: 'grab' })) })(); true")
            waitUntil("the page takes it") { js("!!window.__took && 'ok' in __took") == "true" }
            assertEquals("\"bad\"", js("__bad.error"))
            waitUntil("the disc is held") { deck.state == Deck.State.HELD }
            js("""(async () => { const times = []; let was = performance.now(); for (let i = 0; i < 100; i++) { const t = performance.now(); await __ask({ do: 'turn', by: (was - t) / 1000, at: t }); was = t; times.push(performance.now() - t); await new Promise((ok) => setTimeout(ok, 8)) }
                times.sort((a, b) => a - b); window.__times = [times[50], times[90]]; await new Promise((ok) => setTimeout(ok, 3500)); await __ask({ do: 'release' }) })(); true""")
            waitUntil("the page hears that it is over", 30) { js("window.__times && __s.length > 0 && !__s.at(-1).on") == "true" }
            val rates = js("JSON.stringify([Math.min(...__s.filter((s) => s.held).map((s) => s.rate)), Math.max(...__s.filter((s) => !s.held && s.on).map((s) => s.rate)), __s.length])")
            assertEquals("the page hears how fast it goes: $rates", "true", js("__s.some((s) => s.held && s.rate < -0.2) && __s.some((s) => !s.held && s.on && s.rate > 0.9)"))
            // Held still, the app for testing says how long this phone takes.
            val told = ProcessBuilder("logcat", "-d", "-s", "Disc:I").start().inputStream.bufferedReader().readLines().lastOrNull { it.contains("From the finger to the sound") }
            assertNotNull("it does not say how long it takes", told)
            say("what a phone shows: ${told!!.substringAfter(": ")}")
            say("from the page and back: half under ${js("__times[0].toFixed(1)")} ms, nine in ten under ${js("__times[1].toFixed(1)")} ms")
        }
    }

    private companion object {
        /** Seconds the app gives itself at most to give the disc back: it looks for the player's place, and is then up to 40 s meeting it. */
        const val BACK = 60
        /** Tenths of a second after which nobody hears its speed move: thrown as hard as it goes, it needs a little more than one. */
        const val SETTLED = 14
    }
}
