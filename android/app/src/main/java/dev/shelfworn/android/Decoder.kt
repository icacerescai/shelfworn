package dev.shelfworn.android

import android.content.Context
import android.media.AudioFormat
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.net.Uri
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.DataReader
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.MediaFormatUtil
import androidx.media3.common.util.ParsableByteArray
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.extractor.DefaultExtractorInput
import androidx.media3.extractor.DefaultExtractorsFactory
import androidx.media3.extractor.DiscardingTrackOutput
import androidx.media3.extractor.Extractor
import androidx.media3.extractor.ExtractorInput
import androidx.media3.extractor.ExtractorOutput
import androidx.media3.extractor.PositionHolder
import androidx.media3.extractor.SeekMap
import androidx.media3.extractor.TrackOutput
import java.io.Closeable
import java.io.EOFException
import java.io.FileNotFoundException
import java.io.IOException
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToLong

/** A song of the disc that plays: a file, or a part of one, from one second to another; `level`: how loud it is made, up to 1. */
data class Song(val uri: String, val first: Double = 0.0, val last: Double? = null, val level: Float = 1f)

/** Where [AlbumReader] gets the sound of a file, from wherever it asks, in 16-bit stereo. */
interface Source : Closeable {
    /** Frames each second of what it gives, once something was read. */
    val rate: Int
    /** Where a place in the file is only a guess, by how many seconds it may be off. */
    val doubt: Double
    /** Seconds the file says it lasts, or 0. */
    val seconds: Double
    val pcm: ShortArray
    /** The first frame of `pcm`, counted from the start of the file. */
    val at: Long
    /** The one that comes next. */
    val next: Long
    fun seek(frame: Long)
    /** How many frames there are now in `pcm`; -1 at the end of the file. */
    fun read(): Int
}

/** What a source gives, made quieter. */
internal class Quieter(private val under: Source, private val level: Float) : Source by under {
    override var pcm = ShortArray(0); private set
    override fun read(): Int {
        val frames = under.read()
        if (frames > 0) pcm = ShortArray(frames * 2) { (under.pcm[it] * level).toInt().toShort() }
        return frames
    }
}

/** What a file has inside, before it is decoded. */
private interface Packets : Closeable {
    class Packet(val time: Long, val data: ByteArray)
    fun next(): Packet?
    /** In microseconds, as everything here. */
    fun seek(time: Long)
}
/** As Android itself takes it out. */
private class AndroidPackets(context: Context, uri: Uri) : Packets {
    private val extractor = MediaExtractor()
    val format: MediaFormat
    /** More than any block of the sound that is read this way has. */
    private val room = ByteBuffer.allocate(1 shl 18)
    init {
        try {
            (context.contentResolver.openAssetFileDescriptor(uri, "r") ?: throw FileNotFoundException()).use(extractor::setDataSource)
            val track = (0 until extractor.trackCount).firstOrNull { extractor.getTrackFormat(it).getString(MediaFormat.KEY_MIME)?.startsWith("audio/") == true } ?: throw IOException("no sound in it")
            extractor.selectTrack(track)
            format = extractor.getTrackFormat(track)
        } catch (e: Exception) { extractor.release(); throw e }
    }
    override fun next(): Packets.Packet? {
        room.clear()
        val n = extractor.readSampleData(room, 0)
        if (n < 0) return null
        return Packets.Packet(extractor.sampleTime, room.array().copyOf(n)).also { extractor.advance() }
    }
    override fun seek(time: Long) = extractor.seekTo(time, MediaExtractor.SEEK_TO_PREVIOUS_SYNC)
    override fun close() = extractor.release()
}
/** As the player takes it out: the places are the player's, and so is what an encoder says it added. */
@OptIn(UnstableApi::class)
private class PlayersPackets(context: Context, private val uri: Uri) : Packets, ExtractorOutput, TrackOutput {
    private val source = DefaultDataSource(context, false)
    private val extractor: Extractor
    private lateinit var input: ExtractorInput
    private val ready = ArrayDeque<Packets.Packet>()
    private val place = PositionHolder()
    private var mine = -1
    private var tracks = false
    private var map: SeekMap? = null
    private var sound: Format? = null
    private var bytes = ByteArray(1 shl 16)
    private var count = 0
    private var ended = false
    val format: Format
    val seconds get() = map!!.durationUs.let { if (it == C.TIME_UNSET) 0.0 else it / 1e6 }

    init {
        try {
            open(0)
            extractor = DefaultExtractorsFactory().createExtractors(uri, emptyMap()).firstOrNull {
                try { it.sniff(input) } catch (_: EOFException) { false } finally { input.resetPeekPosition() }
            } ?: throw IOException("no sound in it")
            extractor.init(this)
            while (sound == null || map == null || !tracks) if (!step()) break
            format = sound ?: throw IOException("no sound in it")
            if (map == null) throw IOException("no sound in it")
        } catch (e: Exception) { source.close(); throw e }
    }
    private fun open(position: Long) {
        source.close()
        val length = source.open(DataSpec(uri, position, C.LENGTH_UNSET.toLong()))
        input = DefaultExtractorInput(source, position, if (length == C.LENGTH_UNSET.toLong()) length else position + length)
    }
    private fun step(): Boolean = when (extractor.read(input, place)) {
        Extractor.RESULT_END_OF_INPUT -> { ended = true; false }
        Extractor.RESULT_SEEK -> { open(place.position); true }
        else -> true
    }
    override fun next(): Packets.Packet? {
        // The last one may come with the news that there are no more, and past that an extractor is not to be asked again: that of FLAC fails.
        while (ready.isEmpty()) if (ended || (!step() && ready.isEmpty())) return null
        return ready.removeFirst()
    }
    override fun seek(time: Long) {
        val to = map!!.getSeekPoints(time).first
        extractor.seek(to.position, to.timeUs)
        ready.clear()
        count = 0
        ended = false
        open(to.position)
    }
    override fun close() { extractor.release(); source.close() }

    override fun track(id: Int, type: Int): TrackOutput {
        if (type == C.TRACK_TYPE_AUDIO && mine < 0) mine = id
        return if (id == mine) this else DiscardingTrackOutput()
    }
    override fun endTracks() { tracks = true }
    override fun seekMap(seekMap: SeekMap) { map = seekMap }
    override fun format(format: Format) { sound = format }
    private fun room(more: Int) { val size = packetRoom(count, more, bytes.size); if (size > bytes.size) bytes = bytes.copyOf(size) }
    override fun sampleData(input: DataReader, length: Int, allowEndOfInput: Boolean, sampleDataPart: Int): Int {
        room(length)
        val n = input.read(bytes, count, length)
        if (n == C.RESULT_END_OF_INPUT) { if (allowEndOfInput) return n else throw EOFException() }
        count += n
        return n
    }
    override fun sampleData(data: ParsableByteArray, length: Int, sampleDataPart: Int) { room(length); data.readBytes(bytes, count, length); count += length }
    override fun sampleMetadata(timeUs: Long, flags: Int, size: Int, offset: Int, cryptoData: TrackOutput.CryptoData?) {
        if (offset < 0 || size < 0 || offset > count || size > count - offset) throw IOException("invalid packet")
        val end = count - offset
        ready.addLast(Packets.Packet(timeUs, bytes.copyOfRange(end - size, end)))
        System.arraycopy(bytes, end, bytes, 0, offset)
        count = offset
    }
}

// A FLAC frame can hold 65,535 samples in each of eight 32-bit channels (under 2 MiB).
// Keep much more room for other containers, without letting a broken packet fill the heap.
internal fun packetRoom(count: Int, more: Int, size: Int): Int {
    val most = 32 * 1024 * 1024
    if (count < 0 || more < 0 || count.toLong() + more > most) throw IOException("packet too large")
    val needed = count + more
    return if (needed <= size) size else minOf(most.toLong(), needed.toLong() * 2).toInt()
}

/** A file, decoded by Android. `want`: how many frames each second it has to give, if not its own. */
@OptIn(UnstableApi::class)
class Decoder(context: Context, uri: Uri, private val want: Int?) : Source {
    private val packets: Packets
    /** None for a file that has its sound as it is. */
    private val codec: MediaCodec?
    private val how: MediaFormat
    private val info = MediaCodec.BufferInfo()
    private var channels: Int
    private var encoding: Int
    private var used = false
    private var fed = false
    private var over = false
    private var sought = true
    /** The next frames have the number their file gives them, and those after it follow. */
    private var lost = true
    private var own: Int
    override val rate get() = want ?: own
    override val doubt: Double
    override val seconds: Double
    override var pcm = ShortArray(0); private set
    override var at = 0L; private set
    override var next = 0L; private set
    /** What the encoder put before the music and after it, which nobody is to hear: songs that follow one another would have a hole between them. */
    private val before: Int
    private val after: Int
    /** An Opus file counts from before its music, and its decoder takes that off only when it is new. */
    private val early: Int
    private var skew = 0
    /** Where the music ends, whatever the last block has. */
    private val stop: Long
    private var raw = ShortArray(0)
    private var kept = ShortArray(0)
    private var count = 0L
    private var other: Resampler? = null

    init {
        val theirs = PlayersPackets(context, uri)
        var taken: Packets = theirs
        try {
            val format = theirs.format
            val mime = format.sampleMimeType!!
            seconds = theirs.seconds
            // The table of an mp3 has a hundred places, each to one part in 256 of the file.
            doubt = if (mime == MimeTypes.AUDIO_MPEG) min(3.0, 0.3 + seconds / 256) else 0.08
            own = format.sampleRate
            channels = format.channelCount
            if (own <= 0 || channels <= 0) throw IOException("invalid sound format")
            encoding = if (format.pcmEncoding == Format.NO_VALUE) AudioFormat.ENCODING_PCM_16BIT else format.pcmEncoding
            var delay = max(0, format.encoderDelay)
            var padding = max(0, format.encoderPadding)
            // Android's decoder of mp3 has a delay of its own, which it takes off itself. The player counts it with the encoder's.
            if (mime == MimeTypes.AUDIO_MPEG && delay > 0) AndroidPackets(context, uri).use {
                fun number(key: String) = if (it.format.containsKey(key)) it.format.getInteger(key) else 0
                delay = number("encoder-delay")
                padding = number("encoder-padding")
            }
            before = delay
            after = padding
            early = if (mime == MimeTypes.AUDIO_OPUS) format.initializationData.firstOrNull()?.takeIf { it.size > 11 }?.let { (it[10].toInt() and 0xff) or ((it[11].toInt() and 0xff) shl 8) } ?: 0 else 0
            stop = when {
                seconds == 0.0 -> Long.MAX_VALUE
                mime == MimeTypes.AUDIO_OPUS && format.containerMimeType == MimeTypes.AUDIO_OGG -> (seconds * own).roundToLong() - early
                // Some only say what comes after the music by how long they last, to the millisecond.
                mime == MimeTypes.AUDIO_AAC && before > 0 && after == 0 -> ceil((seconds + 0.0005) * own).toLong()
                else -> Long.MAX_VALUE
            }
            // The player does not know how much its first block after a seek of Vorbis is, and all that follows is off by that.
            if (mime == MimeTypes.AUDIO_VORBIS) { theirs.close(); taken = AndroidPackets(context, uri) }
            packets = taken
            how = (taken as? AndroidPackets)?.format ?: MediaFormatUtil.createMediaFormatFromFormat(format)
            // Some decoders take it off themselves and some do not: here it is always done below.
            how.setInteger("encoder-delay", 0)
            how.setInteger("encoder-padding", 0)
            codec = if (mime == MimeTypes.AUDIO_RAW) null else MediaCodec.createDecoderByType(mime)
            try { codec?.configure(how, null, null, 0); codec?.start() } catch (e: Exception) { codec?.release(); throw e }
        } catch (e: Exception) { taken.close(); throw e }
    }

    override fun seek(frame: Long) {
        val time = max(0, frame * 1_000_000 / rate)
        packets.seek(time)
        skew = 0
        if (used && codec != null) {
            // From the start it has to be as new: some leave out the first moment after anything else.
            if (time == 0L) { codec.stop(); codec.configure(how, null, null, 0); codec.start() }
            else { codec.flush(); skew = early }
        }
        used = false
        fed = false
        over = false
        sought = true
        lost = true
    }

    override fun read(): Int {
        while (true) {
            val frames = decode()
            if (frames < 0) {
                val last = other?.end() ?: return -1
                other = null
                return if (last.isEmpty()) -1 else give(last, last.size / 2)
            }
            // The last ones are only given when more came after them.
            val all = if (after == 0) raw else kept.copyOf(kept.size + frames * 2).also { System.arraycopy(raw, 0, it, kept.size, frames * 2) }
            val begin = count - (if (after == 0) 0 else kept.size / 2)
            val ready = if (after == 0) frames else max(0, all.size / 2 - after)
            val here = max(0L, min(stop, begin + ready) - begin).toInt()
            if (after > 0) kept = all.copyOfRange(max(0, all.size / 2 - after) * 2, all.size)
            count += frames
            val skipped = min(here.toLong(), max(0L, -begin)).toInt()
            if (here <= skipped) continue
            val music = if (skipped == 0) all else all.copyOfRange(skipped * 2, here * 2)
            if (own == rate) { if (lost) { next = begin + skipped; lost = false }; return give(music, here - skipped) }
            val changed = (other ?: Resampler(own, rate, begin + skipped).also { other = it; lost = true }).give(music, here - skipped)
            if (changed.isEmpty()) continue
            if (lost) { next = other!!.first; lost = false }
            return give(changed, changed.size / 2)
        }
    }
    private fun give(sound: ShortArray, frames: Int): Int { pcm = sound; at = next; next += frames; return frames }

    private fun begins(time: Long) { if (sought) { count = (time * own / 1e6).roundToLong() - before - skew; kept = ShortArray(0); other = null; sought = false } }
    /** What the decoder gives next, into `raw`; -1 at the end. */
    private fun decode(): Int {
        if (Thread.interrupted()) throw InterruptedException()
        if (codec == null) {
            val packet = packets.next() ?: return -1
            val frames = take(ByteBuffer.wrap(packet.data).order(ByteOrder.nativeOrder()))
            begins(packet.time)
            return frames
        }
        while (!over) {
            while (!fed) {
                val i = codec.dequeueInputBuffer(0)
                if (i < 0) break
                val packet = packets.next()
                used = true
                fed = packet == null
                if (packet == null) codec.queueInputBuffer(i, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
                else { codec.getInputBuffer(i)!!.put(packet.data); codec.queueInputBuffer(i, 0, packet.data.size, packet.time, 0) }
            }
            val o = codec.dequeueOutputBuffer(info, 5000)
            if (o == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                val format = codec.outputFormat
                own = format.getInteger(MediaFormat.KEY_SAMPLE_RATE)
                channels = format.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
                if (own <= 0 || channels <= 0) throw IOException("invalid sound format")
                encoding = if (format.containsKey(MediaFormat.KEY_PCM_ENCODING)) format.getInteger(MediaFormat.KEY_PCM_ENCODING) else AudioFormat.ENCODING_PCM_16BIT
            }
            if (o < 0) { if (Thread.interrupted()) throw InterruptedException(); continue }
            val buffer = codec.getOutputBuffer(o)!!
            buffer.position(info.offset).limit(info.offset + info.size)
            val frames = take(buffer.slice().order(ByteOrder.nativeOrder()))
            over = info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0
            if (frames > 0) begins(info.presentationTimeUs)
            codec.releaseOutputBuffer(o, false)
            if (frames > 0) return frames
        }
        return -1
    }
    private fun take(from: ByteBuffer): Int {
        val bytes = when (encoding) { AudioFormat.ENCODING_PCM_8BIT -> 1; AudioFormat.ENCODING_PCM_24BIT_PACKED -> 3; AudioFormat.ENCODING_PCM_32BIT, AudioFormat.ENCODING_PCM_FLOAT -> 4; else -> 2 }
        val frames = from.remaining() / (bytes * channels)
        if (raw.size < frames * 2) raw = ShortArray(frames * 2)
        if (bytes == 2 && channels == 2) { from.asShortBuffer().get(raw, 0, frames * 2); return frames }
        fun sample(i: Int): Int = when (encoding) {
            AudioFormat.ENCODING_PCM_8BIT -> ((from.get(i).toInt() and 0xff) - 128) shl 8
            AudioFormat.ENCODING_PCM_24BIT_PACKED -> from.getShort(i * 3 + 1).toInt()
            AudioFormat.ENCODING_PCM_32BIT -> from.getShort(i * 4 + 2).toInt()
            AudioFormat.ENCODING_PCM_FLOAT -> (from.getFloat(i * 4) * 32768).toInt().coerceIn(-32768, 32767)
            else -> from.getShort(i * 2).toInt()
        }
        for (i in 0 until frames) {
            if (channels <= 2) { raw[i * 2] = sample(i * channels).toShort(); raw[i * 2 + 1] = sample(i * channels + channels - 1).toShort(); continue }
            // Front, centre and the rest, as Android folds them; what is for the subwoofer is left out.
            var left = sample(i * channels) + 0.707 * sample(i * channels + 2)
            var right = sample(i * channels + 1) + 0.707 * sample(i * channels + 2)
            for (c in (if (channels >= 6) 4 else 3) until channels) if (c % 2 == 0) left += 0.707 * sample(i * channels + c) else right += 0.707 * sample(i * channels + c)
            raw[i * 2] = left.toInt().coerceIn(-32768, 32767).toShort(); raw[i * 2 + 1] = right.toInt().coerceIn(-32768, 32767).toShort()
        }
        return frames
    }
    override fun close() { codec?.release(); packets.close() }
}

/** The same sound with another number of frames each second, for a song that has not the ones of its neighbours. */
class Resampler(from: Int, to: Int, private var at: Long) {
    private val step = from.toDouble() / to
    private val cut = min(1.0, 1 / step)
    private var held = ShortArray(0)
    private var next = if (at <= 0) 0L else ceil((at + Voice.RADIUS) / step).toLong()
    /** The number of the first frame it gives. */
    val first = next

    fun give(sound: ShortArray, frames: Int): ShortArray {
        held = held.copyOf(held.size + frames * 2).also { System.arraycopy(sound, 0, it, held.size, frames * 2) }
        return until(at + held.size / 2 - Voice.RADIUS)
    }
    /** Nothing comes after what it was given. */
    fun end(): ShortArray = until(at + held.size / 2)
    private fun until(stop: Long): ShortArray {
        val last = ceil(stop / step).toLong()
        if (last <= next) return ShortArray(0)
        val out = ShortArray(((last - next) * 2).toInt())
        for (i in 0 until out.size / 2) {
            val place = (next + i) * step
            val center = floor(place).toLong()
            var left = 0.0; var right = 0.0; var weights = 0.0
            for (frame in max(at, center - Voice.RADIUS + 1)..min(at + held.size / 2 - 1, center + Voice.RADIUS)) {
                val weight = Voice.sinc((place - frame) * cut) * Voice.sinc((place - frame) / Voice.RADIUS)
                val k = ((frame - at) * 2).toInt()
                left += weight * held[k]; right += weight * held[k + 1]; weights += weight
            }
            if (abs(weights) > 1e-6) { out[i * 2] = (left / weights).roundToLong().coerceIn(-32768, 32767).toInt().toShort(); out[i * 2 + 1] = (right / weights).roundToLong().coerceIn(-32768, 32767).toInt().toShort() }
        }
        next = last
        val gone = (floor(next * step).toLong() - Voice.RADIUS - at).coerceIn(0L, held.size / 2L).toInt()
        held = held.copyOfRange(gone * 2, held.size)
        at += gone
        return out
    }
}
