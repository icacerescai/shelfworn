package dev.shelfworn.android

import org.junit.Assert.*
import org.junit.Test
import java.io.IOException
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/** The songs of a disc as one tape, with files that are made up as they are read: the song of [Tones], cut in pieces. */
class AlbumReaderTest {
    /** A piece of the song from one second to another, in a file of its own. `off`: how wrong the places of the file are, in seconds, but at its start. */
    private class Made(val from: Double, val to: Double, override val rate: Int, val off: Double, override val doubt: Double) : Source {
        private val whole = (to * rate).toLong() - (from * rate).toLong()
        private val begin = (from * rate).toLong()
        private var place = 0L
        override val seconds get() = whole.toDouble() / rate + off
        override var pcm = ShortArray(0)
        override var at = 0L
        override var next = 0L
        override fun seek(frame: Long) {
            // As a file of blocks does: somewhat before, and where it says it is may not be right.
            place = max(0, frame - frame % 1152)
            next = place
            if (place > 0) place = max(0L, min(whole, place - (off * rate).toLong()))
        }
        override fun read(): Int {
            val count = min(1152L, whole - place).toInt()
            if (count <= 0) return -1
            pcm = ShortArray(count * 2)
            for (i in 0 until count) { val t = (begin + place + i).toDouble() / rate; pcm[i * 2] = (Tones.left(t) * 32767).toInt().toShort(); pcm[i * 2 + 1] = (Tones.right(t) * 32767).toInt().toShort() }
            at = next; next += count; place += count
            return count
        }
        override fun close() { }
    }
    private fun waitUntil(what: String, condition: () -> Boolean) = waitUntil({ what }, condition)
    private fun waitUntil(what: () -> String, condition: () -> Boolean) {
        val end = System.nanoTime() + 10_000_000_000
        while (System.nanoTime() < end) { if (condition()) return; Thread.sleep(1) }
        fail("Timed out: ${what()}")
    }
    private class Disc(val reader: AlbumReader, val bench: Bench)
    private fun disc(songs: List<Song>, index: Int, seconds: Double, open: (Song, Int?) -> Source): Disc {
        val reader = AlbumReader(songs, index, seconds, open).apply { start() }
        waitUntil("the disc is read") { reader.failed || reader.frame(index, seconds)?.let { reader.ready(it.toLong()) } == true }
        assertFalse(reader.failed)
        val bench = Bench(Voice(48000))
        bench.voice.start(reader.window!!, reader.frame(index, seconds)!!)
        bench.wait(0.0)
        return Disc(reader, bench)
    }
    /** Turns it for a while, never faster than it can be read. */
    private fun Disc.turn(seconds: Double, speed: Double) {
        repeat((seconds / 0.1).toInt()) {
            reader.follow(bench.voice.position.toLong())
            waitUntil({ "it is at hand: ${bench.voice.position} in ${reader.window!!.from}..${reader.window!!.to}, ${where()}, ${reader.isAlive}" }) { reader.failed || reader.ready(bench.voice.position.toLong()) && (reader.window!!.let { w -> w.to - bench.voice.position > w.rate * 1.2 || reader.left(bench.voice.position.toLong()) < w.rate * 2 }) }
            bench.hand(0.1) { speed }
        }
    }
    private fun Disc.where(): AlbumReader.Place { bench.wait(0.1); return reader.place(bench.voice.position)!! }
    private val cuts = listOf(0.0, 6.0, 9.5, 17.0, 24.0)
    private val songs = (0..3).map { Song("$it") }
    private fun files(off: Double = 0.0, doubt: Double = 0.08, rates: List<Int> = listOf(44100, 44100, 44100, 44100)) = { song: Song, want: Int? ->
        val i = song.uri.toInt()
        val made = Made(cuts[i], cuts[i + 1], rates[i], off, doubt)
        if (want == null || want == made.rate) made else Changed(made, want)
    }
    /** As [Decoder] does with a song of another rate. */
    private class Changed(val from: Made, override val rate: Int) : Source {
        private var way: Resampler? = null
        override val doubt get() = from.doubt
        override val seconds get() = from.seconds
        override var pcm = ShortArray(0)
        override var at = 0L
        override var next = 0L
        override fun seek(frame: Long) { from.seek(frame * from.rate / rate); way = null }
        override fun read(): Int {
            while (true) {
                val frames = from.read()
                val some = if (frames < 0) (way ?: return -1).end() else { if (way == null) { way = Resampler(from.rate, rate, from.at); next = way!!.first }; way!!.give(from.pcm, frames) }
                if (frames < 0) way = null
                if (some.isEmpty()) { if (frames < 0) return -1; continue }
                pcm = some; at = next; next += some.size / 2
                return some.size / 2
            }
        }
        override fun close() { }
    }

    /** From the third song back into the first and on into the last: nothing is heard but the one song they are cut from. */
    private fun through(open: (Song, Int?) -> Source, off: Double = 0.0, seam: Double = 0.03) {
        val disc = disc(songs, 2, 3.0, open)
        try {
            for ((seconds, speed) in listOf(4.0 to -1.0, 2.0 to -3.0, 1.0 to 2.0, 3.0 to 4.0, 1.0 to 1.0)) {
                val from = disc.bench.frames()
                disc.turn(seconds, speed)
                // Where it starts is a guess too, in such a file.
                val said = 12.5 - off + disc.bench.turned
                val left = disc.bench.side(0, from + 4800)
                val right = disc.bench.side(1, from + 4800)
                assertEquals("pitch at $speed", Tones.NOTE * abs(speed), Tones.pitch(left, 48000), 4 * abs(speed))
                assertTrue("a click of ${Tones.click(left)} at $speed", Tones.click(left) < seam * max(1.0, abs(speed)))
                assertTrue("a click of ${Tones.click(right)} at $speed", Tones.click(right) < seam * max(1.0, abs(speed)))
                // Not the very last of it: there the hand has stopped already.
                val end = left.size - 1440
                val n = 9600
                assertEquals("the place in what is heard, at $speed", said - speed * (1440 + n / 2) / 48000, Tones.place(left.copyOfRange(end - n, end), right.copyOfRange(end - n, end)), 0.02 * abs(speed) + 0.03)
                val now = disc.where()
                val song = cuts.indexOfLast { it <= said }
                assertEquals("the song at $said", song, now.index)
                assertEquals("the place in it", said - cuts[song], now.seconds, 0.02 + 2 * off)
            }
        } finally { disc.reader.close() }
    }
    @Test fun goesThroughTheWholeDiscBothWays() = through(files())
    @Test fun filesWhosePlacesAreOnlyGuessedAreJoinedByEar() = through(files(off = 0.21, doubt = 0.5), 0.21)
    /** Where the rate changes, a dozen samples are worked out from one side only: next to nothing, but not nothing. */
    @Test fun songsOfOtherRatesSoundTheSame() = through(files(rates = listOf(48000, 96000, 44100, 22050)), seam = 0.08)
    @Test fun songsThatArePartsOfAFileFollowOneAnother() {
        val parts = (0..3).map { Song("whole", cuts[it], cuts[it + 1]) }
        val disc = disc(parts, 2, 3.0) { _, _ -> Made(0.0, 30.0, 44100, 0.0, 0.08) }
        try {
            disc.turn(3.0, -3.0)
            assertEquals(0, disc.where().index)
            assertEquals(12.5 + disc.bench.turned, disc.where().seconds, 0.01)
            disc.turn(4.0, 4.0)
            assertEquals(3, disc.where().index)
            assertEquals(12.5 + disc.bench.turned - 17, disc.where().seconds, 0.01)
            assertTrue(max(Tones.click(disc.bench.side(0)), Tones.click(disc.bench.side(1))) < 0.12)
        } finally { disc.reader.close() }
    }
    @Test fun stopsSoftlyAtTheTwoEndsOfTheDiscAndNowhereElse() {
        val disc = disc(songs, 1, 1.0, files())
        try {
            disc.turn(4.0, -4.0)
            var now = disc.where()
            assertEquals(0, now.index)
            assertEquals(0.0, now.seconds, 0.05)
            disc.turn(8.0, 4.0)
            now = disc.where()
            assertEquals(3, now.index)
            assertEquals(7.0, now.seconds, 0.05)
            // The end was there, not a wall: what is heard has no cut in it.
            assertTrue(max(Tones.click(disc.bench.side(0)), Tones.click(disc.bench.side(1))) < 0.12)
            disc.turn(1.0, -2.0)
            assertEquals("and back from it at once", 5.0, disc.where().seconds, 0.06)
        } finally { disc.reader.close() }
    }
    @Test fun aSongThatCannotBeReadIsLeftOut() {
        val good = files()
        val disc = disc(songs, 2, 1.0) { song, want -> if (song.uri == "1") throw IOException("no") else good(song, want) }
        try {
            disc.turn(1.0, -3.0)
            assertEquals(0, disc.where().index)
            assertEquals(4.0, disc.where().seconds, 0.05)
            disc.turn(1.0, 4.0)
            assertEquals(2, disc.where().index)
        } finally { disc.reader.close() }
    }
    @Test fun aSongThatRepeatsIsAllThereIsOfTheDisc() {
        val reader = AlbumReader(songs, 1, 1.0, files()).also { it.alone = true; it.start() }
        try {
            waitUntil("its end is found") { reader.failed || reader.left(0) != Long.MAX_VALUE }
            assertFalse(reader.failed)
            val start = reader.frame(1, 0.0)!!.toLong()
            assertEquals(3.5, reader.left(start).toDouble() / reader.window!!.rate, 0.1)
            assertNull("the one after is not on the tape", reader.frame(2, 0.0))
            assertNull("nor the one before", reader.frame(0, 0.0))
            // The player goes to another: it is read from there.
            reader.follow(3, 2.0)
            waitUntil("another song") { reader.frame(3, 2.0)?.let { reader.ready(it.toLong()) } == true }
        } finally { reader.close() }
    }
    @Test fun followsThePlayerElsewhereAndKeepsWhatItHas() {
        val reader = AlbumReader(songs, 0, 1.0, files()).apply { start() }
        try {
            waitUntil("the start") { reader.frame(0, 1.0)?.let { reader.ready(it.toLong()) } == true }
            reader.follow(3, 6.0)
            waitUntil("another song") { reader.frame(3, 6.0)?.let { reader.ready(it.toLong()) } == true }
            waitUntil("and what is before it") { reader.frame(2, 6.0)?.let { it > reader.window!!.from } == true }
            val from = reader.window!!.from
            reader.follow(2, 7.0)
            Thread.sleep(80)
            assertTrue("a place that is there is not read again", reader.window!!.from <= from)
            assertFalse(reader.failed)
        } finally { reader.close() }
    }
}
