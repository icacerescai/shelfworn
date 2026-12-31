package dev.shelfworn.android

import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.common.PlaybackException
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.provider.DocumentsContract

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
                /** The songs that failed since one last played to its end. */
                private val failed = HashSet<String>()
                override fun onPositionDiscontinuity(old: Player.PositionInfo, new: Player.PositionInfo, reason: Int) {
                    if (reason == Player.DISCONTINUITY_REASON_AUTO_TRANSITION) failed.clear()
                }
                override fun onMediaItemTransition(item: MediaItem?, reason: Int) {
                    if (reason == Player.MEDIA_ITEM_TRANSITION_REASON_PLAYLIST_CHANGED) failed.clear()
                }
                override fun onPlayerError(error: PlaybackException) {
                    currentMediaItem?.mediaId?.let(failed::add)
                    val path = currentMediaItem?.mediaId?.let { songPaths[it] }
                    // The songs after it are in the same place: it waits there, and does not go through them all.
                    if (path != null && MusicFiles(this@PlaybackService).trouble(path) != null) pause()
                    // An error leaves the player stopped: it is made ready again, or the next song would not sound. Only
                    // after the session has said the error, which it does a turn later: going on first would take it back,
                    // and the activity would not hear which song it was.
                    else if (hasNextMediaItem() && mayGoOn(repeatMode, getMediaItemAt(nextMediaItemIndex).mediaId, failed)) {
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
        session = MediaSession.Builder(this, player).setCallback(callback).setSessionActivity(activity).build()
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession = session
    override fun onDestroy() { unregisterReceiver(screenOff); unregisterReceiver(driveGoing); deck?.close(); deck = null; session.release(); player.release(); super.onDestroy() }

    companion object {
        /** For the activity, in this same process: a hand cannot wait for a trip through the session. */
        var deck: Deck? = null; private set
    }
}

/** A disc that repeats has a next song for ever: one that failed already is not gone to again, or none that can be read would never end. */
internal fun mayGoOn(repeat: Int, next: String, failed: Set<String>): Boolean = repeat != Player.REPEAT_MODE_ALL || next !in failed

/** Whether a document is on the drive mounted as /storage/`drive`: its id starts with the drive's own name. */
internal fun onDrive(document: String, drive: String?): Boolean = document.substringBefore(':').equals(drive, ignoreCase = true)
