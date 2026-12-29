package dev.shelfworn.android

import java.util.concurrent.ConcurrentLinkedQueue
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Decoded music around where the disc is: one stretch with no holes, of 16-bit stereo. One thread writes it and another
 * reads it, with no lock: what is dropped is always the end that is farthest from the reader.
 * A frame is one sample of both sides. Their numbers only say which comes after which, and may be less than 0.
 */
class PcmWindow(val rate: Int, power: Int = 20) {
    val size = 1 shl power
    private val mask = size - 1
    private val data = ShortArray(size * 2)
    /** The first frame there is. */
    @Volatile var from = 0L; private set
    /** The one after the last. */
    @Volatile var to = 0L; private set

    fun clear(at: Long) { to = at; from = at }
    fun left(frame: Long) = data[(frame.toInt() and mask) * 2].toInt()
    fun right(frame: Long) = data[(frame.toInt() and mask) * 2 + 1].toInt()
    fun mono(frame: Long, count: Int) = FloatArray(count) { val i = ((frame + it).toInt() and mask) * 2; (data[i] + data[i + 1]) / 65536f }
    private fun put(frame: Long, source: ShortArray, first: Int, count: Int) {
        var done = 0
        while (done < count) {
            val at = (frame + done).toInt() and mask
            val now = min(count - done, size - at)
            System.arraycopy(source, (first + done) * 2, data, at * 2, now * 2)
            done += now
        }
    }
    fun append(source: ShortArray, first: Int, count: Int) {
        if (to + count - from > size) from = to + count - size
        put(to, source, first, count)
        to += count
    }
    fun prepend(source: ShortArray, first: Int, count: Int) {
        if (to - (from - count) > size) to = from - count + size
        put(from - count, source, first, count)
        from -= count
    }
}

/** The same music twice, decoded from two places or by two hands: how far one is from the other. */
object Alignment {
    private const val COARSE = 4
    class Found(val at: Int, val likeness: Double)

    /** Where in `inside` the whole of `what` is. A likeness of 1 is the same; in silence there is nothing to find, and it is 0. */
    fun find(what: FloatArray, inside: FloatArray): Found {
        val last = inside.size - what.size
        val rough = likenesses(thin(what), thin(inside), 0, last / COARSE)
        // From this far off one wave looks like the next one: all the places that look well are seen from near.
        val good = rough.indices.filter { i -> rough[i] >= (rough.getOrNull(i - 1) ?: 0.0) && rough[i] >= (rough.getOrNull(i + 1) ?: 0.0) }.sortedByDescending { rough[it] }.take(64)
        var found = Found(0, 0.0)
        for (i in good) {
            val from = max(0, (i - 1) * COARSE)
            likenesses(what, inside, from, min(last, (i + 1) * COARSE)).forEachIndexed { k, likeness -> if (likeness > found.likeness) found = Found(from + k, likeness) }
        }
        return found
    }
    private fun thin(all: FloatArray) = FloatArray(all.size / COARSE) { i -> var sum = 0f; for (k in 0 until COARSE) sum += all[i * COARSE + k]; sum / COARSE }
    private fun likenesses(what: FloatArray, inside: FloatArray, first: Int, last: Int): DoubleArray {
        var mine = 0.0
        for (x in what) mine += x * x
        return DoubleArray(max(0, last - first + 1)) { lag ->
            var both = 0.0
            var other = 0.0
            for (i in what.indices) { val x = inside[first + lag + i]; both += what[i] * x; other += x * x }
            if (mine < 1e-7 * what.size || other < 1e-7 * what.size) 0.0 else both / sqrt(mine * other)
        }
    }
}

/**
 * The needle. Follows a hand over a [PcmWindow], or goes on by itself at normal speed, and gives what is heard. It has to feel
 * as on the PC: what it does with a hand is what src/players/reel.js does, with the same numbers, and VoiceTest compares them.
 * [render] is for the thread that makes the sound; everything else is for the one that gives the orders.
 */
class Voice(private val outRate: Int) {
    private sealed interface Order
    private class Start(val window: PcmWindow, val at: Double) : Order
    private object Grab : Order
    private class Turn(val by: Double, val at: Double) : Order
    private class Release(val still: Boolean, val rate: Double) : Order
    private class Fade(val to: Float, val seconds: Double) : Order
    private class Leave(val at: Double, val seconds: Double, val within: Double) : Order

    private val orders = ConcurrentLinkedQueue<Order>()
    /** At this frame, with the hand on the disc: still, and so in silence. */
    fun start(window: PcmWindow, frame: Double) { orders.add(Start(window, frame)) }
    fun grab() { orders.add(Grab) }
    /** Seconds of music, signed, and when the hand did it, in milliseconds of any clock. */
    fun turn(by: Double, at: Double) { orders.add(Turn(by, at)) }
    /** `still`: it is not thrown, however fast it went. `rate`: how fast the hand went, or else it goes on as fast as it goes at that moment. */
    fun release(still: Boolean = false, rate: Double = Double.NaN) { orders.add(Release(still, rate)) }
    fun fade(to: Float, seconds: Double) { orders.add(Fade(to, seconds)) }
    /** Goes silent when it comes to this frame, or after `within` seconds if it does not: something else sounds by then. */
    fun leave(frame: Double, seconds: Double, within: Double) { orders.add(Leave(frame, seconds, within)) }

    /** The frame of the window under the needle. */
    @Volatile var position = 0.0; private set
    /** Music per second: 1 is normal, 0 is still, less is backwards. */
    @Volatile var rate = 0.0; private set
    /** Let go, and back at normal speed. */
    @Volatile var steady = false; private set
    @Volatile var silent = true; private set

    private var window: PcmWindow? = null
    /** Frames of the music in each one of the output, at normal speed. */
    private var step = 1.0
    private var held = false
    private var free = true
    private var place = 0.0
    private var speed = 0.0
    private var target = 0.0    // where the hand has taken the disc
    private var cursor = 0.0    // on its way there, at an even pace; `place` follows it closely
    private var pace = 0.0
    private var tail = 0
    private var thrown = Double.NaN // how fast it is to go before the motor takes over
    private var lastTurn = Double.NaN
    private var open = 0.0      // shut under a still hand
    private var level = 0f
    private var levelTo = 0f
    private var levelStep = 0f
    private var leaving = Double.POSITIVE_INFINITY
    private var latest = Long.MAX_VALUE
    private val follow = 1 - exp(-1 / (0.003 * outRate))
    private val shutting = 1 / (0.003 * outRate)
    private val coast = 1 - exp(-1 / (COAST * outRate))
    private val catch = 1 - exp(-1 / (CATCH * outRate))

    /**
     * What was ordered, and the frame it is for. In a long block come several moves of the hand at once: each keeps its distance
     * from the one before, also over the end of the block, or the disc would jump and stop. One that comes too late for that
     * leaves some room for the next ones, so that it does not happen again. None waits longer than two blocks.
     */
    private class Due(val order: Order, val frame: Long)
    private val late = ArrayDeque<Due>()
    private var clock = 0L
    private var moved = 0L
    private var movedAt = Double.NaN

    private fun hear(frames: Int) {
        while (true) {
            val order = orders.poll() ?: break
            var frame = late.lastOrNull()?.frame ?: clock
            if (order == Grab) movedAt = Double.NaN
            if (order is Turn) {
                if (frames > LONG) {
                    val due = if (movedAt.isNaN()) -1L else moved + ((order.at - movedAt) * outRate / 1000).toLong()
                    frame = max(frame, min(if (due < clock) clock + frames / 4 else due, clock + 2L * frames))
                }
                moved = frame
                movedAt = order.at
            }
            late.addLast(Due(order, frame))
        }
    }
    private fun obey(frame: Long, low: Double, high: Double) {
        while (true) {
            if ((late.firstOrNull() ?: return).frame > frame) return
            when (val order = late.removeFirst().order) {
                is Start -> {
                    window = order.window
                    step = order.window.rate.toDouble() / outRate
                    place = order.at
                    speed = 0.0; open = 0.0
                    level = 1f; levelTo = 1f
                    leaving = Double.POSITIVE_INFINITY
                    takeHold()
                }
                Grab -> if (!held) takeHold()
                is Turn -> if (held) {
                    // Each event is spread over its own interval, and what is still owed of the ones before goes with it.
                    val ms = if (lastTurn.isNaN()) 8.0 else (order.at - lastTurn).coerceIn(4.0, 24.0)
                    lastTurn = order.at
                    target += order.by * step * outRate
                    if (low <= high) target = target.coerceIn(low, high)
                    pace = min(MOST * step, abs(target - cursor) * 1000 / (ms * outRate))
                }
                is Release -> if (held) {
                    held = false
                    free = false
                    // The last move and the lift can come together: it is finished before the motor takes over.
                    tail = if (cursor == target) 0 else (0.024 * outRate).toInt()
                    if (order.still) {
                        // It stays under the hand, where it is, until it has stopped.
                        target = cursor
                        tail = -(0.018 * outRate).toInt()
                    } else if (!order.rate.isNaN()) {
                        // Its moves come in bursts: at this moment the needle may be racing after one, or waiting for the next.
                        target = cursor
                        tail = 0
                        thrown = order.rate.coerceIn(-MOST, MOST)
                    }
                }
                is Fade -> { levelTo = order.to; levelStep = (1 / (order.seconds * outRate)).toFloat(); leaving = Double.POSITIVE_INFINITY }
                is Leave -> { leaving = order.at; levelStep = (1 / (order.seconds * outRate)).toFloat(); latest = frame + (order.within * outRate).toLong() }
            }
        }
    }
    private fun takeHold() {
        held = true
        free = false
        tail = 0
        thrown = Double.NaN
        pace = 0.0
        lastTurn = Double.NaN
        cursor = place
        target = place
    }

    /** `frames` of stereo, from -1 to 1. */
    fun render(out: FloatArray, frames: Int) {
        // Read once: what is there now stays there for all of this block.
        val before = window
        hear(frames)
        obey(clock, before?.let { (it.from + EDGE).toDouble() } ?: 0.0, before?.let { (it.to - EDGE).toDouble() } ?: -1.0)
        val music = window
        if (music == null || (level == 0f && levelTo == 0f)) {
            out.fill(0f, 0, frames * 2)
            silent = true
            clock += frames
            return
        }
        silent = false
        val low = (music.from + EDGE).toDouble()
        val high = max(low, (music.to - EDGE).toDouble())
        for (i in 0 until frames) {
            if (late.isNotEmpty()) obey(clock + i, low, high)
            read(music, place, speed * step, open * level / 32768, out, i * 2)
            if (held || tail != 0) {
                cursor += (target - cursor).coerceIn(-pace, pace)
                if (tail < 0) tail++ else if (tail > 0) tail = if (cursor == target) 0 else tail - 1
                speed = follow * (cursor - place) / step
                if (abs(speed) < 1e-6 && cursor == target) speed = 0.0
            } else if (!thrown.isNaN()) {
                speed += (thrown - speed) * follow
                if (abs(thrown - speed) < 0.02) thrown = Double.NaN
            } else if (!free) {
                speed += (1 - speed) * (if (speed < CAUGHT_BACK || speed > CAUGHT_ON) coast else catch)
                if (speed < 0) speed = max(speed, (low - place) * follow / step)
                if (abs(1 - speed) < 0.0005) { speed = 1.0; free = true }
            }
            val stopping = abs(speed) < 0.02 || (if (speed < 0) place - low else high - place) <= abs(speed) * step / shutting
            open = (open + if (stopping) -shutting else shutting).coerceIn(0.0, 1.0)
            place = (place + speed * step).coerceIn(low, high)
            if (place >= leaving || (clock + i >= latest && leaving < Double.POSITIVE_INFINITY)) { levelTo = 0f; leaving = Double.POSITIVE_INFINITY }
            if (level != levelTo) level = if (level < levelTo) min(levelTo, level + levelStep) else max(levelTo, level - levelStep)
        }
        clock += frames
        position = place
        rate = speed
        steady = free
    }

    /** Between samples, with what would fold back taken out when it goes fast: as src/players/scratch-sample.js. */
    private fun read(music: PcmWindow, at: Double, stride: Double, gain: Double, out: FloatArray, o: Int) {
        if (gain == 0.0) { out[o] = 0f; out[o + 1] = 0f; return }
        val cut = 1 / max(1.0, abs(stride))
        val center = floor(at).toLong()
        var left = 0.0
        var right = 0.0
        var weights = 0.0
        for (frame in center - RADIUS + 1..center + RADIUS) {
            val far = at - frame
            val weight = sinc(far * cut) * sinc(far / RADIUS)
            left += weight * music.left(frame)
            right += weight * music.right(frame)
            weights += weight
        }
        out[o] = (left / weights * gain).toFloat()
        out[o + 1] = (right / weights * gain).toFloat()
    }

    companion object {
        // Those of src/dj-feel.js: a disc that was thrown slides over the platter first, and then is caught by it.
        private const val MOST = 8.0
        private const val COAST = 0.32
        /** Seconds the platter takes to bring it back, to a third of the way. */
        const val CATCH = 0.075
        private const val CAUGHT_BACK = -0.25
        private const val CAUGHT_ON = 1.6
        const val RADIUS = 12
        private const val FINE = 512
        const val EDGE = 1024L
        /** Frames of a block that is longer than the time between two moves of a hand. */
        private const val LONG = 512
        private val SINC = DoubleArray(RADIUS * FINE + 2) { i -> val x = PI * i / FINE; if (i == 0) 1.0 else sin(x) / x }
        /** Up to RADIUS each way, from a table. */
        fun sinc(x: Double): Double {
            val at = abs(x) * FINE
            val i = at.toInt()
            return SINC[i] + (SINC[i + 1] - SINC[i]) * (at - i)
        }
    }
}
