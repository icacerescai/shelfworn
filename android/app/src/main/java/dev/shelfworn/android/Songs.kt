package dev.shelfworn.android

import androidx.annotation.OptIn
import androidx.media3.common.PlaybackException
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSourceException
import androidx.media3.datasource.DataSpec
import java.io.FileNotFoundException
import java.io.IOException
import java.util.concurrent.ConcurrentHashMap

// Other apps can read the media session: what goes with a song there, and what is said when it fails, names no place in the phone.

/** Where each song lies, by its id: for this app alone, the page's half and the service, which share a process. */
internal val songPaths = ConcurrentHashMap<String, String>()

/** Whether songs are made as loud as each other, as the person chose in Settings; the page says it when it starts. */
@Volatile internal var evenVolume = true

/** A failure to read, without its words. A file that is not there is still told apart, as the player does not try that again. */
@OptIn(UnstableApi::class)
internal fun quietly(e: Exception): IOException {
    val reason = (e as? DataSourceException)?.reason ?: PlaybackException.ERROR_CODE_IO_UNSPECIFIED
    val missing = generateSequence<Throwable>(e) { it.cause }.any { it is FileNotFoundException }
    return if (missing) DataSourceException(FileNotFoundException(), reason) else DataSourceException(reason)
}

/** The player's reading of a song, whose failures are said [quietly]. */
@OptIn(UnstableApi::class)
internal class QuietSource(private val under: DataSource) : DataSource by under {
    override fun open(dataSpec: DataSpec): Long = try { under.open(dataSpec) } catch (e: Exception) { throw quietly(e) }
    override fun read(buffer: ByteArray, offset: Int, length: Int): Int = try { under.read(buffer, offset, length) } catch (e: Exception) { throw quietly(e) }
    override fun close() = try { under.close() } catch (e: Exception) { throw quietly(e) }
}
