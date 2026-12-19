package studio.mediaverse.app

import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import java.lang.reflect.Proxy
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class BadSongsTest {
    /** A stand-in player that keeps the few things [BadSongs] reads and changes. Like ExoPlayer, an error leaves it idle until prepare(). */
    private class Fake(val songs: Int, val onChange: (Int) -> Unit) {
        var index = 0
        var position = 0L
        var playing = true
        var idle = false
        var repeat = Player.REPEAT_MODE_OFF
        val player = Proxy.newProxyInstance(Player::class.java.classLoader, arrayOf(Player::class.java)) { _, method, args ->
            when (method.name) {
                "getPlayWhenReady" -> playing
                "getCurrentMediaItem" -> item(index)
                "getMediaItemAt" -> item(args[0] as Int)
                "getMediaItemCount" -> songs
                "getCurrentMediaItemIndex" -> index
                "getCurrentPosition" -> position
                "getRepeatMode" -> repeat
                "getNextMediaItemIndex" -> if (index + 1 < songs) index + 1 else if (repeat == Player.REPEAT_MODE_ALL) 0 else C.INDEX_UNSET
                "seekTo" -> {
                    val changed = index != args[0] as Int
                    index = args[0] as Int
                    position = args[1] as Long
                    if (changed) onChange(Player.MEDIA_ITEM_TRANSITION_REASON_SEEK)
                    null
                }
                "prepare" -> { idle = false; null }
                "pause" -> { playing = false; null }
                else -> error("not expected: ${method.name}")
            }
        } as Player

        private fun item(i: Int) = MediaItem.Builder().setMediaId("track:$i").build()
    }

    private val told = ArrayList<String>()
    private val bad = BadSongs { told.add(it) }

    private fun fake(songs: Int) = Fake(songs) { bad.songChanged(it) }

    private fun Fake.fail(code: Int = PlaybackException.ERROR_CODE_PARSING_CONTAINER_MALFORMED) {
        idle = true
        bad.failed(player, PlaybackException("test", null, code))
    }

    @Test
    fun aBadSongIsSkippedAndTheMusicGoesOn() {
        val fake = fake(10)
        fake.fail()
        assertEquals(1, fake.index)
        assertTrue(fake.playing)
        assertFalse(fake.idle)
        assertEquals(1, told.size)
    }

    @Test
    fun severalInARowStopWhereTheTroubleBegan() {
        val fake = fake(10).apply { index = 2; position = 3_000 }
        repeat(BadSongs.STOP_AFTER) { fake.fail() }
        assertEquals(2, fake.index)
        assertEquals(3_000L, fake.position)
        assertFalse(fake.playing)
        assertTrue("it must not load the failing song again by itself", fake.idle)
    }

    @Test
    fun aSongThatPlayedStartsTheCountAgain() {
        val fake = fake(40)
        repeat(6) {
            repeat(BadSongs.STOP_AFTER - 1) { fake.fail() }
            bad.songChanged(Player.MEDIA_ITEM_TRANSITION_REASON_AUTO)
        }
        assertEquals(24, fake.index)
        assertTrue(fake.playing)
        repeat(10) { fake.position = 60_000; fake.fail() }
        assertEquals("each was heard for a while first", 34, fake.index)
    }

    @Test
    fun aShortQueueOnRepeatDoesNotGoRoundForEver() {
        val fake = fake(2).apply { repeat = Player.REPEAT_MODE_ALL }
        fake.fail()
        fake.fail()
        assertFalse(fake.playing)
        val one = fake(1).apply { repeat = Player.REPEAT_MODE_ALL }
        one.fail()
        assertFalse(one.playing)
    }

    @Test
    fun theLastSongAndARepeatedSongStop() {
        val last = fake(3).apply { index = 2 }
        last.fail()
        assertEquals(2, last.index)
        assertFalse(last.playing)
        val again = fake(3).apply { repeat = Player.REPEAT_MODE_ONE }
        again.fail()
        assertEquals(0, again.index)
        assertFalse(again.playing)
    }

    @Test
    fun soundOutputTroubleIsTriedOnceMoreAndThenStopsWhereItBegan() {
        val fake = fake(10).apply { position = 2_000 }
        fake.fail(PlaybackException.ERROR_CODE_AUDIO_TRACK_WRITE_FAILED)
        assertEquals(0, fake.index)
        assertFalse(fake.idle)
        assertTrue(told.isEmpty())
        repeat(BadSongs.STOP_AFTER) { fake.fail(PlaybackException.ERROR_CODE_AUDIO_TRACK_INIT_FAILED) }
        assertEquals(0, fake.index)
        assertEquals(2_000L, fake.position)
        assertFalse(fake.playing)
    }

    @Test
    fun soundOutputTroublePastFiveSecondsDoesNotRetryForever() {
        val fake = fake(10).apply { position = 30_000 }
        fake.fail(PlaybackException.ERROR_CODE_AUDIO_TRACK_WRITE_FAILED)
        assertEquals(0, fake.index)
        assertFalse(fake.idle)
        assertTrue(told.isEmpty())
        // Failing again at the same position must NOT reset soundRetried and loop forever.
        repeat(BadSongs.STOP_AFTER) { fake.fail(PlaybackException.ERROR_CODE_AUDIO_TRACK_INIT_FAILED) }
        assertEquals(0, fake.index)
        assertEquals(30_000L, fake.position)
        assertFalse(fake.playing)
    }

    @Test
    fun soundOutputRetryThatPlaysOnAllowsAnotherRetryLater() {
        val fake = fake(10).apply { position = 10_000 }
        fake.fail(PlaybackException.ERROR_CODE_AUDIO_TRACK_WRITE_FAILED)
        assertEquals(0, fake.index)
        assertFalse(fake.idle)
        // Playback recovered and progressed past HEARD_MS; a later output glitch gets one retry again.
        fake.position = 20_000
        fake.fail(PlaybackException.ERROR_CODE_AUDIO_TRACK_WRITE_FAILED)
        assertEquals(0, fake.index)
        assertFalse(fake.idle)
        assertTrue(told.isEmpty())
    }

    @Test
    fun aSongThePersonChoseStartsTheCountAgain() {
        val fake = fake(40)
        repeat(5) {
            repeat(BadSongs.STOP_AFTER - 1) { fake.fail() }
            fake.player.seekTo(fake.index + 1, 0)
        }
        assertEquals(25, fake.index)
        assertTrue(fake.playing)
    }

    @Test
    fun nothingHappensWhilePaused() {
        val fake = fake(10).apply { playing = false }
        fake.fail()
        assertEquals(0, fake.index)
        assertTrue(told.isEmpty())
    }
}
