package dev.shelfworn.android

import android.os.Process
import java.io.IOException
import kotlin.math.max
import kotlin.math.min

/**
 * Keeps the music around the disc decoded, both ways and through the whole disc, as if all its songs were one tape: what
 * comes next follows on by itself, and what came before is read a piece at a time and joined where the two sound the same.
 * Where a song ends the next one begins, with no hole. A song that cannot be read is left out, as the player does.
 */
class AlbumReader(val songs: List<Song>, index: Int, seconds: Double, private val open: (Song, Int?) -> Source) : Thread("disc reader") {
    /** Seconds of a song. */
    class Place(val index: Int, val seconds: Double)
    /** A song on the tape: the frame its own second 0 is, and those where it begins and ends as far as it is known. */
    private class Part(val index: Int, val zero: Long, val from: Long, val to: Long)
    /** Where the disc is: a frame when the disc is what sounds, and a place when it is the player. */
    private class Asked(val frame: Long?, val place: Place)
    private class Reading(val index: Int, val source: Source) {
        /** The frame of the tape where the file starts. */
        var zero = 0L
        val at get() = source.at + zero
        val next get() = source.next + zero
        fun seek(frame: Long) = source.seek(max(0L, frame - zero))
    }

    /** The song repeats: the tape ends where it does, both ways, and no hand takes it to another. Said before it starts. */
    var alone = false
    /** Once it is known how it sounds. */
    @Volatile var window: PcmWindow? = null; private set
    @Volatile var failed = false; private set
    @Volatile private var asked = Asked(null, Place(index, seconds))
    @Volatile private var over = false
    /** The songs there are in the window, in their order. */
    @Volatile private var parts = emptyList<Part>()
    @Volatile private var bad = emptySet<Int>()
    @Volatile private var ahead: Reading? = null
    @Volatile private var behind: Reading? = null

    /** The player is here. */
    fun follow(index: Int, seconds: Double) { asked = Asked(null, Place(index, seconds)) }
    /** The disc is here, and what is around it is not to be thrown away. */
    fun follow(frame: Long) { asked = Asked(frame, asked.place) }
    fun close() { over = true; interrupt() }

    fun place(frame: Double): Place? {
        val part = parts.lastOrNull { frame >= it.from } ?: parts.firstOrNull() ?: return null
        return Place(part.index, max(0.0, (frame - part.zero) / window!!.rate))
    }
    fun frame(index: Int, seconds: Double): Double? = parts.firstOrNull { it.index == index }?.let { it.zero + seconds * window!!.rate }
    /** Whether it can be turned both ways from here, or as far as the disc goes. */
    fun ready(frame: Long): Boolean {
        val music = window ?: return false
        val near = music.rate / 4
        return frame in music.from..music.to && (music.to - frame >= near || ended(music)) && (frame - music.from >= near || begun(music))
    }
    /** Frames to the end of the last song, as far as is known. */
    fun left(frame: Long) = parts.lastOrNull()?.let { if (after(it.index) == null && it.to != Long.MAX_VALUE) it.to - frame else null } ?: Long.MAX_VALUE

    /** Seconds a place in this song may be off. */
    fun doubt(index: Int) = (ahead?.takeIf { it.index == index } ?: behind?.takeIf { it.index == index })?.source?.doubt ?: 0.5

    private fun after(index: Int): Int? = if (alone) null else (index + 1 until songs.size).firstOrNull { it !in bad }
    private fun before(index: Int): Int? = if (alone) null else (index - 1 downTo 0).firstOrNull { it !in bad }
    private fun ended(music: PcmWindow) = parts.lastOrNull()?.let { music.to >= it.to && after(it.index) == null } ?: false
    private fun begun(music: PcmWindow) = parts.firstOrNull()?.let { music.from <= it.from && before(it.index) == null } ?: false

    override fun run() {
        try {
            Process.setThreadPriority(Process.THREAD_PRIORITY_AUDIO)
            var music = start(asked.place)
            while (!over) {
                val now = asked
                val at = now.frame ?: frame(now.place.index, now.place.seconds)?.toLong()
                // Elsewhere on the disc: it starts again from there.
                if (at == null || (now.frame == null && (at < music.from - music.rate || at > music.to + music.rate))) { music = start(now.place); continue }
                val left = at - music.from
                val right = music.to - at
                val more = !ended(music)
                val earlier = !begun(music)
                val piece = min(3 * music.rate, music.size / 8)
                when {
                    more && right < music.rate -> forward(music)
                    earlier && left < 2 * music.rate -> backward(music, piece)
                    more && right < min(6 * music.rate, music.size / 4) -> forward(music)
                    earlier && left < min(8 * music.rate, music.size / 2) -> backward(music, piece)
                    else -> sleep(30)
                }
                val seen = parts.filter { it.to >= music.from && it.from <= music.to }
                if (seen.isNotEmpty() && seen.size < parts.size) parts = seen
            }
        } catch (_: InterruptedException) {
        } catch (_: Exception) { failed = true
        } finally { ahead?.source?.close(); behind?.source?.close() }
    }

    private fun reading(index: Int, zero: Long) = Reading(index, open(songs[index], window?.rate)).also { it.zero = zero - offset(index, it.source.rate) }
    /** Frames of the file before the song. */
    private fun offset(index: Int, rate: Int) = (songs[index].first * rate).toLong()
    private fun end(index: Int, zero: Long, rate: Int) = songs[index].last?.let { zero - offset(index, rate) + (it * rate).toLong() } ?: Long.MAX_VALUE

    private fun start(place: Place): PcmWindow {
        ahead?.source?.close(); behind?.source?.close()
        ahead = null; behind = null
        val index = place.index
        val now = reading(index, 0).also { ahead = it }
        var rate = now.source.rate
        val at = max(0.0, place.seconds - 0.5)
        now.seek((at * rate).toLong() - (WARM * rate).toLong())
        var frames = now.source.read()
        // Some files only say how many frames they have a second once they are heard.
        rate = now.source.rate
        now.zero = -offset(index, rate)
        val from = (at * rate).toLong()
        while (frames >= 0 && now.next <= from) frames = now.source.read()
        if (frames < 0) throw IOException("nothing there")
        val skipped = max(0L, from - now.at).toInt()
        val music = window ?: PcmWindow(rate)
        music.clear(now.at + skipped)
        parts = listOf(Part(index, 0, if (from == 0L) music.from else 0, end(index, 0, rate)))
        window = music
        add(music, now.source.pcm, skipped, frames - skipped)
        return music
    }
    /** What was just decoded, up to the end of the song. */
    private fun add(music: PcmWindow, pcm: ShortArray, skipped: Int, frames: Int) {
        val count = min(frames.toLong(), parts.last().to - music.to).toInt()
        if (count > 0) music.append(pcm, skipped, count)
    }
    /** The rest of what was decoded last, from where the window ends. */
    private fun rest(music: PcmWindow, from: Reading) {
        if (from.next > music.to && music.to >= from.at) add(music, from.source.pcm, (music.to - from.at).toInt(), (from.next - music.to).toInt())
    }
    /** The song ends where the window does. */
    private fun ends(music: PcmWindow) { val p = parts.last(); parts = parts.dropLast(1) + Part(p.index, p.zero, p.from, music.to) }

    private fun forward(music: PcmWindow) {
        val part = parts.last()
        val now = ahead
        if (music.to >= part.to) return follow(music, part)
        if (now == null || now.index != part.index) {
            now?.source?.close()
            ahead = null
            ahead = reading(part.index, part.zero)
            return join(music, ahead!!, part)
        }
        if (now.next != music.to) return join(music, now, part)
        val frames = now.source.read()
        if (frames < 0) ends(music) else add(music, now.source.pcm, 0, frames)
    }
    /** The song after this one. */
    private fun follow(music: PcmWindow, part: Part) {
        val index = after(part.index) ?: return
        val song = songs[index]
        val zero = music.to
        val now = ahead
        if (now != null && now.index == part.index && song.uri == songs[part.index].uri && song.first == songs[part.index].last) {
            // Another part of the same file: it goes on.
            ahead = Reading(index, now.source).also { it.zero = now.zero }
            parts = parts + Part(index, zero, zero, end(index, zero, music.rate))
            return rest(music, ahead!!)
        }
        try {
            now?.source?.close()
            ahead = null
            val next = reading(index, zero).also { ahead = it }
            if (song.first > 0) next.seek(zero - (WARM * music.rate).toLong())
            var frames = next.source.read()
            while (frames >= 0 && next.next <= zero) frames = next.source.read()
            if (frames < 0) throw IOException("nothing there")
            // It begins at once, whatever number its first frame has.
            if (next.at > zero) next.zero -= next.at - zero
            parts = parts + Part(index, zero, zero, end(index, zero, music.rate))
            rest(music, next)
        } catch (e: InterruptedException) { throw e
        } catch (_: Exception) { ahead?.source?.close(); ahead = null; bad = bad + index }
    }
    /** After a long way back, what was ahead is no longer there: it is read again, from where it was left. */
    private fun join(music: PcmWindow, now: Reading, part: Part) {
        val doubt = (now.source.doubt * music.rate).toInt()
        now.zero = part.zero - offset(part.index, music.rate)
        val base = music.to - 2 * doubt - LIKE
        val piece = piece(now, base, 3 * doubt + 2 * LIKE)
        val shift = shift(piece, base, music, music.to - LIKE - doubt, doubt, part)
        val skipped = (music.to - base + shift).toInt()
        val count = min(piece.size / 2L, now.next - base).toInt() - skipped
        // From here on its frames are counted as the window's.
        now.zero -= shift
        add(music, piece, skipped, max(0, count))
        rest(music, now)
        // At the end of the file, or of the song: there is no more to come.
        if (now.next != music.to && music.to < part.to) ends(music)
    }

    private fun backward(music: PcmWindow, most: Int) {
        val part = parts.first()
        if (music.from <= part.from) return precede(music, part, most)
        var now = behind
        if (now == null || now.index != part.index) {
            now?.source?.close()
            behind = null
            now = reading(part.index, part.zero).also { behind = it }
        }
        now.zero = part.zero - offset(part.index, music.rate)
        val doubt = (now.source.doubt * music.rate).toInt()
        val count = min(most.toLong(), music.from - part.from).toInt()
        val base = music.from - count - doubt
        val piece = piece(now, base, count + 3 * doubt + LIKE)
        val shift = shift(piece, base, music, music.from + doubt / 2, doubt, part)
        // Where the frame `music.from` is in the piece.
        val here = (music.from - base + shift).toInt()
        // Read from the very start of the file, nothing is a guess: the song begins where the file does.
        val first = if (songs[part.index].first == 0.0 && base - (WARM * music.rate).toLong() <= now.zero) max(0L, now.zero - base).toInt() else -1
        val some = if (first >= 0) min(most, here - first) else min(count, here)
        if (some > 0) music.prepend(piece, here - some, some)
        val begins = if (first >= 0) music.from + max(0, some) - here - (base - now.zero) else if (some <= 0) music.from else return
        parts = listOf(Part(part.index, part.zero, begins, part.to)) + parts.drop(1)
    }
    /** The song before this one: its end is where this one begins. */
    private fun precede(music: PcmWindow, part: Part, most: Int) {
        val index = before(part.index) ?: return
        val song = songs[index]
        val seam = part.from
        if (song.uri == songs[part.index].uri && song.last == songs[part.index].first) {
            val zero = part.zero - offset(part.index, music.rate) + offset(index, music.rate)
            behind = behind?.let { if (it.index == part.index) Reading(index, it.source) else it }
            parts = listOf(Part(index, zero, zero, seam)) + parts
            return
        }
        try {
            behind?.source?.close()
            behind = null
            val now = reading(index, 0).also { behind = it }
            val stop = song.last?.let { (it * music.rate).toLong() } ?: Long.MAX_VALUE
            val begin = offset(index, music.rate)
            var length = most.toLong()
            var tail = ShortArray(0)
            var count = 0
            var ends = 0L
            while (!over) {
                // How long a file lasts is only what it says of itself: when there is nothing there, it is looked for before.
                val from = max(begin, (min(stop, (now.source.seconds * music.rate).toLong()) - length))
                now.zero = 0
                now.seek(from - (WARM * music.rate).toLong())
                count = 0
                while (true) {
                    val frames = now.source.read()
                    if (frames < 0) break
                    val skipped = max(0L, from - now.at).toInt()
                    val some = (min(stop, now.next) - now.at).toInt() - skipped
                    if (some > 0) {
                        // Only the end of it is wanted, however long it turns out to be.
                        if (count > 2 * most) { System.arraycopy(tail, (count - most) * 2, tail, 0, most * 2); count = most }
                        if (tail.size < (count + some) * 2) tail = tail.copyOf((count + some) * 3)
                        System.arraycopy(now.source.pcm, skipped * 2, tail, count * 2, some * 2)
                        count += some
                        ends = min(stop, now.next)
                    }
                    if (now.next >= stop) break
                }
                if (count >= music.rate / 2 || from == begin) break
                length *= 4
            }
            if (count == 0) throw IOException("nothing there")
            val some = min(count, most)
            music.prepend(tail, count - some, some)
            val zero = seam - (ends - begin)
            parts = listOf(Part(index, zero, min(zero, music.from), seam)) + parts
        } catch (e: InterruptedException) { throw e
        } catch (_: Exception) { behind?.source?.close(); behind = null; bad = bad + index }
    }

    /** `count` frames from `base`, with silence where the file has none. */
    private fun piece(now: Reading, base: Long, count: Int): ShortArray {
        val piece = ShortArray(count * 2)
        now.seek(base - (WARM * now.source.rate).toLong())
        while (!over) {
            val frames = now.source.read()
            if (frames < 0) break
            val from = max(base, now.at)
            val to = min(base + count, now.next)
            if (to > from) System.arraycopy(now.source.pcm, ((from - now.at) * 2).toInt(), piece, ((from - base) * 2).toInt(), ((to - from) * 2).toInt())
            if (now.next >= base + count) break
        }
        return piece
    }
    /** From where to where the tape has the file of this song without a break, which may be several songs. */
    private fun stretch(part: Part): Pair<Long, Long> {
        val all = parts
        fun together(a: Part, b: Part) = songs[a.index].uri == songs[b.index].uri && songs[a.index].last == songs[b.index].first
        var first = all.indexOf(part)
        var last = first
        while (first > 0 && together(all[first - 1], all[first])) first--
        while (last < all.size - 1 && together(all[last], all[last + 1])) last++
        return all[first].from to all[last].to
    }
    /** How many frames later the piece has what the window has at `at`, which is to be of the same file. */
    private fun shift(piece: ShortArray, base: Long, music: PcmWindow, at: Long, doubt: Int, part: Part): Long {
        val start = (at - base).toInt() - doubt
        val (from, to) = stretch(part)
        if (at < max(music.from, from) || at + LIKE > min(music.to, to) || start < 0 || (start + LIKE + 2 * doubt) * 2 > piece.size) return 0
        val inside = FloatArray(LIKE + 2 * doubt) { (piece[(start + it) * 2] + piece[(start + it) * 2 + 1]) / 65536f }
        val found = Alignment.find(music.mono(at, LIKE), inside)
        return if (found.likeness > 0.8) (found.at - doubt).toLong() else 0
    }

    private companion object {
        /** Seconds a decoder needs before what it gives is right, when it starts in the middle: an mp3 leans on up to six of its blocks before. */
        const val WARM = 0.35
        const val LIKE = 4096
    }
}
