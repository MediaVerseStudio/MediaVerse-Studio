package studio.mediaverse.app

import androidx.media3.common.C
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player

/**
 * What the player does when a song cannot be played (a damaged file, a kind the phone cannot read, a file that is gone). ExoPlayer stops at the first error and
 * waits; the music should go on, in the car above all. The song is skipped, but after [STOP_AFTER] in a row the cause is more likely the storage or the sound
 * output than the songs, so it stops and goes back to where the trouble began. The desktop program (bad-songs.ts) and the TV app keep the same rule.
 *
 * Everything runs on the player's thread.
 */
class BadSongs(private val tell: (String) -> Unit) {
    private var failures = 0
    private var firstId: String? = null
    private var firstIndex = 0
    private var firstPosition = 0L
    private var soundRetried = false
    private var retriedId: String? = null
    private var retriedPosition = 0L
    private var skipping = false

    /** A song ended by itself, or the person chose one: earlier failures no longer count. */
    fun reset() {
        failures = 0
        firstId = null
        soundRetried = false
        retriedId = null
        retriedPosition = 0L
    }

    /** The player moved to another song ([reason] is Media3's). Only a skip of ours, which is a seek, leaves the count as it is. */
    fun songChanged(reason: Int) {
        val ours = skipping && reason == Player.MEDIA_ITEM_TRANSITION_REASON_SEEK
        skipping = false
        if (!ours) reset()
    }

    fun failed(player: Player, error: PlaybackException) {
        // Nothing was to be heard (the queue brought back at the start, paused): Play tries again, and then it counts.
        if (!player.playWhenReady) return
        val item = player.currentMediaItem ?: return
        val position = player.currentPosition.coerceAtLeast(0)
        // A sound-output retry re-prepares in place without seeking, so position stays >= HEARD_MS if it immediately fails again.
        // Only treat the song as having played cleanly if we were not retrying this song or playback advanced past the retry point.
        val progressed = !soundRetried || retriedId != item.mediaId || position >= retriedPosition + HEARD_MS
        if (position >= HEARD_MS && progressed) reset()
        if (isSoundOutput(error) && !soundRetried) {
            // More likely the sound output than the song (headphones or the car going away at a bad moment): opened once more, where it was. If that fails too it
            // may still be the song (a sample rate the phone refuses), so it is skipped like any other; with the output really gone that soon stops, back here.
            soundRetried = true
            retriedId = item.mediaId
            retriedPosition = position
            player.prepare()
            return
        }
        val title = item.mediaMetadata.title?.toString()?.takeIf { it.isNotBlank() } ?: "this song"
        failures += 1
        if (firstId == null) {
            firstId = item.mediaId
            firstIndex = player.currentMediaItemIndex
            firstPosition = position
        }
        val many = failures > 1 && failures >= minOf(STOP_AFTER, player.mediaItemCount)
        val next = player.nextMediaItemIndex
        val follows = player.repeatMode != Player.REPEAT_MODE_ONE && next != C.INDEX_UNSET && next != player.currentMediaItemIndex
        when {
            many -> {
                val index = firstIndex
                val place = firstPosition
                val same = index < player.mediaItemCount && player.getMediaItemAt(index).mediaId == firstId
                reset()
                player.pause()
                if (same) player.seekTo(index, place)
                tell("Stopped: these songs can't be played.")
            }
            !follows -> {
                reset()
                player.pause()
                tell("Could not be played: $title")
            }
            else -> {
                tell("Skipped, could not be played: $title") // Android cuts a message off after two lines, so a long title comes last
                skipping = true
                player.seekTo(next, 0)
                player.prepare() // an error leaves the player idle; playWhenReady is still on, so the music goes on
            }
        }
    }

    companion object {
        const val STOP_AFTER = 5

        /** A song heard for this long worked well enough: its failure starts a new count. */
        const val HEARD_MS = 5_000L

        /** Media3's 5xxx codes: the phone's sound output could not be opened or written to. */
        fun isSoundOutput(error: PlaybackException): Boolean = error.errorCode in 5000..5999
    }
}
