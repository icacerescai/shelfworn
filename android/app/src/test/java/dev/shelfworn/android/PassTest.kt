package dev.shelfworn.android

import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.exoplayer.audio.AudioSink
import org.junit.Assert.*
import org.junit.Test
import java.io.ByteArrayOutputStream
import java.lang.reflect.Proxy
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.Random

/** When nobody touches the disc, what comes out of our part of the sound is what went in, byte by byte. */
class PassTest {
    private val out = ByteArrayOutputStream()
    /** Android may take only some of what it is given. */
    private var most = Int.MAX_VALUE
    private val ear = PlayerEar(Proxy.newProxyInstance(AudioSink::class.java.classLoader, arrayOf(AudioSink::class.java)) { _, method, args ->
        if (method.name == "handleBuffer") {
            val buffer = args[0] as ByteBuffer
            repeat(minOf(most, buffer.remaining())) { out.write(buffer.get().toInt()) }
            !buffer.hasRemaining()
        } else null
    } as AudioSink)
    private val random = Random(5)
    private var time = 0.0
    private fun configure(rate: Int, encoding: Int, channels: Int) = ear.configure(AudioSink.AudioSinkConfig.Builder(Format.Builder().setSampleRate(rate).setChannelCount(channels).setPcmEncoding(encoding).build()).build())
    private fun give(rate: Int, size: Int, blocks: Int = 20): Pair<ByteArray, ByteArray> {
        val given = ByteArrayOutputStream()
        out.reset()
        repeat(blocks) {
            val bytes = ByteArray(1152 * size).also(random::nextBytes)
            given.write(bytes)
            val buffer = ByteBuffer.allocateDirect(bytes.size).order(ByteOrder.nativeOrder()).put(bytes).apply { flip() }
            var tries = 0
            while (!ear.handleBuffer(buffer, time.toLong(), 1)) if (++tries > 100000) fail("it never takes it all")
            time += 1152 * 1e6 / rate
        }
        return given.toByteArray() to out.toByteArray()
    }
    @Test fun whatComesOutIsWhatWentIn() {
        for ((encoding, bytes) in listOf(C.ENCODING_PCM_16BIT to 2, C.ENCODING_PCM_24BIT to 3, C.ENCODING_PCM_32BIT to 4, C.ENCODING_PCM_FLOAT to 4, C.ENCODING_PCM_8BIT to 1)) for (channels in 1..2) for (rate in listOf(44100, 48000, 96000)) for (some in listOf(Int.MAX_VALUE, 1000 * bytes * channels)) {
            most = some
            val what = "$encoding, $channels sides, $rate, $some at a time"
            fun same(when_: String) { val (given, got) = give(rate, bytes * channels); assertArrayEquals("$what, $when_", given, got) }
            configure(rate, encoding, channels)
            same("untouched")
            ear.listen(); ear.flush(); same("while it is listened to")
            // As the disc does: silent, then open at a moment.
            ear.shut(); give(rate, bytes * channels, 5)
            ear.openAfter(0.0); give(rate, bytes * channels, 10)
            same("after the disc gave it back")
            ear.stop(); ear.open(); same("once it is over")
            ear.pause(); ear.play(); same("after a pause")
            ear.shut(); ear.open(); ear.flush(); same("after another place")
        }
    }
}
