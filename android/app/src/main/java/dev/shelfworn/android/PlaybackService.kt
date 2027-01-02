package dev.shelfworn.android

import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.Player
import androidx.media3.common.PlaybackException
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSourceBitmapLoader
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.ResolvingDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.Uri
import android.provider.DocumentsContract
import java.io.File

/** Playback belongs to the service, not to the WebView or its activity. */
class PlaybackService : MediaSessionService() {
    private lateinit var player: ExoPlayer
    private lateinit var session: MediaSession
    private val screenOff = object : BroadcastReceiver() { override fun onReceive(context: Context, intent: Intent) { deck?.away(true) } }
    // Android kills an app that still has a file open on a drive it is taking away, a moment after it says so.
    private val driveGoing = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            val song = player.currentMediaItem?.localConfiguration?.uri ?: return
            if (!DocumentsContract.isDocumentUri(context, song) || !onDrive(DocumentsContract.getDocumentId(song), intent.data?.lastPathSegment)) return
            player.stop()
            deck?.drop()
        }
    }

    @androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
    override fun onCreate() {
        super.onCreate()
        val renderers = HeardRenderers(this)
        val files = DefaultDataSource.Factory(this)
        val sources = DefaultMediaSourceFactory(DataSource.Factory { QuietSource(files.createDataSource()) })
        player = ExoPlayer.Builder(this, renderers).setMediaSourceFactory(sources).build().apply {
            setAudioAttributes(AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build(), true)
            setHandleAudioBecomingNoisy(true)
            setWakeMode(C.WAKE_MODE_LOCAL)
            addListener(object : Player.Listener {
                override fun onIsPlayingChanged(isPlaying: Boolean) { Still.music(isPlaying) }
                override fun onPlayerError(error: PlaybackException) {
                    val path = currentMediaItem?.mediaId?.let { songPaths[it] }
                    // The songs after it are in the same place: it waits there, and does not go through them all.
                    if (path != null && MusicFiles(this@PlaybackService).trouble(path) != null) pause()
                    // An error leaves the player stopped: it is made ready again, or the next song would not sound. Only
                    // after the session has said the error, which it does a turn later: going on first would take it back,
                    // and the activity would not hear which song it was.
                    else if (hasNextMediaItem()) {
                        val later = android.os.Handler(applicationLooper)
                        later.post { later.post { if (playerError === error) { seekToNextMediaItem(); prepare() } } }
                    }
                }
            })
        }
        deck = Deck(this, player, renderers.ear)
        registerReceiver(screenOff, IntentFilter(Intent.ACTION_SCREEN_OFF))
        registerReceiver(driveGoing, IntentFilter(Intent.ACTION_MEDIA_EJECT).apply { addDataScheme("file") })
        val callback = object : MediaSession.Callback {
            @androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
            override fun onConnect(session: MediaSession, controller: MediaSession.ControllerInfo): MediaSession.ConnectionResult {
                val builder = MediaSession.ConnectionResult.AcceptedResultBuilder(session, controller)
                if (controller.uid != android.os.Process.myUid()) {
                    val commands = MediaSession.ConnectionResult.DEFAULT_PLAYER_COMMANDS.buildUpon()
                        .remove(Player.COMMAND_SET_MEDIA_ITEM).remove(Player.COMMAND_CHANGE_MEDIA_ITEMS).build()
                    builder.setAvailablePlayerCommands(commands)
                }
                return builder.build()
            }
        }
        val activity = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val pictures = ResolvingDataSource.Factory(files) { if (it.uri.scheme == COVER) it.withUri(Uri.fromFile(File(covers(this), it.uri.schemeSpecificPart))) else it }
        session = MediaSession.Builder(this, player).setBitmapLoader(DataSourceBitmapLoader.Builder(this).setDataSourceFactory(pictures).build()).setCallback(callback).setSessionActivity(activity).build()
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession = session
    override fun onTaskRemoved(rootIntent: Intent?) { Still.clear(); super.onTaskRemoved(rootIntent) }
    override fun onDestroy() { Still.music(false); unregisterReceiver(screenOff); unregisterReceiver(driveGoing); deck?.close(); deck = null; session.release(); player.release(); super.onDestroy() }

    companion object {
        /** For the activity, in this same process: a hand cannot wait for a trip through the session. */
        var deck: Deck? = null; private set
    }
}

/**
 * How a song says which cover is its disc's: this, and the name of a file in `covers`. The session hands the picture itself to
 * the system, but it also copies the address, and the system goes for a file of its own accord, which in our folder it cannot open.
 */
internal const val COVER = "shelfworn-cover"
internal fun covers(context: Context) = File(context.cacheDir, "artwork")

/** Whether a document is on the drive mounted as /storage/`drive`: its id starts with the drive's own name. */
internal fun onDrive(document: String, drive: String?): Boolean = document.substringBefore(':').equals(drive, ignoreCase = true)
