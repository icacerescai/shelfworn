package dev.shelfworn.android

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioTimestamp
import android.media.AudioTrack
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.Process
import android.util.Log
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Timeline
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.ForwardingAudioSink
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.Callable
import java.util.concurrent.Executors
import java.util.concurrent.Future
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.roundToLong

/**
 * The player only looks at its clock when it has something to do, up to a quarter of a second apart, and the place it says is
 * the one of the last time. This knows how long ago that was: the music went on meanwhile, unless its clock stands still.
 */
class Looked {
    private var time = C.TIME_UNSET
    private var at = 0L
    /** Paused, or on its way to another place: what it said before is of no use for what comes. */
    @Synchronized fun stopped() { time = C.TIME_UNSET; at = 0 }
    /** The player's clock said `time`, in microseconds, at this moment. Only once it moves is it known that it goes. */
    @Synchronized fun at(time: Long, nanos: Long) {
        if (this.time != C.TIME_UNSET && time > this.time) at = nanos else if (nanos - at > 50_000_000) at = 0
        this.time = time
    }
    /** Seconds since then. */
    @Synchronized fun since(nanos: Long) = if (at == 0L) 0.0 else ((nanos - at) / 1e9).coerceIn(0.0, 0.5)
}

/**
 * Listens to what the player sends to the phone's sound, only when it is told to: a piece of it after a seek, to know which
 * music it is, and which moment is being heard. The player is asked for one place, and may start at another nearby.
 * It can also shut the player's mouth, and open it at a moment of the music: a change of volume is heard sooner or later on each phone.
 * While it is shut it can make the player wait, or leave some of its music out, which nobody hears: Android counts what it is given, and
 * everybody else is told the place in the music.
 */
@OptIn(UnstableApi::class)
class PlayerEar(sink: AudioSink) : ForwardingAudioSink(sink) {
    /** From `time`, in microseconds of the player's own clock. */
    class Piece(val time: Double, val rate: Int, val mono: FloatArray)
    private val kept = FloatArray(SKIPPED + LENGTH)
    private var count = 0
    private var began = 0L
    private var seen = C.TIME_UNSET
    private var rate = 0
    private var channels = 0
    private var encoding = C.ENCODING_PCM_16BIT
    private var listening = false
    private var flushed = false
    private var heardTime = C.TIME_UNSET
    private var heardAt = 0L
    /** How old the place is that the player says. */
    val looked = Looked()
    /** From when on it is heard, in the player's own clock. */
    @Volatile private var opening = Double.NEGATIVE_INFINITY
    private var given = 0.0
    /** The sound the player is at, and what is given instead of it. */
    private var theirs: ByteBuffer? = null
    private var ours: ByteBuffer? = null
    /** Where that is made, each time the same: outside the reach of who tidies up the memory, a new one each time adds up. */
    private var spare = ByteBuffer.allocateDirect(0)
    /** Frames the player has still to wait, or to leave out if it is less than 0. */
    private var owed = 0
    private var moving = false
    /** By Android's count, when the buffer begins that it is given now. */
    private var sentAt = 0L
    /** Microseconds that Android's count is ahead of the music: from `turn` on, by that count, and what it was until then. */
    private var shift = 0.0
    private var was = 0.0
    private var turn = Double.NEGATIVE_INFINITY

    fun shut() { opening = Double.POSITIVE_INFINITY }
    @Synchronized fun open() { opening = Double.NEGATIVE_INFINITY; owed = 0; moving = false }
    /** Only while it is shut: later by these seconds, or sooner if they are less than 0. */
    @Synchronized fun wait(seconds: Double) { if (opening == Double.POSITIVE_INFINITY) { owed = (seconds.coerceIn(-2.0, 2.0) * rate).roundToInt(); moving = owed != 0; was = shift } }
    /** What it was told to wait is behind it. */
    @Synchronized fun waited() = !moving
    private fun stay() { theirs = null; ours = null; given = 0.0; owed = 0; moving = false; shift = 0.0; was = 0.0; turn = Double.NEGATIVE_INFINITY }
    /** Opens it as soon as nothing that was given already is in the way, but not before `least`. Says when that is. */
    @Synchronized fun openAfter(least: Double) = max(least, given + 40_000).also { opening = it; owed = 0; moving = false }

    /** From the next seek on. */
    @Synchronized fun listen() { listening = true; flushed = false; count = 0; seen = C.TIME_UNSET; heardTime = C.TIME_UNSET }
    @Synchronized fun stop() { listening = false }
    @Synchronized fun piece(): Piece? = if (listening && count == kept.size) Piece(began + SKIPPED * 1e6 / rate, rate, kept.copyOfRange(SKIPPED, count)) else null
    /** What was heard at this moment, in microseconds of the player's own clock. */
    @Synchronized fun heard(nanos: Long): Double? = if (heardTime == C.TIME_UNSET) null else heardTime + (nanos - heardAt) / 1000.0

    override fun configure(audioSinkConfig: AudioSink.AudioSinkConfig) {
        super.configure(audioSinkConfig)
        val format = audioSinkConfig.format
        synchronized(this) { rate = format.sampleRate; channels = format.channelCount; encoding = format.pcmEncoding; count = 0 }
    }
    override fun play() { looked.stopped(); super.play() }
    override fun pause() { super.pause(); looked.stopped() }
    override fun flush() {
        super.flush()
        looked.stopped()
        synchronized(this) { stay(); if (listening) { flushed = true; count = 0; seen = C.TIME_UNSET; heardTime = C.TIME_UNSET } }
    }
    override fun handleBuffer(buffer: ByteBuffer, presentationTimeUs: Long, encodedAccessUnitCount: Int): Boolean {
        // The same one comes again until all of it was taken.
        val sent = synchronized(this) {
            if (listening && flushed && count < kept.size && presentationTimeUs != seen) { seen = presentationTimeUs; keep(buffer.duplicate().order(ByteOrder.nativeOrder()), presentationTimeUs) }
            if (theirs !== buffer) { theirs = buffer; sentAt = presentationTimeUs + shift.roundToLong(); ours = moved(buffer, presentationTimeUs) ?: heardOf(buffer, presentationTimeUs) }
            ours!!
        }
        val done = !sent.hasRemaining() || super.handleBuffer(sent, sentAt, encodedAccessUnitCount)
        // With silence before it there may be more to come than it had.
        if (sent !== buffer) buffer.position(max(buffer.position(), buffer.limit() - sent.remaining()))
        if (done) synchronized(this) { theirs = null; ours = null }
        return done
    }
    override fun reset() { super.reset(); looked.stopped(); synchronized(this) { stay() } }
    /** As long as it is by now, or null when there is nothing to wait. It is shut, so all of it is silence. */
    private fun moved(buffer: ByteBuffer, time: Long): ByteBuffer? {
        val size = bytes() * channels
        if (owed == 0 || size == 0 || rate == 0) return null
        val frames = buffer.remaining() / size
        val by = max(owed, -frames)
        owed -= by
        shift += by * 1e6 / rate
        turn = sentAt + max(0, by) * 1e6 / rate
        given = time + frames * 1e6 / rate
        val none = if (encoding == C.ENCODING_PCM_8BIT) 128.toByte() else 0.toByte()
        return copy((frames + by) * size).also { for (i in 0 until it.limit()) it.put(i, none) }
    }
    private fun copy(size: Int): ByteBuffer {
        if (spare.capacity() < size) spare = ByteBuffer.allocateDirect(size).order(ByteOrder.nativeOrder())
        spare.clear().limit(size)
        return spare
    }
    /** The place in the music, when Android's count is this. */
    private fun music(count: Long) = (if (count >= turn) count - shift else min(count - was, turn - shift)).roundToLong()
    /** What is to be heard of it: itself, or a copy with silence until its moment. */
    private fun heardOf(buffer: ByteBuffer, time: Long): ByteBuffer {
        val bytes = bytes()
        val size = bytes * channels
        if (size == 0 || rate == 0) return buffer
        val frames = buffer.remaining() / size
        val step = 1e6 / rate
        given = time + frames * step
        val from = opening
        if (time >= from + Deck.MIX * 1e6) return buffer
        val copy = copy(buffer.remaining())
        val silent = ((from - time) / step).coerceIn(0.0, frames.toDouble()).toInt()
        val source = buffer.duplicate().order(ByteOrder.nativeOrder())
        val none = if (encoding == C.ENCODING_PCM_8BIT) 128.toByte() else 0.toByte()
        for (i in 0 until silent * size) copy.put(i, none)
        for (i in silent until frames) {
            val gain = ((time + i * step - from) / (Deck.MIX * 1e6)).coerceIn(0.0, 1.0)
            for (c in 0 until channels) {
                val at = i * size + c * bytes
                val was = source.position() + at
                when (encoding) {
                    C.ENCODING_PCM_8BIT -> copy.put(at, (((source.get(was).toInt() and 0xff) - 128) * gain + 128).toInt().toByte())
                    C.ENCODING_PCM_16BIT -> copy.putShort(at, (source.getShort(was) * gain).toInt().toShort())
                    C.ENCODING_PCM_FLOAT -> copy.putFloat(at, (source.getFloat(was) * gain).toFloat())
                    C.ENCODING_PCM_32BIT -> copy.putInt(at, (source.getInt(was) * gain).toInt())
                    else -> {
                        val x = (three(source, was) * gain).toInt()
                        copy.put(at, x.toByte()); copy.put(at + 1, (x shr 8).toByte()); copy.put(at + 2, (x shr 16).toByte())
                    }
                }
            }
        }
        return copy
    }
    override fun getCurrentPositionUs(sourceEnded: Boolean): Long {
        val count = super.getCurrentPositionUs(sourceEnded)
        if (count == AudioSink.CURRENT_POSITION_NOT_SET) return count
        val time = synchronized(this) { if (owed == 0 && count >= turn) moving = false; music(count) }
        looked.at(time, System.nanoTime())
        synchronized(this) { if (listening && flushed) { heardTime = time; heardAt = System.nanoTime() } }
        return time
    }
    /** How many a sample takes, or 0 when it is not one of those a song may come in. */
    private fun bytes() = when (encoding) { C.ENCODING_PCM_8BIT -> 1; C.ENCODING_PCM_16BIT -> 2; C.ENCODING_PCM_24BIT -> 3; C.ENCODING_PCM_32BIT, C.ENCODING_PCM_FLOAT -> 4; else -> 0 }
    private fun three(from: ByteBuffer, at: Int) = (from.get(at).toInt() and 0xff) or ((from.get(at + 1).toInt() and 0xff) shl 8) or (from.get(at + 2).toInt() shl 16)
    private fun sample(from: ByteBuffer, at: Int): Float = when (encoding) {
        C.ENCODING_PCM_8BIT -> ((from.get(at).toInt() and 0xff) - 128) / 128f
        C.ENCODING_PCM_16BIT -> from.getShort(at) / 32768f
        C.ENCODING_PCM_24BIT -> three(from, at) / 8388608f
        C.ENCODING_PCM_32BIT -> from.getInt(at) / 2147483648f
        else -> from.getFloat(at)
    }
    private fun keep(buffer: ByteBuffer, time: Long) {
        val bytes = bytes()
        if (bytes == 0 || channels < 1) return
        if (count == 0) began = time
        val sides = min(2, channels)
        var at = buffer.position()
        while (count < kept.size && at + bytes * channels <= buffer.limit()) {
            var sum = 0f
            for (c in 0 until sides) sum += sample(buffer, at + c * bytes)
            kept[count++] = sum / sides
            at += bytes * channels
        }
    }
    private companion object {
        /** A decoder that starts in the middle takes a moment to be right. */
        const val SKIPPED = 6144
        const val LENGTH = 4096
    }
}

/** The renderers of the player, with an ear at their end. */
@OptIn(UnstableApi::class)
class HeardRenderers(context: Context) : DefaultRenderersFactory(context) {
    lateinit var ear: PlayerEar private set
    override fun buildAudioSink(context: Context, enableFloatOutput: Boolean, enableAudioOutputPlaybackParams: Boolean): AudioSink =
        PlayerEar(super.buildAudioSink(context, enableFloatOutput, enableAudioOutputPlaybackParams)!!).also { ear = it }
}

/** The disc's own way out to the phone's sound, with as little waiting in it as Android allows. */
class DeckOutput(context: Context) : Thread("disc") {
    private val audio = context.getSystemService(AudioManager::class.java)
    val rate = audio.getProperty(AudioManager.PROPERTY_OUTPUT_SAMPLE_RATE)?.toIntOrNull() ?: 48000
    val burst = (audio.getProperty(AudioManager.PROPERTY_OUTPUT_FRAMES_PER_BUFFER)?.toIntOrNull() ?: 256).coerceIn(48, 2048)
    val voice = Voice(rate)
    @Volatile private var over = false
    @Volatile var failed = false; private set
    private val written = Written(rate)
    /** For whoever measures it. */
    @Volatile var about = ""; private set
    @Volatile var underruns = 0; private set

    fun close() { over = true }

    fun delay(nanos: Long) = written.delay(nanos)
    fun heardAt(frame: Long) = written.heardAt(frame)
    fun frames() = written.frames()
    fun heard(nanos: Long, since: Long) = written.heard(nanos, since)

    private fun open(): AudioTrack {
        val format = AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_FLOAT).setSampleRate(rate).setChannelMask(AudioFormat.CHANNEL_OUT_STEREO).build()
        val least = AudioTrack.getMinBufferSize(rate, AudioFormat.CHANNEL_OUT_STEREO, AudioFormat.ENCODING_PCM_FLOAT)
        val track = AudioTrack.Builder().setAudioFormat(format).setTransferMode(AudioTrack.MODE_STREAM)
            .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
            .setPerformanceMode(AudioTrack.PERFORMANCE_MODE_LOW_LATENCY).setBufferSizeInBytes(max(least, burst * 4 * 8)).build()
        track.setBufferSizeInFrames(burst * 2)
        return track
    }

    override fun run() {
        Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_AUDIO)
        var track: AudioTrack? = null
        try {
            val block = FloatArray(burst * 2)
            val stamp = AudioTimestamp()
            while (!over) {
                // Another way out, such as a headset that was just joined, may need a new one.
                val out = open()
                track = out
                out.play()
                written.opened()
                var blocks = 0L
                var late = 0
                written.buffered = out.bufferSizeInFrames
                about = "$rate Hz, bursts of $burst, buffer of ${written.buffered} of ${out.bufferCapacityInFrames}, ${if (out.performanceMode == AudioTrack.PERFORMANCE_MODE_LOW_LATENCY) "low latency" else "normal"}"
                while (!over) {
                    voice.render(block, burst)
                    written.wrote(burst, if (voice.silent) Double.NaN else voice.position, voice.rate)
                    blocks++
                    var done = 0
                    while (done < block.size) { val n = out.write(block, done, block.size - done, AudioTrack.WRITE_BLOCKING); if (n <= 0) break; done += n }
                    if (done < block.size) break
                    if (blocks < 40 || blocks % 16 == 0L) {
                        if (out.getTimestamp(stamp) && stamp.framePosition > 0) written.stamped(stamp.framePosition, stamp.nanoTime)
                        val count = out.underrunCount
                        if (count > late) { late = count; underruns++; written.buffered = out.setBufferSizeInFrames(min(out.bufferSizeInFrames + burst, burst * 8)) }
                    }
                }
                out.pause(); out.flush(); out.release()
                track = null
                if (!over) sleep(20)
            }
        } catch (_: Exception) { failed = true; try { track?.release() } catch (_: Exception) { } }
    }
}

/**
 * The disc under a hand. The player goes on in silence meanwhile, so that everything that ends the music (a call, another
 * app, a headset that is pulled out) goes on being its business; when the hand lets go the disc speeds up again, the player is
 * brought to where the disc is, and takes over when both sound the same at the same moment. All of it on the main thread.
 */
@OptIn(UnstableApi::class)
class Deck(private val context: Context, private val player: ExoPlayer, private val ear: PlayerEar) {
    enum class State { OFF, WARM, WAITING, HELD, LOOSE, SEEKING, MEETING, MIXING }
    /** `song`: its id; `at` in seconds of it, as it is heard; `tape` goes on from song to song, from anywhere; `rate` in music per second, signed. */
    class Report(val song: String, val at: Double, val tape: Double, val rate: Double, val held: Boolean, val on: Boolean)
    var listener: ((Report) -> Unit)? = null
    var state = State.OFF; private set
    /** Whether the disc makes the sound, and not the player. */
    val sounds get() = state >= State.HELD
    var output: DeckOutput? = null; private set

    private val main = Handler(Looper.getMainLooper())
    private var reader: AlbumReader? = null
    private var wanted = false
    private var awake = true
    private var mine = false
    private var since = 0L
    private var brought = 0L
    /** Since when it has been measured that the player is where the disc is, or 0. */
    private var together = 0L
    private var late = 0.0
    /** From this one on, what the output writes is this time's. */
    private var opened = 0L
    private var last = Written.Place(0.0, 1.0)
    private val gaps = ArrayList<Double>()
    /** A moment of the player's clock, and the frame it is in the window. */
    @Volatile private var likeness = 0.0
    private var match: Pair<Double, Double>? = null
    /** Looking for it takes a moment, which the hand is not to notice. */
    private val search = Executors.newSingleThreadExecutor()
    private var searching: Future<Pair<Double, Double>>? = null
    private val ticking = Runnable { tick() }

    init {
        player.addListener(object : Player.Listener {
            override fun onPlaybackSuppressionReasonChanged(reason: Int) { if (reason != Player.PLAYBACK_SUPPRESSION_REASON_NONE) end(true) }
            override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) { if (!playWhenReady) end(true) else look() }
            override fun onIsPlayingChanged(isPlaying: Boolean) { if (isPlaying) look() }
            override fun onPositionDiscontinuity(old: Player.PositionInfo, new: Player.PositionInfo, reason: Int) { if (!mine && reason == Player.DISCONTINUITY_REASON_SEEK) end(false) }
            override fun onMediaItemTransition(item: MediaItem?, reason: Int) {
                // Going from song to song is what the disc does too: only another place that was asked for takes it from the hand,
                // also when it is in the same disc. A new cover for the same songs is no transition.
                if (!mine && (reason == Player.MEDIA_ITEM_TRANSITION_REASON_SEEK || reason == Player.MEDIA_ITEM_TRANSITION_REASON_PLAYLIST_CHANGED)) end(false)
                settle()
                look()
            }
            override fun onPlayerError(error: PlaybackException) { end(false) }
            override fun onTimelineChanged(timeline: Timeline, reason: Int) {
                // Another line around the same song: what was read is found by its place in the old one.
                if (reader != null && reader!!.songs != songs()) { end(false); shut(); look() }
            }
            override fun onPlaybackStateChanged(now: Int) { if (now == Player.STATE_ENDED || now == Player.STATE_IDLE) end(false) }
        })
    }

    /** The disc can be reached: with the music around it at hand and a way out open, a grab is heard at once. */
    fun ready(on: Boolean) { wanted = on; look() }
    /** Nobody looks: the screen is off, or another app is in front. */
    fun away(gone: Boolean) { awake = !gone; if (gone) release(true); look() }

    fun grab(): Boolean {
        if (state == State.HELD || state == State.WAITING) return true
        if (sounds) {
            if (state == State.MIXING) output!!.voice.fade(1f, 0.003)
            player.volume = 0f
            output!!.voice.grab()
            ear.stop()
            ear.open()
            become(State.HELD)
            return true
        }
        if (!player.isPlaying || !open()) return false
        become(State.WAITING)
        return true
    }
    fun turn(by: Double, at: Double) { if (state == State.HELD) output!!.voice.turn(by, at) }
    /** `still`: the hand did not throw it, it was taken away. `rate`: how fast it threw it, if that is known. */
    fun release(still: Boolean = false, rate: Double = Double.NaN) {
        if (state == State.WAITING) { become(State.WARM); report(true); look() }
        if (state != State.HELD) return
        output!!.voice.release(still, rate)
        become(State.LOOSE)
    }
    /** Lets go of the songs' files too, which a pause keeps open. */
    fun drop() { end(false); shut() }
    fun close() { end(false); wanted = false; shut(); search.shutdownNow(); main.removeCallbacksAndMessages(null) }

    /** What is heard now, while the disc sounds: which song of the disc, and how many seconds of it. */
    fun at(): AlbumReader.Place? = if (!sounds) null else reader?.place(place().frame)
    /** Seconds of its song the player is at now. */
    private fun seconds(): Double {
        // In this order: looked at in between, it is a moment behind, and never ahead of what was heard.
        val said = player.currentPosition / 1000.0
        return if (player.isPlaying) goneOn(said, ear.looked.since(System.nanoTime()), player.playbackParameters.speed, player.duration / 1000.0) else said
    }
    /** Where the player is on the tape, if that is at hand. */
    private fun there(): Double? = reader?.frame(player.currentMediaItemIndex, seconds())
    private fun songs() = (0 until player.mediaItemCount).mapNotNull { i ->
        val item = player.getMediaItemAt(i)
        val clip = item.clippingConfiguration
        item.localConfiguration?.let { Song(it.uri.toString(), clip.startPositionMs / 1000.0, clip.endPositionMs.takeIf { end -> end != C.TIME_END_OF_SOURCE }?.let { end -> end / 1000.0 }, levelOf(item)) }
    }
    private fun levelOf(item: MediaItem?) = if (evenVolume) item?.mediaMetadata?.extras?.getDouble("level", 1.0)?.toFloat() ?: 1f else 1f
    /** The player at the level of its song, unless the hand has it silent. */
    private fun settle() { if (state != State.HELD && state != State.LOOSE) player.volume = levelOf(player.currentMediaItem) }
    /** The person chose otherwise: what was read for the disc was made the other way. */
    fun evened() {
        if (reader != null && reader!!.songs != songs()) { end(false); shut() }
        settle()
        look()
    }
    private fun place(): Written.Place { output!!.heard(System.nanoTime(), opened)?.let { last = it }; return last }

    private fun playing() = player.playWhenReady && player.playbackSuppressionReason == Player.PLAYBACK_SUPPRESSION_REASON_NONE && player.playbackState in listOf(Player.STATE_READY, Player.STATE_BUFFERING)
    private fun look() {
        if (sounds || state == State.WAITING) return
        if (wanted && awake && playing() && open()) { if (state == State.OFF) become(State.WARM) }
        else {
            if (state != State.OFF) become(State.OFF)
            // While the case is open what was read stays, and only the way out is shut: after a pause it goes on both ways from there.
            main.postDelayed({ if (state == State.OFF) { if (wanted && awake) quiet() else shut() } }, 150)
        }
    }
    private fun open(): Boolean {
        val all = songs()
        if (all.isEmpty() || all.size != player.mediaItemCount) return false
        if (reader == null || reader!!.failed || reader!!.songs != all) {
            reader?.close()
            reader = AlbumReader(all, player.currentMediaItemIndex, player.currentPosition / 1000.0) { song, rate -> Decoder(context, Uri.parse(song.uri), rate) }.apply { start() }
        }
        if (output == null || output!!.failed) output = DeckOutput(context).apply { start() }
        return true
    }
    private fun quiet() { output?.close(); output = null; ear.stop() }
    private fun shut() { quiet(); reader?.close(); reader = null }
    private fun become(now: State) {
        state = now
        since = System.nanoTime()
        main.removeCallbacks(ticking)
        if (now != State.OFF) main.post(ticking)
    }
    /** The hand is no longer there, whatever it was doing. `back`: the player stays where the disc was. */
    private fun end(back: Boolean) {
        if (!sounds && state != State.WAITING) return look()
        val at = at()
        // The player was silent by itself, and what it has ready is silence.
        val shut = state >= State.SEEKING
        output?.voice?.fade(0f, 0.012)
        ear.stop()
        ear.open()
        become(State.WARM)
        player.volume = levelOf(player.currentMediaItem)
        if (at != null) {
            if (back) bring(at)
            else if (shut && player.playbackState in listOf(Player.STATE_READY, Player.STATE_BUFFERING)) bring(AlbumReader.Place(player.currentMediaItemIndex, player.currentPosition / 1000.0))
        }
        report(true)
        look()
    }
    private fun bring(to: AlbumReader.Place) {
        mine = true
        player.seekTo(to.index, (to.seconds * 1000).roundToLong().coerceAtLeast(0))
        mine = false
        brought = System.nanoTime()
    }
    private fun report(last: Boolean = false) {
        val at = at() ?: AlbumReader.Place(player.currentMediaItemIndex, seconds())
        if (at.index >= player.mediaItemCount) return
        listener?.invoke(Report(player.getMediaItemAt(at.index).mediaId, at.seconds, if (sounds) place().frame / reader!!.window!!.rate else Double.NaN, if (sounds) place().rate else 1.0, state == State.HELD || state == State.WAITING, !last))
    }

    private fun tick() {
        val now = System.nanoTime()
        val waited = (now - since) / 1e9
        val out = output ?: return
        val music = reader?.window
        if (sounds) reader!!.follow(place().frame.toLong()) else reader?.follow(player.currentMediaItemIndex, player.currentPosition / 1000.0)
        if (out.failed || (sounds && reader!!.failed)) return end(playing())
        when (state) {
            State.OFF -> return
            State.WARM -> if (reader?.failed == true) return
            State.WAITING -> takeOver(waited)
            State.HELD -> hold(now)
            State.LOOSE -> { hold(now); if (ending(music!!)) hurry() else if (waited > 0.05 && out.voice.steady) seek() }
            State.SEEKING -> {
                val gap = gap(waited)
                if (waited > 2.5 || ending(music!!)) hurry()
                else if (gap != null) {
                    // It does not take the same each time. The player makes up for what is left, in silence: the disc is heard, and goes on at its speed.
                    meet(gap)
                    become(State.MEETING)
                }
            }
            State.MEETING -> if (ending(music!!) || waited > 40) mix() else if (ear.waited()) {
                // For its first seconds Android's clock slides to where it should be, and what was measured with it changes.
                val gap = gap(waited)
                if (gap != null) { if (abs(gap) > 0.002) meet(gap) else if (together == 0L) together = now else if (now - together > SURE) mix() }
            }
            State.MIXING -> {
                if (waited > late + MIX + 0.05) { ear.open(); become(State.WARM); report(true); return look() }
            }
        }
        if (state >= State.WAITING) report()
        main.removeCallbacks(ticking)
        main.postDelayed(ticking, when (state) { State.WARM -> 100L; State.HELD, State.LOOSE -> 16L; State.WAITING -> 4L; else -> 20L })
    }

    private fun takeOver(waited: Double) {
        val out = output!!
        val music = reader!!.window
        val at = there()
        if (reader!!.failed || waited > 3) { become(State.WARM); report(true); return look() }
        if (music == null || at == null || out.frames() == 0L || !reader!!.ready(at.toLong())) return
        // It stops where it was heard: the player goes quiet, and the disc is still until it is turned.
        last = Written.Place(at, 0.0)
        opened = out.frames() + 2 * out.burst
        out.voice.start(music, last.frame)
        player.volume = 0f
        become(State.HELD)
    }
    /** The player goes on in silence: it is to be in the song the disc is in, which is the one Android names, and not to reach its end meanwhile. */
    private fun hold(now: Long) {
        val at = at() ?: return
        if (at.index != player.currentMediaItemIndex) { if (now - brought > 300_000_000) bring(at) }
        else if (player.duration > 0 && player.duration - player.currentPosition < 3000 && now - brought > 1_000_000_000) bring(AlbumReader.Place(at.index, min(at.seconds, max(0.0, player.duration / 1000.0 - 10))))
    }
    private fun ending(music: PcmWindow) = reader!!.left(place().frame.toLong()) < 1.2 * music.rate
    /** There is no time to do it well: the song is about to end. */
    private fun hurry() {
        val at = at()!!
        output!!.voice.fade(0f, 0.06)
        ear.open()
        bring(AlbumReader.Place(at.index, at.seconds + 0.05))
        ear.stop()
        become(State.WARM)
        player.volume = levelOf(player.currentMediaItem)
        report(true)
        look()
    }
    private fun meet(gap: Double) { ear.wait(gap); gaps.clear(); together = 0 }
    private fun seek() {
        gaps.clear()
        match = null
        searching = null
        // It is silent by itself from here on, until its moment comes; its volume is only changed once it is on its way.
        ear.shut()
        ear.listen()
        bring(reader!!.place(place().frame + LEAD * reader!!.window!!.rate)!!)
        player.volume = levelOf(player.currentMediaItem)
        become(State.SEEKING)
    }
    /** One gives way to the other at a moment of the music that neither has got to yet, however long each takes to be heard. */
    private fun mix() {
        val now = System.nanoTime()
        val heard = ear.heard(now)
        val (time, frame) = match ?: return hurry()
        if (heard == null) return hurry()
        val rate = reader!!.window!!.rate
        val moment = ear.openAfter(time + (output!!.voice.position + 0.06 * rate - frame) / rate * 1e6)
        late = (moment - heard) / 1e6
        output!!.voice.leave(frame + (moment - time) / 1e6 * rate, MIX, late + 0.05)
        ear.stop()
        become(State.MIXING)
    }

    /** Seconds the player is ahead of the disc, as they are heard. Not known until it was looked at for a while. */
    private fun gap(waited: Double): Double? {
        val music = reader!!.window!!
        // At first Android does not know well what is being heard.
        if (state == State.SEEKING && (waited < 0.3 || !player.isPlaying)) return null
        val now = System.nanoTime()
        val heard = ear.heard(now) ?: return null
        if (match == null) {
            val under = searching
            if (under == null) {
                val piece = ear.piece() ?: return null
                // The player's clock starts anywhere: what it says it plays is near enough to look around it.
                val near = (there() ?: return null) - (heard - piece.time) / 1e6 * music.rate
                val doubt = 0.5 + 2 * reader!!.doubt(player.currentMediaItemIndex)
                searching = search.submit(Callable { piece.time to find(piece, music, near, doubt) })
                return null
            }
            if (!under.isDone) return null
            match = under.get()
        }
        val (time, frame) = match!!
        gaps.add((frame - place().frame) / music.rate + (heard - time) / 1e6)
        if (gaps.size < 6) return null
        val middle = gaps.sorted().let { (it[2] + it[3]) / 2 }
        gaps.clear()
        if (BuildConfig.DEBUG) Log.d("Disc", "the player is ${"%.1f".format(middle * 1000)} ms ahead, found with ${"%.3f".format(likeness)}")
        return middle
    }
    /** The frame of the tape the piece begins at. */
    private fun find(piece: PlayerEar.Piece, music: PcmWindow, near: Double, doubt: Double): Double {
        val mono = if (piece.rate == music.rate) piece.mono else {
            val both = ShortArray(piece.mono.size * 2) { (piece.mono[it / 2] * 32767).toInt().coerceIn(-32768, 32767).toShort() }
            Resampler(piece.rate, music.rate, 0).give(both, piece.mono.size).let { all -> FloatArray(all.size / 2) { all[it * 2] / 32768f } }
        }
        val from = max(music.from, (near - doubt * music.rate).toLong())
        val to = min(music.to, (near + doubt * music.rate).toLong() + mono.size)
        val found = if (to - from <= mono.size) null else Alignment.find(mono, music.mono(from, (to - from).toInt()))
        likeness = found?.likeness ?: 0.0
        return if (found != null && found.likeness > 0.8) from + found.at.toDouble() else near
    }
    companion object {
        /**
         * Seconds one takes to give way to the other. Android does not count what its change of sample rate takes, so they may be
         * up to a millisecond apart, and while both sound they take away from each other: no longer than it has to be.
         */
        const val MIX = 0.006
        /** Seconds the player takes, more or less, from being told to go somewhere to being heard there. */
        private const val LEAD = 0.15
        /** Nanoseconds the player has to stay where the disc is. */
        private const val SURE = 400_000_000L
        /** Where a song is that was at `said` some seconds ago: no further than its end. Less than 0 is an end that is not known. */
        fun goneOn(said: Double, since: Double, speed: Float, end: Double): Double {
            val now = said + since * speed
            return if (end > 0 && now > end) max(said, end) else now
        }
    }
}
