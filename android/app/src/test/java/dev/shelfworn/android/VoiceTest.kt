package dev.shelfworn.android

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.sin
import kotlin.random.Random

class VoiceTest {
    private fun bench(at: Double = 15.0, source: Int = 44100): Bench = Bench(Voice(48000)).apply { voice.start(Tones.window(source, 30), at * source); wait(0.0) }

    @Test fun soundsAsFastAsTheHandTurnsItAndInItsOrder() {
        for (source in listOf(44100, 96000)) for (speed in listOf(1.0, 2.0, 0.5, -1.0, -2.0, 6.0)) {
            val it = bench(source = source)
            it.hand(0.3, jitter = 1.5) { speed }
            val from = it.frames()
            it.hand(0.6, jitter = 1.5) { speed }
            val left = it.side(0, from)
            val right = it.side(1, from)
            assertEquals("pitch at $speed", Tones.NOTE * abs(speed), Tones.pitch(left, 48000), 5 * abs(speed))
            val half = left.size / 2
            val before = Tones.place(left.copyOf(half), right.copyOf(half))
            val after = Tones.place(left.copyOfRange(half, left.size), right.copyOfRange(half, right.size))
            assertEquals("order at $speed", 0.3 * speed, after - before, 0.04 * abs(speed) + 0.02)
        }
    }
    @Test fun isSilentUnderAStillHandAndStaysWhereItIs() {
        val it = bench()
        it.wait(0.1)
        val place = it.voice.position
        val from = it.frames()
        it.wait(0.5)
        assertTrue(Tones.loudness(it.side(0, from)) < 1e-4)
        assertEquals(15.0 * 44100, place, 0.0)
        assertEquals(place, it.voice.position, 1.0)
    }
    @Test fun endsWhereTheHandTookIt() {
        val it = bench()
        it.wait(0.1)
        val before = it.voice.position
        var by = 0.0
        val dice = Random(1)
        repeat(200) { n -> val d = dice.nextDouble(-0.04, 0.04); by += d; it.voice.turn(d, it.now + n % 3); it.wait(0.008) }
        it.wait(0.2)
        assertEquals(by, (it.voice.position - before) / 44100, 0.0005)
    }
    /** What src/players/reel.js gave, on the PC, to the same hand: to the sample. */
    @Test fun feelsAsOnThePC() {
        val voice = Voice(48000)
        voice.start(Tones.window(48000, 20), 480000.0)
        val out = FloatArray(256)
        var blocks = 0
        for (line in javaClass.getResource("/reel.txt")!!.readText().trim().lines()) {
            val said = line.split(' ')
            when (said[0]) {
                "grab" -> voice.grab()
                "turn" -> voice.turn(said[1].toDouble(), said[2].toDouble())
                "release" -> voice.release()
                else -> {
                    voice.render(out, 128)
                    val where = "block ${blocks++}"
                    // The reel ends on a whole sample, to copy from there on: this one need not.
                    assertEquals(where, said[1].toDouble(), voice.position, 1.0)
                    assertEquals(where, said[2].toDouble(), voice.rate, 0.02)
                    if (blocks < 700) { assertEquals(where, said[3].toFloat(), out[128], 0.002f); assertEquals(where, said[4].toFloat(), out[255], 0.002f) }
                }
            }
        }
        assertTrue(blocks > 1500)
    }
    /** Some ways out take the sound in long pieces, with several moves of the hand in each. */
    @Test fun turnsEvenlyInLongBlocks() {
        val voice = Voice(48000)
        voice.start(Tones.window(44100, 30), 15.0 * 44100)
        val it = Bench(voice, 48000, 1088)
        it.wait(0.0)
        it.hand(1.2) { -1.0 }
        val left = it.side(0, 9600)
        // A note is always as long as the one before, and never falls silent.
        for (at in 0 until left.size - 480 step 240) assertEquals("at $at", Tones.NOTE, Tones.pitch(left.copyOfRange(at, at + 480), 48000), 60.0)
        assertTrue(Tones.click(left) < 0.02)
    }
    @Test fun doesNotClick() {
        val it = bench()
        it.wait(0.2)
        it.hand(2.0, jitter = 2.0) { t -> 2.5 * sin(2 * PI * 3 * t) }
        it.hand(0.4) { 1.8 }
        it.wait(0.1)
        it.hand(0.2) { -3.0 }
        it.voice.release()
        it.wait(1.5)
        it.voice.grab()
        it.wait(0.05)
        it.voice.release()
        it.wait(0.3)
        it.voice.fade(0f, 0.012)
        it.wait(0.1)
        // The disc stops at once under a hand, and is silent in three milliseconds: that is a corner, and a tenth of a cut.
        for (side in 0..1) assertTrue("${Tones.click(it.side(side))}", Tones.click(it.side(side)) < 0.1)
    }
    @Test fun aCutWouldBeNoticed() {
        val cut = FloatArray(48000) { (if (it < 24012) Tones.left(it / 48000.0) else Tones.left(it / 48000.0 + 0.00025)).toFloat() }
        assertTrue(Tones.click(cut) > 0.7)
        assertTrue(Tones.click(cut, 0, 24000) < 0.002)
    }
    @Test fun speedsUpAgainWhenItIsLetGoAndStaysAtItsSpeed() {
        val it = bench()
        it.hand(0.3) { -1.0 }
        it.voice.release()
        it.wait(0.02)
        assertFalse(it.voice.steady)
        it.wait(1.0)
        assertTrue(it.voice.steady)
        val before = it.voice.position
        val from = it.frames()
        it.wait(1.5)
        assertTrue(it.voice.steady)
        assertEquals(0.0, (it.voice.position - before) / 44100 - (it.frames() - from) / 48000.0, 0.0001)
        assertEquals(Tones.NOTE, Tones.pitch(it.side(0, from), 48000), 0.1)
    }
    @Test fun givesWayAtAMomentOfTheMusicAndNotOfTheClock() {
        val it = bench()
        it.voice.release()
        it.wait(1.0)
        val moment = it.voice.position + 0.5 * 44100
        it.voice.leave(moment, 0.04, 1.0)
        val from = it.frames()
        val began = it.voice.position
        it.wait(0.7)
        val left = it.side(0, from)
        val at = ((moment - began) / 44100 * 48000).toInt()
        assertEquals("all of it until then", Tones.LOUD * 0.7071, Tones.loudness(left, at - 960, at), 0.002)
        assertEquals("half of it half way", Tones.LOUD * 0.7071 / 2, Tones.loudness(left, at + 912, at + 1008), 0.005)
        assertEquals("and then nothing", 0.0, Tones.loudness(left, at + 1930, left.size), 1e-6)
        assertTrue(Tones.click(left) < 0.01)
    }
    @Test fun leavesInTheEndAlsoWhenItDoesNotGetThere() {
        // It is caught at the end of what there is, and the player sounds already: when more comes it must not be heard with it.
        val music = Tones.window(44100, 30)
        val it = Bench(Voice(48000))
        it.voice.start(music, 29.5 * 44100)
        it.voice.release()
        it.wait(0.3)
        it.voice.leave(30.5 * 44100, 0.04, 0.4)
        it.wait(0.5)
        assertTrue(it.voice.silent)
        music.append(ShortArray(44100 * 2) { 9000 }, 0, 44100)
        val from = it.frames()
        it.wait(0.3)
        assertEquals(0.0, Tones.loudness(it.side(0, from)), 1e-6)
    }
    @Test fun oneThatIsLetGoStillIsNotThrown() {
        for (speed in listOf(-4.0, 5.0)) {
            val it = bench()
            it.hand(0.4) { speed }
            val from = it.voice.position
            val began = it.frames()
            it.voice.release(still = true)
            it.wait(1.0)
            assertTrue(it.voice.steady)
            // From standstill to normal speed it falls 75 ms behind.
            assertEquals(1 - Voice.CATCH, (it.voice.position - from) / 44100, 0.05)
            assertTrue(Tones.click(it.side(0, began)) < 0.1)
        }
    }
    @Test fun oneThatIsThrownGoesOnByItselfForAWhile() {
        val it = bench()
        it.hand(0.3) { -2.5 }
        it.voice.release()
        val start = it.now
        while (it.voice.rate < 0) it.wait(0.0)
        assertEquals(346.0, it.now - start, 20.0)
        while (!it.voice.steady) it.wait(0.0)
        assertTrue(it.now - start < 1100)
    }
    /** A finger at the speed of a record, as a telephone said it: milliseconds of music, when it moved, and when that was heard of. */
    @Test fun goesOnAsFastAsTheHandAlsoWhenItsMovesComeInBursts() {
        val moves = listOf(17.7, 288, 278, 35.7, 304, 285, 17.8, 343, 294, 16.4, 366, 341, 37.5, 375, 341, 17.8, 407, 454, 53.4, 424, 485, 51.5, 471, 515, 35.5, 520, 546,
            34.6, 560, 578, 34.3, 591, 608, 34.0, 623, 640, 16.7, 655, 669, 33.8, 671, 675, 33.3, 703, 675, 17.0, 744, 737, 48.6, 759, 738, 15.6, 807, 821,
            33.8, 824, 853, 32.6, 855, 883, 32.6, 887, 916, 31.3, 927, 926, 37.6, 960, 927).map { it.toDouble() }.chunked(3)
        for (last in moves.size - 12..moves.size) for (after in listOf(1, 12, 40)) {
            val it = bench()
            val began = it.now
            for ((by, at, heard) in moves.take(last)) { while (it.now - began < heard) it.wait(0.0); it.voice.turn(by / 1000, began + at) }
            val lifted = moves[last - 1][2] + after
            while (it.now - began < lifted) it.wait(0.0)
            val from = it.frames()
            it.voice.release(rate = 1.0)
            it.wait(0.02)
            while (it.now - began < lifted + 500) { it.wait(0.0); assertEquals("after move $last, let go $after ms later", 1.0, it.voice.rate, 0.05) }
            assertTrue("after move $last, let go $after ms later", Tones.click(it.side(0), from - 200) < 0.1)
        }
    }
    @Test fun stopsAtTheEndsOfWhatThereIs() {
        val it = bench(at = 0.3)
        it.hand(0.5) { -2.0 }
        assertEquals(Voice.EDGE.toDouble(), it.voice.position, 2.0)
        it.hand(0.3) { 1.0 }
        assertTrue(it.voice.position > 0.2 * 44100)
        for (side in 0..1) assertTrue(Tones.click(it.side(side)) < 0.02)
        val end = bench(at = 29.8)
        end.voice.release()
        end.wait(1.0)
        assertTrue(end.voice.position < 30 * 44100)
        assertTrue(Tones.click(end.side(0)) < 0.02)
    }
    @Test fun findsTheSameMusicElsewhere() {
        val music = Tones.window(44100, 30)
        val found = Alignment.find(music.mono(300000, 4096), music.mono(300000 - 5000, 4096 + 9000))
        assertEquals(5000, found.at)
        assertTrue(found.likeness > 0.999)
        for (by in listOf(3, 4999, 21077, 40004)) assertEquals(by, Alignment.find(music.mono(300000, 4096), music.mono(300000L - by, 4096 + 44100)).at)
        assertEquals(0.0, Alignment.find(FloatArray(4096), FloatArray(9000)).likeness, 0.0)
    }
    @Test fun theWindowDropsWhatIsFarthest() {
        val music = PcmWindow(44100, 10)
        fun some(from: Int, count: Int) = ShortArray(count * 2) { (from + it / 2).toShort() }
        music.clear(5000)
        music.append(some(5000, 700), 0, 700)
        music.append(some(5700, 700), 0, 700)
        assertEquals(6400 - 1024, music.from.toInt())
        for (f in music.from until music.to) assertEquals(f.toInt(), music.left(f))
        music.prepend(some(5000, 376), 0, 376)
        assertEquals(5000, music.from.toInt())
        assertEquals(6024, music.to.toInt())
        for (f in music.from until music.to) assertEquals(f.toInt(), music.right(f))
    }
}
