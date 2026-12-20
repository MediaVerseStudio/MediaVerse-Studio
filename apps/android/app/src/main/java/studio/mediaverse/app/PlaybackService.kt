package studio.mediaverse.app

import android.app.PendingIntent
import android.content.ContentResolver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.annotation.OptIn
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.DefaultAudioSink
import java.nio.ByteBuffer
import androidx.media3.session.CommandButton
import androidx.media3.session.DefaultMediaNotificationProvider
import androidx.media3.session.LibraryResult
import androidx.media3.session.MediaConstants
import androidx.media3.session.MediaLibraryService
import androidx.media3.session.MediaNotification
import androidx.media3.session.MediaSession
import androidx.media3.session.SessionCommand
import androidx.media3.session.SessionError
import androidx.media3.session.SessionResult
import com.google.common.collect.ImmutableList
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import com.google.common.util.concurrent.MoreExecutors
import java.util.concurrent.Executors

/**
 * Plays the music (ExoPlayer) and offers the library to whoever asks: this app's own screen, the notification and
 * lock screen, and Android Auto, which draws its own screens from the lists given here (Artists, Albums, Genres,
 * Songs). The queue and place are remembered, so playback can be picked up again after the app was closed.
 */
/**
 * Wraps ExoPlayer's [DefaultAudioSink] to tap the exact decoded PCM bytes as they are accepted into AudioTrack,
 * paired with each buffer's [presentationTimeUs] and the sink's hardware-latency-compensated [getCurrentPositionUs].
 * This lets [SpectrumTap] schedule visualizer slices at the exact millisecond the audio leaves the speaker or
 * Bluetooth headphones — zero double-decoding, zero RECORD_AUDIO permission, and zero decode-burst jitter.
 */
@UnstableApi
private class SyncedAudioSink(private val delegate: AudioSink) : AudioSink by delegate {
    override fun configure(inputFormat: Format, specifiedBufferSize: Int, outputChannels: IntArray?) {
        delegate.configure(inputFormat, specifiedBufferSize, outputChannels)
        SpectrumTap.configureStream(inputFormat.sampleRate, inputFormat.channelCount, inputFormat.pcmEncoding)
    }

    override fun handleBuffer(
        buffer: ByteBuffer,
        presentationTimeUs: Long,
        encodedAccessUnitCount: Int,
    ): Boolean {
        val startPos = buffer.position()
        val consumedAll = delegate.handleBuffer(buffer, presentationTimeUs, encodedAccessUnitCount)
        val endPos = buffer.position()
        if (endPos > startPos && SpectrumTap.active) {
            val slice = buffer.duplicate()
            slice.position(startPos)
            slice.limit(endPos)
            val playheadUs = delegate.getCurrentPositionUs(false)
            SpectrumTap.onConsumedPcm(slice, presentationTimeUs, playheadUs)
        }
        return consumedAll
    }

    override fun flush() {
        delegate.flush()
        SpectrumTap.onStreamReset()
    }

    override fun pause() {
        delegate.pause()
        SpectrumTap.onStreamReset()
    }

    override fun reset() {
        delegate.reset()
        SpectrumTap.onStreamReset()
    }
}

class PlaybackService : MediaLibraryService() {
    private var session: MediaLibrarySession? = null
    private var sessionActivityIntent: PendingIntent? = null
    private val worker = MoreExecutors.listeningDecorator(Executors.newSingleThreadExecutor())
    private val saver = android.os.Handler(android.os.Looper.getMainLooper())
    private val messages = android.os.Handler(android.os.Looper.getMainLooper())

    @OptIn(UnstableApi::class)
    override fun onCreate() {
        super.onCreate()
        val renderers = object : DefaultRenderersFactory(this) {
            override fun buildAudioSink(
                context: Context,
                enableFloatOutput: Boolean,
                enableAudioTrackPlaybackParams: Boolean,
            ): AudioSink {
                val delegate = DefaultAudioSink.Builder(context)
                    .setEnableFloatOutput(enableFloatOutput)
                    .setEnableAudioTrackPlaybackParams(enableAudioTrackPlaybackParams)
                    .build()
                return SyncedAudioSink(delegate)
            }
        }
        val player = ExoPlayer.Builder(this, renderers)
            .setAudioAttributes(AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build(), true)
            .setHandleAudioBecomingNoisy(true)
            .setWakeMode(C.WAKE_MODE_LOCAL)
            .build()
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java).putExtra(MainActivity.EXTRA_OPEN_PLAYING, true), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        sessionActivityIntent = open
        val notificationDelegate = DefaultMediaNotificationProvider(this)
        setMediaNotificationProvider(object : MediaNotification.Provider {
            override fun createNotification(
                mediaSession: MediaSession,
                customLayout: ImmutableList<CommandButton>,
                actionFactory: MediaNotification.ActionFactory,
                onNotificationChangedCallback: MediaNotification.Provider.Callback,
            ): MediaNotification {
                val wrapped = MediaNotification.Provider.Callback { updated ->
                    updated.notification.contentIntent = open
                    onNotificationChangedCallback.onNotificationChanged(updated)
                }
                val built = notificationDelegate.createNotification(mediaSession, customLayout, actionFactory, wrapped)
                built.notification.contentIntent = open
                return built
            }

            override fun handleCustomCommand(mediaSession: MediaSession, action: String, extras: Bundle): Boolean =
                notificationDelegate.handleCustomCommand(mediaSession, action, extras)

            override fun getNotificationChannelInfo(): MediaNotification.Provider.NotificationChannelInfo =
                notificationDelegate.getNotificationChannelInfo()
        })
        // Register our listener BEFORE MediaLibrarySession.Builder so URI read permissions for ArtProvider are
        // always granted BEFORE Media3 broadcasts the new track's artworkUri to Android Auto and SystemUI.
        // Several skips in a row: only the last message is shown, once it has been quiet for a moment. Android drops messages that come too fast, and the one
        // saying that the music stopped would be the one lost.
        val badSongs = BadSongs { text ->
            messages.removeCallbacksAndMessages(null)
            messages.postDelayed({ android.widget.Toast.makeText(this, text, android.widget.Toast.LENGTH_LONG).show() }, 800)
        }
        player.addListener(object : Player.Listener {
            override fun onPlayerError(error: PlaybackException) {
                android.util.Log.w("MediaVerse", "could not play ${player.currentMediaItem?.mediaId}: ${error.errorCodeName}", error)
                badSongs.failed(player, error)
            }

            // A song counts as played when it got far enough before the next one began (Most played, Not played yet).
            override fun onPositionDiscontinuity(oldPosition: Player.PositionInfo, newPosition: Player.PositionInfo, reason: Int) {
                val old = oldPosition.mediaItem ?: return
                val changed = reason == Player.DISCONTINUITY_REASON_AUTO_TRANSITION || oldPosition.mediaItemIndex != newPosition.mediaItemIndex
                if (!changed) return
                countPlayed(old.mediaId, oldPosition.positionMs)
            }

            override fun onPlaybackStateChanged(state: Int) {
                if (state == Player.STATE_ENDED) player.currentMediaItem?.let { countPlayed(it.mediaId, player.duration.coerceAtLeast(0)) }
            }

            override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
                badSongs.songChanged(reason)
                SleepTimer.songChanged()
                applyReplayGain(mediaItem)
                grantUpcoming(player)
            }

            override fun onEvents(player: Player, events: Player.Events) {
                if (events.containsAny(Player.EVENT_SHUFFLE_MODE_ENABLED_CHANGED, Player.EVENT_REPEAT_MODE_CHANGED, Player.EVENT_MEDIA_ITEM_TRANSITION)) refreshButtons()
                if (events.containsAny(Player.EVENT_SHUFFLE_MODE_ENABLED_CHANGED, Player.EVENT_TIMELINE_CHANGED)) grantUpcoming(player)
                if (events.containsAny(Player.EVENT_MEDIA_ITEM_TRANSITION, Player.EVENT_TIMELINE_CHANGED, Player.EVENT_IS_PLAYING_CHANGED, Player.EVENT_SHUFFLE_MODE_ENABLED_CHANGED, Player.EVENT_REPEAT_MODE_CHANGED)) {
                    Resume.save(this@PlaybackService, player)
                } else if (events.contains(Player.EVENT_POSITION_DISCONTINUITY) && !player.isPlaying) {
                    // Another place chosen while paused: nothing else would save it before the next Play (while music plays the timer below does).
                    Resume.save(this@PlaybackService, player)
                }
            }
        })
        // Do not set a global sessionActivity on the session so Android Auto uses its own car screen rather than
        // reporting "opened on phone"; non-Auto controllers receive `open` in Callback.onConnect.
        session = MediaLibrarySession.Builder(this, player, Callback()).setMediaButtonPreferences(buttons(player)).setCustomLayout(buttons(player)).build()
        SleepTimer.player = player
        OutputEq.attach(this, player)
        refresh = { android.os.Handler(mainLooper).post { refreshButtons() } }
        // While music plays the place in the song is saved every 5 s, so that if Android ends the app (low memory, a crash) the queue comes back near where it was,
        // not at the last pause or song change (owner, 2026-11-24: queues must survive a relaunch).
        val saveWhilePlaying = object : Runnable {
            override fun run() {
                if (player.isPlaying) Resume.save(this@PlaybackService, player)
                saver.postDelayed(this, 5_000)
            }
        }
        saver.postDelayed(saveWhilePlaying, 5_000)
        // Pick up where the music was left, paused, so the notification, the car and the app show it at once.
        // The TV share (when switched on) runs while the player does.
        worker.submit { ShareServer.start(this) }
        worker.submit {
            val restored = Resume.load(this, Library.get(this)) ?: return@submit
            android.os.Handler(mainLooper).post {
                if (player.mediaItemCount == 0) {
                    player.setMediaItems(restored.items, restored.index, restored.positionMs)
                    player.shuffleModeEnabled = restored.shuffle
                    player.repeatMode = restored.repeat
                    player.prepare()
                    applyReplayGain(player.currentMediaItem)
                }
            }
        }
    }

    /** Shuffle, repeat and favourite as they are now (the heart follows the playing song). */
    private fun refreshButtons() {
        val player = session?.player ?: return
        session?.setMediaButtonPreferences(buttons(player))
        session?.setCustomLayout(buttons(player))
    }

    private fun currentId(player: Player): Long? = player.currentMediaItem?.mediaId?.let { Browse.idOf(it) }

    private fun grantArt(targetPackage: String, items: Iterable<MediaItem>) {
        if (targetPackage.isBlank() || targetPackage == packageName) return
        for (item in items) {
            val uri = item.mediaMetadata.artworkUri ?: continue
            if (uri.authority != ArtProvider.AUTHORITY) continue
            runCatching { grantUriPermission(targetPackage, uri, Intent.FLAG_GRANT_READ_URI_PERMISSION) }
        }
    }

    /** Grants read permission for the current song and up to 5 upcoming songs (in play/shuffle order) to all
     *  connected controllers (Android Auto, SystemUI) and pre-warms their Now Playing covers on disk so art never
     *  misses or flashes late at the end of a track. */
    private fun grantUpcoming(player: Player, onlyPackage: String? = null) {
        val count = player.mediaItemCount
        if (count <= 0) return
        val items = ArrayList<MediaItem>(6)
        val timeline = player.currentTimeline
        var idx = player.currentMediaItemIndex
        if (idx in 0 until count) {
            items.add(player.getMediaItemAt(idx))
            var steps = 0
            while (!timeline.isEmpty && steps < 5) {
                idx = timeline.getNextWindowIndex(idx, player.repeatMode, player.shuffleModeEnabled)
                if (idx == C.INDEX_UNSET || idx !in 0 until count) break
                items.add(player.getMediaItemAt(idx))
                steps++
            }
        }
        grantToAll(items, onlyPackage)
    }

    private fun grantToAll(items: List<MediaItem>, onlyPackage: String? = null) {
        if (items.isEmpty()) return
        if (onlyPackage != null) {
            grantArt(onlyPackage, items)
        } else {
            val grantAll = Runnable {
                session?.connectedControllers?.forEach { controller -> grantArt(controller.packageName, items) }
            }
            if (android.os.Looper.myLooper() == android.os.Looper.getMainLooper()) grantAll.run()
            else saver.post(grantAll)
        }
        val ids = items.mapNotNull { Browse.idOf(it.mediaId) }.distinct()
        if (ids.isNotEmpty()) {
            worker.submit {
                for (id in ids) runCatching { ArtProvider.cover(this@PlaybackService, id, Browse.PLAYING_ART) }
            }
        }
    }

    private fun applyReplayGain(mediaItem: MediaItem?) {
        val id = mediaItem?.mediaId?.let { Browse.idOf(it) }
        OutputEq.setTrackGain(0f)
        if (id == null) return
        worker.submit {
            val track = Library.get(this).byId[id]
            val gain = if (track != null) ReplayGain.readGainDb(this, track) else 0f
            saver.post {
                if (currentId(session?.player ?: return@post) == id) OutputEq.setTrackGain(gain)
            }
        }
    }

    private fun countPlayed(mediaId: String, positionMs: Long) {
        val id = Browse.idOf(mediaId) ?: return
        val length = Library.get(this).byId[id]?.durationMs ?: 0
        if (PlayStats.counts(positionMs, length)) PlayStats.played(this, id)
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaLibrarySession? = session

    /**
     * Shuffle and repeat beside previous, play and next: in the notification, on the lock screen and in Android
     * Auto. Icons only, showing the current mode (owner, 2026-11-04).
     */
    private fun buttons(player: Player): ImmutableList<CommandButton> {
        val shuffle = CommandButton.Builder(if (player.shuffleModeEnabled) CommandButton.ICON_SHUFFLE_ON else CommandButton.ICON_SHUFFLE_OFF)
            .setDisplayName(if (player.shuffleModeEnabled) "Shuffle: on" else "Shuffle: off")
            .setSessionCommand(SHUFFLE)
            .build()
        val repeat = CommandButton.Builder(
            when (player.repeatMode) {
                Player.REPEAT_MODE_ALL -> CommandButton.ICON_REPEAT_ALL
                Player.REPEAT_MODE_ONE -> CommandButton.ICON_REPEAT_ONE
                else -> CommandButton.ICON_REPEAT_OFF
            },
        )
            .setDisplayName(when (player.repeatMode) { Player.REPEAT_MODE_ALL -> "Repeat: all"; Player.REPEAT_MODE_ONE -> "Repeat: this song"; else -> "Repeat: off" })
            .setSessionCommand(REPEAT)
            .build()
        val liked = currentId(player)?.let { Favorites.all(this).contains(it.toString()) } == true
        val favourite = CommandButton.Builder(if (liked) CommandButton.ICON_HEART_FILLED else CommandButton.ICON_HEART_UNFILLED)
            .setDisplayName(if (liked) "Favorite: on" else "Favorite: off")
            .setSessionCommand(FAVORITE)
            .build()
        return ImmutableList.of(shuffle, repeat, favourite)
    }

    /** Swiped away from the recent apps: stop, playing or not (owner, 2026-11-10: closing the app should stop the music).
     *  The place in the queue is kept, so the next start can pick up there. */
    override fun onTaskRemoved(rootIntent: Intent?) {
        val player = session?.player
        player?.let {
            Resume.save(this, it)
            it.pause()
        }
        stopSelf()
    }

    @OptIn(UnstableApi::class)
    override fun onDestroy() {
        SpectrumTap.active = false
        saver.removeCallbacksAndMessages(null)
        messages.removeCallbacksAndMessages(null)
        refresh = null
        SleepTimer.cancel()
        SleepTimer.player = null
        OutputEq.detach()
        if (!CastHub.hasActiveCast()) ShareServer.stop()
        session?.run {
            Resume.save(this@PlaybackService, player)
            player.release()
            release()
        }
        session = null
        worker.shutdown()
        super.onDestroy()
    }

    companion object {
        val SHUFFLE = SessionCommand("studio.mediaverse.SHUFFLE", Bundle.EMPTY)
        val REPEAT = SessionCommand("studio.mediaverse.REPEAT", Bundle.EMPTY)
        val FAVORITE = SessionCommand("studio.mediaverse.FAVORITE", Bundle.EMPTY)

        /** Set while the service runs: redraws the car and notification buttons (the page changed a favourite). */
        @Volatile var refresh: (() -> Unit)? = null
    }

    private inner class Callback : MediaLibrarySession.Callback {
        override fun onConnect(session: MediaSession, controller: MediaSession.ControllerInfo): MediaSession.ConnectionResult {
            val isAuto = session.isAutoCompanionController(controller) ||
                session.isAutomotiveController(controller) ||
                controller.packageName == "com.google.android.projection.gearhead"
            val builder = MediaSession.ConnectionResult.AcceptedResultBuilder(session)
                .setAvailableSessionCommands(MediaSession.ConnectionResult.DEFAULT_SESSION_AND_LIBRARY_COMMANDS.buildUpon().add(SHUFFLE).add(REPEAT).add(FAVORITE).build())
                .setMediaButtonPreferences(buttons(session.player))
                .setCustomLayout(buttons(session.player))
            if (!isAuto) sessionActivityIntent?.let { builder.setSessionActivity(it) }
            grantUpcoming(session.player, controller.packageName)
            return builder.build()
        }

        override fun onCustomCommand(session: MediaSession, controller: MediaSession.ControllerInfo, customCommand: SessionCommand, args: Bundle): ListenableFuture<SessionResult> {
            val player = session.player
            when (customCommand.customAction) {
                SHUFFLE.customAction -> player.shuffleModeEnabled = !player.shuffleModeEnabled
                FAVORITE.customAction -> currentId(player)?.let { id ->
                    Favorites.set(this@PlaybackService, id.toString(), !Favorites.all(this@PlaybackService).contains(id.toString()))
                    refreshButtons()
                }
                REPEAT.customAction -> player.repeatMode = when (player.repeatMode) {
                    Player.REPEAT_MODE_OFF -> Player.REPEAT_MODE_ALL
                    Player.REPEAT_MODE_ALL -> Player.REPEAT_MODE_ONE
                    else -> Player.REPEAT_MODE_OFF
                }
                else -> return Futures.immediateFuture(SessionResult(SessionError.ERROR_NOT_SUPPORTED))
            }
            return Futures.immediateFuture(SessionResult(SessionResult.RESULT_SUCCESS))
        }

        override fun onGetLibraryRoot(session: MediaLibrarySession, browser: MediaSession.ControllerInfo, params: LibraryParams?): ListenableFuture<LibraryResult<MediaItem>> {
            val extras = Bundle().apply {
                putInt(MediaConstants.EXTRAS_KEY_CONTENT_STYLE_BROWSABLE, MediaConstants.EXTRAS_VALUE_CONTENT_STYLE_LIST_ITEM)
                putInt(MediaConstants.EXTRAS_KEY_CONTENT_STYLE_PLAYABLE, MediaConstants.EXTRAS_VALUE_CONTENT_STYLE_LIST_ITEM)
                putBoolean("android.media.browse.SEARCH_SUPPORTED", true)
            }
            val resultParams = LibraryParams.Builder()
                .setExtras(extras)
                .setRecent(params?.isRecent == true)
                .setSuggested(params?.isSuggested == true)
                .build()
            if (params?.isRecent == true) {
                return Futures.immediateFuture(
                    LibraryResult.ofItem(Browse.folder(Browse.RECENT, "Recent", extras = extras, type = MediaMetadata.MEDIA_TYPE_FOLDER_MIXED), resultParams),
                )
            }
            // The car says how many root items it shows as tabs (Google's guide: assume 4 when it does not say); more than
            // that may be dropped, so the rest go under a "More" tab.
            val limit = params?.extras?.getInt(MediaConstants.EXTRAS_KEY_ROOT_CHILDREN_LIMIT, 4) ?: 4
            return Futures.immediateFuture(
                LibraryResult.ofItem(Browse.folder(Browse.rootId(limit), getString(R.string.app_name), extras = extras, type = MediaMetadata.MEDIA_TYPE_FOLDER_MIXED), resultParams),
            )
        }

        override fun onGetChildren(session: MediaLibrarySession, browser: MediaSession.ControllerInfo, parentId: String, page: Int, pageSize: Int, params: LibraryParams?): ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> =
            worker.submit<LibraryResult<ImmutableList<MediaItem>>> {
                if (page < 0 || pageSize <= 0) return@submit LibraryResult.ofError(LibraryResult.RESULT_ERROR_BAD_VALUE)
                val children = Browse.children(this@PlaybackService, Library.get(this@PlaybackService), parentId)
                    ?: return@submit LibraryResult.ofError(LibraryResult.RESULT_ERROR_BAD_VALUE)
                val from = (page.toLong() * pageSize).coerceAtMost(children.size.toLong()).toInt()
                val to = (from.toLong() + pageSize).coerceAtMost(children.size.toLong()).toInt()
                val slice = children.subList(from, to)
                grantArt(browser.packageName, slice)
                LibraryResult.ofItemList(ImmutableList.copyOf(slice), params)
            }

        override fun onGetItem(session: MediaLibrarySession, browser: MediaSession.ControllerInfo, mediaId: String): ListenableFuture<LibraryResult<MediaItem>> =
            worker.submit<LibraryResult<MediaItem>> {
                val item = Browse.item(this@PlaybackService, Library.get(this@PlaybackService), mediaId)
                if (item != null) {
                    grantArt(browser.packageName, listOf(item))
                    LibraryResult.ofItem(item, null)
                } else LibraryResult.ofError(LibraryResult.RESULT_ERROR_BAD_VALUE)
            }

        override fun onSearch(session: MediaLibrarySession, browser: MediaSession.ControllerInfo, query: String, params: LibraryParams?): ListenableFuture<LibraryResult<Void>> {
            worker.submit {
                val count = Library.get(this@PlaybackService).search(query).size
                session.notifySearchResultChanged(browser, query, count, params)
            }
            return Futures.immediateFuture(LibraryResult.ofVoid())
        }

        override fun onGetSearchResult(session: MediaLibrarySession, browser: MediaSession.ControllerInfo, query: String, page: Int, pageSize: Int, params: LibraryParams?): ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> =
            worker.submit<LibraryResult<ImmutableList<MediaItem>>> {
                if (page < 0 || pageSize <= 0) return@submit LibraryResult.ofError(LibraryResult.RESULT_ERROR_BAD_VALUE)
                val found = Library.get(this@PlaybackService).search(query)
                val from = (page.toLong() * pageSize).coerceAtMost(found.size.toLong()).toInt()
                val to = (from.toLong() + pageSize).coerceAtMost(found.size.toLong()).toInt()
                val slice = found.subList(from, to).map { Browse.playable(this@PlaybackService, it, "search", query, Browse.ROW_ART) }
                grantArt(browser.packageName, slice)
                LibraryResult.ofItemList(ImmutableList.copyOf(slice), params)
            }

        /** Items arrive as IDs only (from this app's screen, the car, or a voice request): make them playable. */
        override fun onAddMediaItems(mediaSession: MediaSession, controller: MediaSession.ControllerInfo, mediaItems: MutableList<MediaItem>): ListenableFuture<MutableList<MediaItem>> =
            worker.submit<MutableList<MediaItem>> {
                val library = Library.get(this@PlaybackService)
                val resolved = mediaItems.flatMap { requested ->
                    val query = requested.requestMetadata.searchQuery
                    if (requested.mediaId.isEmpty() && query != null) library.search(query).map { Browse.playable(this@PlaybackService, it) }
                    else listOfNotNull(Browse.resolve(this@PlaybackService, library, requested.mediaId))
                }.toMutableList()
                grantArt(controller.packageName, resolved.take(6))
                grantToAll(resolved.take(6))
                resolved
            }

        /** A song chosen in a list plays with the rest of that list after it (the album, the artist, the genre). */
        override fun onSetMediaItems(mediaSession: MediaSession, controller: MediaSession.ControllerInfo, mediaItems: MutableList<MediaItem>, startIndex: Int, startPositionMs: Long): ListenableFuture<MediaSession.MediaItemsWithStartPosition> {
            val queueAction = mediaItems.singleOrNull()?.mediaId?.takeIf { it.startsWith("act:") }
            if (queueAction != null) return queueChoice(mediaSession.player, queueAction)
            return worker.submit<MediaSession.MediaItemsWithStartPosition> {
                val library = Library.get(this@PlaybackService)
                val single = mediaItems.singleOrNull()?.mediaId
                val expanded = single?.let { Browse.expand(this@PlaybackService, library, it) }
                if (expanded != null) {
                    val upcoming = expanded.first.drop(expanded.second).take(6)
                    grantArt(controller.packageName, upcoming)
                    grantToAll(upcoming)
                    MediaSession.MediaItemsWithStartPosition(expanded.first, expanded.second, if (startPositionMs == C.TIME_UNSET) 0 else startPositionMs)
                } else {
                    val resolved = mediaItems.flatMap { requested ->
                        val query = requested.requestMetadata.searchQuery
                        if (requested.mediaId.isEmpty() && query != null) library.search(query).map { Browse.playable(this@PlaybackService, it) }
                        else listOfNotNull(Browse.resolve(this@PlaybackService, library, requested.mediaId))
                    }
                    val idx = startIndex.coerceIn(0, (resolved.size - 1).coerceAtLeast(0))
                    val upcoming = resolved.drop(idx).take(6)
                    grantArt(controller.packageName, upcoming)
                    grantToAll(upcoming)
                    MediaSession.MediaItemsWithStartPosition(resolved, idx, startPositionMs)
                }
            }
        }

        /**
         * "Play all", "Shuffle all" and "Add all to queue" from the car. The first two replace the queue; "add" puts the
         * songs after the last one and hands back the queue as it is, at the same place, so the song keeps playing.
         */
        private fun queueChoice(player: Player, mediaId: String): ListenableFuture<MediaSession.MediaItemsWithStartPosition> {
            val result = com.google.common.util.concurrent.SettableFuture.create<MediaSession.MediaItemsWithStartPosition>()
            worker.submit {
                try {
                    val (what, tracks) = Browse.action(this@PlaybackService, Library.get(this@PlaybackService), mediaId) ?: throw IllegalArgumentException("Unknown choice")
                    val items = tracks.map { Browse.playable(this@PlaybackService, it) }
                    android.os.Handler(mainLooper).post {
                        try {
                            when {
                                what == "add" && player.mediaItemCount > 0 -> {
                                    val queue = (0 until player.mediaItemCount).map { player.getMediaItemAt(it) } + items
                                    result.set(MediaSession.MediaItemsWithStartPosition(queue, player.currentMediaItemIndex, player.currentPosition))
                                }
                                what == "shuffle" -> {
                                    val shuffled = items.shuffled()
                                    grantToAll(shuffled.take(6))
                                    result.set(MediaSession.MediaItemsWithStartPosition(shuffled, 0, 0))
                                }
                                else -> {
                                    grantToAll(items.take(6))
                                    result.set(MediaSession.MediaItemsWithStartPosition(items, 0, 0))
                                }
                            }
                        } catch (e: Exception) {
                            result.setException(e)
                        }
                    }
                } catch (e: Exception) {
                    result.setException(e)
                }
            }
            return result
        }
    }
}

/**
 * The library as lists of media items for Android Auto and the session. IDs:
 * `root`, `artists`, `albums`, `genres`, `songs`, `artist:<key>`, `album:<key>`, `genre:<key>`, and playable
 * `play:<list>:<list key>:<song id>` (the song and the list it was chosen from), or `track:<song id>`.
 */
object Browse {
    /** Cover sizes for the car and the phone's media controls: the phone draws the car's screen, so these cost the phone,
     *  never the car. Now Playing fills about 550 px of a 1080p screen and more on 1920x1200 and larger ones; album and
     *  artist tiles reach about 400 px there; song rows show a small square. */
    const val PLAYING_ART = 800
    const val TILE_ART = 512
    const val ROW_ART = 192
    const val ROOT = "root"
    const val RECENT = "recent"
    const val MORE = "more"

    /** Every library tab, in the order the car shows them when it has room for all of them. */
    val ALL_TABS = listOf("artists", "albums", "folders", "playlists", "genres", "songs")

    /** The root's ID for a car that shows [limit] root items: plain `root` when every tab fits. */
    fun rootId(limit: Int): String = if (limit >= ALL_TABS.size) ROOT else "$ROOT:$limit"

    /**
     * The tabs at the root for a car that shows [limit] root items, and the ones moved under "More". Android Auto may drop
     * root items past its limit (4 unless the car says otherwise), so Artists, Albums and Playlists stay on top and Folders,
     * Genres and Songs (with Shuffle all) move one step down instead of disappearing.
     */
    fun rootLayout(limit: Int): Pair<List<String>, List<String>> {
        if (limit >= ALL_TABS.size) return ALL_TABS to emptyList()
        if (limit <= 1) return listOf(MORE) to ALL_TABS
        val top = listOf("artists", "albums", "playlists").take(limit - 1)
        return (top + MORE) to ALL_TABS.filterNot { it in top }
    }

    private fun tab(context: Context, id: String, limit: Int = ALL_TABS.size): MediaItem? = when (id) {
        "artists" -> folder("artists", context.getString(R.string.tab_artists), art = iconUri(context, R.drawable.ic_auto_artists), type = MediaMetadata.MEDIA_TYPE_FOLDER_ARTISTS)
        "albums" -> folder("albums", context.getString(R.string.tab_albums), art = iconUri(context, R.drawable.ic_auto_albums), extras = grid(), type = MediaMetadata.MEDIA_TYPE_FOLDER_ALBUMS)
        "folders" -> folder("folders", context.getString(R.string.tab_folders), art = iconUri(context, R.drawable.ic_auto_folders), type = MediaMetadata.MEDIA_TYPE_FOLDER_MIXED)
        "playlists" -> folder("playlists", context.getString(R.string.tab_playlists), art = iconUri(context, R.drawable.ic_auto_playlists), type = MediaMetadata.MEDIA_TYPE_FOLDER_PLAYLISTS)
        "genres" -> folder("genres", context.getString(R.string.tab_genres), art = iconUri(context, R.drawable.ic_auto_genres), type = MediaMetadata.MEDIA_TYPE_FOLDER_GENRES)
        "songs" -> folder("songs", context.getString(R.string.tab_songs), art = iconUri(context, R.drawable.ic_auto_songs), type = MediaMetadata.MEDIA_TYPE_FOLDER_MIXED)
        MORE -> folder("$MORE:$limit", context.getString(R.string.tab_more), art = iconUri(context, R.drawable.ic_auto_folders), type = MediaMetadata.MEDIA_TYPE_FOLDER_MIXED)
        else -> null
    }

    private fun enc(text: String): String = Uri.encode(text)
    private fun dec(text: String): String = Uri.decode(text)

    private fun iconUri(context: Context, drawableRes: Int): Uri =
        Uri.Builder()
            .scheme(ContentResolver.SCHEME_ANDROID_RESOURCE)
            .authority(context.packageName)
            .appendPath(context.resources.getResourceTypeName(drawableRes))
            .appendPath(context.resources.getResourceEntryName(drawableRes))
            .build()

    fun folder(id: String, title: String, subtitle: String? = null, art: Uri? = null, extras: Bundle? = null, type: Int = MediaMetadata.MEDIA_TYPE_FOLDER_MIXED): MediaItem =
        MediaItem.Builder()
            .setMediaId(id)
            .setMediaMetadata(
                MediaMetadata.Builder()
                    .setTitle(title)
                    .setSubtitle(subtitle)
                    .setArtworkUri(art)
                    .setIsBrowsable(true)
                    .setIsPlayable(false)
                    .setMediaType(type)
                    .setExtras(extras)
                    .build(),
            )
            .build()

    private fun grid() = Bundle().apply { putInt(MediaConstants.EXTRAS_KEY_CONTENT_STYLE_BROWSABLE, MediaConstants.EXTRAS_VALUE_CONTENT_STYLE_GRID_ITEM) }

    fun playable(context: Context, track: Track, list: String = "track", listKey: String = "", art: Int = PLAYING_ART): MediaItem {
        val id = if (list == "track") "track:${track.id}" else "play:$list:${enc(listKey)}:${track.id}"
        return MediaItem.Builder()
            .setMediaId(id)
            .setUri(track.uri)
            .setMediaMetadata(
                MediaMetadata.Builder()
                    .setTitle(track.title)
                    .setArtist(track.artist ?: track.albumArtist)
                    .setAlbumTitle(track.album)
                    .setAlbumArtist(track.albumArtist)
                    .setGenre(track.genre)
                    .setRecordingYear(track.year)
                    .setTrackNumber(track.trackNumber)
                    .setDiscNumber(track.disc)
                    .setDurationMs(track.durationMs)
                    .setArtworkUri(ArtProvider.uri(track.id, art))
                    .setIsBrowsable(false)
                    .setIsPlayable(true)
                    .setMediaType(MediaMetadata.MEDIA_TYPE_MUSIC)
                    .build(),
            )
            .build()
    }

    private fun albumItem(album: Album): MediaItem =
        folder("album:${enc(album.key)}", album.title, listOfNotNull(album.artist, album.year?.toString()).joinToString(" · "), ArtProvider.uri(album.tracks.first().id, TILE_ART), type = MediaMetadata.MEDIA_TYPE_ALBUM)

    private fun folderSubtitle(entry: FolderEntry): String {
        val parts = ArrayList<String>(2)
        if (entry.childFolderCount > 0) parts += "${entry.childFolderCount} folder${if (entry.childFolderCount == 1) "" else "s"}"
        parts += "${entry.trackCount} song${if (entry.trackCount == 1) "" else "s"}"
        return parts.joinToString(" · ")
    }

    private fun folderChildren(context: Context, library: Library, dir: String): List<MediaItem> {
        val subs = library.folders.subfolders(dir)
        val direct = library.folders.directSongs(dir)
        val all = library.folders.allSongsUnder(dir)
        val out = ArrayList<MediaItem>()
        if (all.isNotEmpty() && (dir != library.folders.rootPath || direct.isNotEmpty())) {
            out.addAll(actions("folder", dir, all.size))
        }
        for (sub in subs) {
            out.add(
                folder(
                    "folder:${enc(sub.path)}",
                    sub.name,
                    folderSubtitle(sub),
                    sub.firstTrackId?.let { ArtProvider.uri(it, TILE_ART) } ?: iconUri(context, R.drawable.ic_auto_folders),
                    type = MediaMetadata.MEDIA_TYPE_FOLDER_MIXED,
                ),
            )
        }
        for (track in direct) {
            out.add(playable(context, track, "folder", dir, ROW_ART))
        }
        return out
    }

    fun children(context: Context, library: Library, parentId: String): List<MediaItem>? {
        val (kind, key) = parentId.split(':', limit = 2).let { it[0] to it.getOrNull(1)?.let(::dec) }
        return when (kind) {
            ROOT -> {
                val limit = key?.toIntOrNull() ?: ALL_TABS.size
                rootLayout(limit).first.mapNotNull { tab(context, it, limit) }
            }
            MORE -> rootLayout(key?.toIntOrNull() ?: 4).second.mapNotNull { tab(context, it) }
            RECENT -> {
                val restored = Resume.load(context, library)
                val current = restored?.items?.getOrNull(restored.index)
                if (current != null) listOf(current)
                else Playlists.smartTracks(context, library, Playlists.SmartKind.RECENT.id).orEmpty().take(1).map { playable(context, it) }
            }
            "artists" -> library.artists.map { artist ->
                folder("artist:${enc(artist.key)}", artist.name, "${artist.albums.size} album${if (artist.albums.size == 1) "" else "s"}", ArtProvider.uri(artist.tracks.first().id, TILE_ART), grid(), MediaMetadata.MEDIA_TYPE_ARTIST)
            }
            "albums" -> library.albums.map(::albumItem)
            "folders" -> folderChildren(context, library, library.folders.rootPath)
            "folder" -> folderChildren(context, library, key ?: library.folders.rootPath)
            "genres" -> library.genres.map { genre ->
                folder("genre:${enc(genre.key)}", genre.name, "${genre.albums.size} album${if (genre.albums.size == 1) "" else "s"}", ArtProvider.uri(genre.tracks.first().id, TILE_ART), grid(), MediaMetadata.MEDIA_TYPE_GENRE)
            }
            "songs" -> if (library.songs.isEmpty()) emptyList() else listOf(
                shuffleAll(context, library),
            ) + library.songs.map { playable(context, it, "songs", art = ROW_ART) }
            "favorites" -> favoriteSongs(context, library).let { songs ->
                if (songs.isEmpty()) emptyList() else actions("favorites", "all", songs.size) + songs.map { playable(context, it, "favorites", art = ROW_ART) }
            }
            "playlists" -> {
                val favCount = favoriteSongs(context, library).size
                val fav = listOf(folder("favorites", "Favorites", "$favCount song${if (favCount == 1) "" else "s"}", type = MediaMetadata.MEDIA_TYPE_PLAYLIST))
                val smart = Playlists.SmartKind.entries.map { smartKind ->
                    val count = Playlists.smartTracks(context, library, smartKind.id)?.size ?: 0
                    folder("smart:${enc(smartKind.id)}", smartKind.title, "$count songs", type = MediaMetadata.MEDIA_TYPE_PLAYLIST)
                }
                val user = Playlists.all(context).map { p ->
                    val songs = Playlists.resolve(p, library)
                    val art = songs.firstOrNull()?.let { ArtProvider.uri(it.id, TILE_ART) }
                    folder("playlist:${enc(p.id)}", p.name, "${songs.size} songs", art, type = MediaMetadata.MEDIA_TYPE_PLAYLIST)
                }
                fav + smart + user
            }
            "playlist" -> key?.let { id -> Playlists.byId(context, id) }?.let { p ->
                val songs = Playlists.resolve(p, library)
                if (songs.isEmpty()) emptyList() else actions("playlist", key, songs.size) + songs.map { playable(context, it, "playlist", key, ROW_ART) }
            }
            "smart" -> key?.let { id -> Playlists.smartTracks(context, library, id) }?.let { songs ->
                if (songs.isEmpty()) emptyList() else actions("smart", key, songs.size) + songs.map { playable(context, it, "smart", key, ROW_ART) }
            }
            "artist" -> library.artistsByKey[key]?.let { actions("artist", key!!, it.tracks.size) + it.albums.map(::albumItem) }
            "album" -> library.albumsByKey[key]?.let { actions("album", key!!, it.tracks.size) + it.tracks.map { t -> playable(context, t, "album", key, ROW_ART) } }
            "genre" -> library.genresByKey[key]?.let { actions("genre", key!!, it.tracks.size) + it.albums.map(::albumItem) }
            else -> null
        }
    }

    /** Queue choices at the top of an artist, album or genre in the car: replace the queue, shuffle it, or add to its end. */
    private fun actions(list: String, key: String, count: Int): List<MediaItem> =
        listOf("play" to "Play all", "shuffle" to "Shuffle all", "add" to "Add all to queue").map { (what, title) ->
            MediaItem.Builder()
                .setMediaId("act:$what:$list:${enc(key)}")
                .setMediaMetadata(
                    MediaMetadata.Builder()
                        .setTitle(title)
                        .setSubtitle("$count songs")
                        .setIsBrowsable(false)
                        .setIsPlayable(true)
                        .setMediaType(MediaMetadata.MEDIA_TYPE_PLAYLIST)
                        .build(),
                )
                .build()
        }

    /** A queue choice from [actions]: what to do ("play", "shuffle", "add") and the songs it covers. */
    fun action(context: Context, library: Library, mediaId: String): Pair<String, List<Track>>? {
        if (!mediaId.startsWith("act:")) return null
        val parts = mediaId.split(':')
        if (parts.size != 4) return null
        val key = dec(parts[3])
        val tracks = when (parts[2]) {
            "album" -> library.albumsByKey[key]?.tracks
            "artist" -> library.artistsByKey[key]?.tracks
            "genre" -> library.genresByKey[key]?.tracks
            "folder" -> library.folders.allSongsUnder(key)
            "favorites" -> favoriteSongs(context, library)
            "playlist" -> Playlists.byId(context, key)?.let { Playlists.resolve(it, library) }
            "smart" -> Playlists.smartTracks(context, library, key)
            else -> null
        } ?: return null
        return parts[1] to tracks
    }

    private fun favoriteSongs(context: Context, library: Library): List<Track> {
        val ids = Favorites.all(context)
        return library.songs.filter { it.id.toString() in ids }
    }

    private fun shuffleAll(context: Context, library: Library): MediaItem =
        MediaItem.Builder()
            .setMediaId("shuffle:all")
            .setMediaMetadata(
                MediaMetadata.Builder()
                    .setTitle(context.getString(R.string.shuffle_all))
                    .setSubtitle("${library.songs.size} songs")
                    .setIsBrowsable(false)
                    .setIsPlayable(true)
                    .setMediaType(MediaMetadata.MEDIA_TYPE_PLAYLIST)
                    .build(),
            )
            .build()

    fun item(context: Context, library: Library, mediaId: String): MediaItem? {
        resolve(context, library, mediaId)?.let { return it }
        val (kind, key) = mediaId.split(':', limit = 2).let { it[0] to it.getOrNull(1)?.let(::dec) }
        return when (kind) {
            "act" -> {
                val parts = mediaId.split(':')
                if (parts.size == 4) children(context, library, "${parts[2]}:${parts[3]}")?.firstOrNull { it.mediaId == mediaId } else null
            }
            "favorites" -> folder("favorites", "Favorites", type = MediaMetadata.MEDIA_TYPE_PLAYLIST)
            "folder" -> key?.let { folder(mediaId, library.folders.nameOf(it), type = MediaMetadata.MEDIA_TYPE_FOLDER_MIXED) }
            "playlist" -> key?.let { Playlists.byId(context, it) }?.let { folder(mediaId, it.name, type = MediaMetadata.MEDIA_TYPE_PLAYLIST) }
            "smart" -> Playlists.SmartKind.entries.firstOrNull { it.id == key }?.let { folder(mediaId, it.title, type = MediaMetadata.MEDIA_TYPE_PLAYLIST) }
            RECENT -> folder(RECENT, "Recent", type = MediaMetadata.MEDIA_TYPE_FOLDER_MIXED)
            ROOT -> folder(mediaId, context.getString(R.string.app_name), type = MediaMetadata.MEDIA_TYPE_FOLDER_MIXED)
            MORE -> tab(context, MORE, key?.toIntOrNull() ?: 4)
            "artists", "albums", "folders", "playlists", "genres", "songs" -> tab(context, kind)
            "album" -> library.albumsByKey[key]?.let(::albumItem)
            "artist" -> library.artistsByKey[key]?.let { folder(mediaId, it.name, type = MediaMetadata.MEDIA_TYPE_ARTIST) }
            "genre" -> library.genresByKey[key]?.let { folder(mediaId, it.name, type = MediaMetadata.MEDIA_TYPE_GENRE) }
            else -> null
        }
    }

    /** One playable song from its ID. */
    fun resolve(context: Context, library: Library, mediaId: String): MediaItem? {
        val trackId = when {
            mediaId.startsWith("track:") -> mediaId.removePrefix("track:").toLongOrNull()
            mediaId.startsWith("play:") -> mediaId.substringAfterLast(':').toLongOrNull()
            else -> null
        } ?: return null
        val track = library.byId[trackId] ?: return null
        return playable(context, track)
    }

    /** A song chosen from a list becomes that whole list, starting at the song; "Shuffle all" every song, shuffled. */
    fun expand(context: Context, library: Library, mediaId: String): Pair<List<MediaItem>, Int>? {
        if (mediaId == "shuffle:all") {
            val songs = library.songs.shuffled()
            return songs.map { playable(context, it) } to 0
        }
        if (!mediaId.startsWith("play:")) return null
        val parts = mediaId.split(':')
        if (parts.size != 4) return null
        val list = parts[1]
        val key = dec(parts[2])
        val trackId = parts[3].toLongOrNull() ?: return null
        val tracks = when (list) {
            "album" -> library.albumsByKey[key]?.tracks
            "artist" -> library.artistsByKey[key]?.tracks
            "genre" -> library.genresByKey[key]?.tracks
            "folder" -> library.folders.directSongs(key).ifEmpty { library.folders.allSongsUnder(key) }
            "songs" -> library.songs
            "favorites" -> favoriteSongs(context, library)
            "playlist" -> Playlists.byId(context, key)?.let { Playlists.resolve(it, library) }
            "smart" -> Playlists.smartTracks(context, library, key)
            "search" -> library.search(key)
            else -> null
        } ?: return null
        val index = tracks.indexOfFirst { it.id == trackId }.coerceAtLeast(0)
        return tracks.map { playable(context, it) } to index
    }
}

/** The queue and place, kept between runs (song IDs only). */
object Resume {
    private const val PREFS = "resume"

    data class State(val items: List<MediaItem>, val index: Int, val positionMs: Long, val shuffle: Boolean, val repeat: Int)

    fun save(context: Context, player: Player) {
        val ids = (0 until player.mediaItemCount).mapNotNull { i -> Browse.idOf(player.getMediaItemAt(i).mediaId) }
        context.getSharedPreferences(Profiles.file(context, PREFS), Context.MODE_PRIVATE).edit()
            .putString("ids", ids.joinToString(","))
            .putInt("index", player.currentMediaItemIndex)
            .putLong("position", player.currentPosition.coerceAtLeast(0))
            .putBoolean("shuffle", player.shuffleModeEnabled)
            .putInt("repeat", player.repeatMode)
            .apply()
    }

    /** The queue remembered for a profile (the current one unless said). */
    fun load(context: Context, library: Library, profile: String = Profiles.current(context), adopted: String? = null): State? {
        val file = if (adopted != null && profile.equals(adopted, ignoreCase = true)) PREFS else Profiles.file(context, PREFS, profile)
        val prefs = context.getSharedPreferences(file, Context.MODE_PRIVATE)
        val ids = prefs.getString("ids", "").orEmpty().split(',').mapNotNull { it.toLongOrNull() }
        val items = ids.mapNotNull { library.byId[it] }.map { Browse.playable(context, it) }
        if (items.isEmpty()) return null
        return State(items, prefs.getInt("index", 0).coerceIn(0, items.size - 1), prefs.getLong("position", 0), prefs.getBoolean("shuffle", false), prefs.getInt("repeat", Player.REPEAT_MODE_OFF))
    }
}

/** The song ID inside any playable media ID. */
fun Browse.idOf(mediaId: String): Long? = when {
    mediaId.startsWith("track:") -> mediaId.removePrefix("track:").toLongOrNull()
    mediaId.startsWith("play:") -> mediaId.substringAfterLast(':').toLongOrNull()
    else -> null
}
