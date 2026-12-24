package dev.shelfworn.android

import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.exoplayer.audio.AudioSink
import org.junit.Assert.*
import org.junit.Test
import java.lang.reflect.Proxy
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.Collections
import java.util.IdentityHashMap
import kotlin.math.abs

/** What is known of the sound once it was given to Android, and what the player's own sound passes through. */
class OutputTest {
    @Test fun knowsWhereTheMusicIsAlsoAfterAnotherWayOutIsOpened() {
        val written = Written(48000)
        var now = 0L
        fun play(from: Double, blocks: Int) = repeat(blocks) { written.wrote(480, from + (it + 1) * 480, 1.0); now += 10_000_000 }
        written.opened()
        play(0.0, 3000)
        written.stamped(3000 * 480 - 960L, now)
        assertEquals(3000 * 480 - 960.0, written.heard(now, 0)!!.frame, 1.0)
        // The disc was taken a moment ago, and a headset is joined: it is still this time's.
        val since = written.frames() - 4800
        written.opened()
        play(3000 * 480.0, 100)
        written.stamped(100 * 480 - 960L, now)
        assertEquals(3100 * 480 - 960.0, written.heard(now, since)!!.frame, 1.0)
        assertEquals(0.02, written.delay(now), 0.001)
        assertEquals(now + 20_000_000, written.heardAt(written.frames())!!.toDouble().toLong())
    }

    @Test fun knowsHowOldThePlaceIsThatThePlayerSays() {
        var time = 0L
        val ear = PlayerEar(Proxy.newProxyInstance(AudioSink::class.java.classLoader, arrayOf(AudioSink::class.java)) { _, method, _ -> if (method.name == "getCurrentPositionUs") time else null } as AudioSink)
        fun look(at: Long) { time = at; ear.getCurrentPositionUs(false) }
        fun old() = ear.looked.since(System.nanoTime() + 200_000_000)
        val stops = mapOf<String, () -> Unit>("a pause" to { ear.pause() }, "a seek or another song" to { ear.flush() }, "going on" to { ear.play() }, "the end" to { ear.reset() })
        for ((what, stop) in stops) {
            look(1_000_000)
            look(1_100_000)
            assertEquals("it goes", 0.2, old(), 0.05)
            stop()
            assertEquals("after $what nothing of before counts", 0.0, old(), 0.0)
            look(5_000_000)
            assertEquals("after $what it may not go yet", 0.0, old(), 0.0)
            look(5_100_000)
            assertEquals("after $what it goes again", 0.2, old(), 0.05)
            stop()
        }
        look(AudioSink.CURRENT_POSITION_NOT_SET)
        look(1_000_000)
        assertEquals("it did not say where it was", 0.0, old(), 0.0)
        val looked = Looked()
        looked.at(1000, 1_000_000_000)
        looked.at(2000, 1_100_000_000)
        looked.at(2000, 1_200_000_000)
        assertEquals("it stands still by itself", 0.0, looked.since(1_300_000_000), 0.0)
        looked.at(3000, 1_300_000_000)
        assertEquals("never more than half a second", 0.5, looked.since(9_000_000_000), 0.0)
    }
    @Test fun theSongGoesOnFromWhereThePlayerSaidButNotPastItsEnd() {
        assertEquals(5.2, Deck.goneOn(5.0, 0.2, 1f, 30.0), 1e-9)
        assertEquals("at another speed", 5.3, Deck.goneOn(5.0, 0.2, 1.5f, 30.0), 1e-6)
        assertEquals("at its end", 30.0, Deck.goneOn(29.9, 0.2, 1f, 30.0), 0.0)
        assertEquals("a file that lasts more than it says", 30.1, Deck.goneOn(30.1, 0.2, 1f, 30.0), 0.0)
        assertEquals("nobody knows how long it is", 30.1, Deck.goneOn(29.9, 0.2, 1f, -9223372036854775.0), 1e-9)
    }

    private class Sink {
        /** Each buffer that came, and what was in it. */
        val buffers: MutableSet<ByteBuffer> = Collections.newSetFromMap(IdentityHashMap())
        val bytes = ArrayList<ByteArray>()
        val ear = PlayerEar(Proxy.newProxyInstance(AudioSink::class.java.classLoader, arrayOf(AudioSink::class.java)) { _, method, args ->
            if (method.name == "handleBuffer") {
                val buffer = args[0] as ByteBuffer
                buffers.add(buffer)
                bytes.add(ByteArray(buffer.remaining()).also { buffer.get(it) })
                true
            } else null
        } as AudioSink)
        fun configure(encoding: Int) = ear.configure(AudioSink.AudioSinkConfig.Builder(Format.Builder().setSampleRate(48000).setChannelCount(2).setPcmEncoding(encoding).build()).build())
    }
    private val encodings = linkedMapOf(C.ENCODING_PCM_24BIT to 3, C.ENCODING_PCM_16BIT to 2, C.ENCODING_PCM_32BIT to 4, C.ENCODING_PCM_FLOAT to 4, C.ENCODING_PCM_8BIT to 1)
    private fun tone(encoding: Int, first: Int, frames: Int): ByteBuffer {
        val out = ByteBuffer.allocateDirect(frames * 2 * encodings[encoding]!!).order(ByteOrder.nativeOrder())
        for (i in 0 until frames * 2) {
            val x = Tones.left((first + i / 2) / 48000.0)
            when (encoding) {
                C.ENCODING_PCM_8BIT -> out.put((x * 127 + 128).toInt().toByte())
                C.ENCODING_PCM_16BIT -> out.putShort((x * 32767).toInt().toShort())
                C.ENCODING_PCM_24BIT -> { val n = (x * 8388607).toInt(); out.put(n.toByte()); out.put((n shr 8).toByte()); out.put((n shr 16).toByte()) }
                C.ENCODING_PCM_32BIT -> out.putInt((x * 2147483647).toInt())
                else -> out.putFloat(x.toFloat())
            }
        }
        out.flip()
        return out
    }
    @Test fun knowsThePlayersMusicInEveryKindOfSound() {
        for (encoding in encodings.keys) {
            val sink = Sink()
            sink.configure(encoding)
            sink.ear.listen()
            sink.ear.flush()
            for (n in 0 until 12) assertTrue(sink.ear.handleBuffer(tone(encoding, n * 1024, 1024), n * 1024 * 1_000_000L / 48000, 1))
            val piece = sink.ear.piece()
            assertNotNull("encoding $encoding is not heard", piece)
            val first = (piece!!.time * 48000 / 1e6).toInt()
            for (i in 0 until 500) assertEquals("encoding $encoding, $i", Tones.left((first + i) / 48000.0), piece.mono[i].toDouble(), 0.02)
        }
    }
    @Test fun shutThePlayerIsSilentAndUsesNoMoreMemoryForIt() {
        for (encoding in encodings.keys) {
            val sink = Sink()
            sink.configure(encoding)
            sink.ear.shut()
            for (n in 0 until 200) assertTrue(sink.ear.handleBuffer(tone(encoding, n * 1024, 1024), n * 1024 * 1_000_000L / 48000, 1))
            val silence = if (encoding == C.ENCODING_PCM_8BIT) 128.toByte() else 0.toByte()
            assertTrue("encoding $encoding is heard", sink.bytes.all { all -> all.all { it == silence } })
            assertTrue("encoding $encoding: ${sink.buffers.size} buffers for 200", sink.buffers.size <= 2)
            // And then it opens, at its moment, with what there was.
            val opens = sink.ear.openAfter(0.0)
            sink.bytes.clear()
            for (n in 200 until 210) assertTrue(sink.ear.handleBuffer(tone(encoding, n * 1024, 1024), n * 1024 * 1_000_000L / 48000, 1))
            assertTrue(opens > 200 * 1024 * 1e6 / 48000)
            assertTrue("encoding $encoding stays shut", sink.bytes.last().any { abs(it - silence) > 20 })
        }
    }
}
