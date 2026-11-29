package studio.mediaverse.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class CastVolumeTest {
    private var now = 10_000L
    private val volume = VolumeState { now }
    private fun percent() = Math.round(volume.level()!! * 100).toInt()

    @Test
    fun nothingIsSentWhileTheLevelIsUnknown() {
        assertNull(volume.press(1))
        assertNull(volume.press(-1))
        assertNull(volume.takeToSend())
        assertNull(volume.level())
    }

    @Test
    fun keysStepByOneFromTheDevicesOwnLevelAndStayInRange() {
        assertTrue(volume.heard(0.08))
        volume.press(1)
        assertEquals(9, percent())
        volume.choose(1.0)
        volume.press(1)
        assertEquals(100, percent())
        volume.choose(0.0)
        volume.press(-1)
        assertEquals(0, percent())
        assertNull(volume.press(0))
    }

    @Test
    fun oldReadingsDoNotMoveTheLevelWhileItIsBeingChanged() {
        // The owner's test on a TV (2026-11-28): taps going down, each answered late, with old levels heard in between.
        volume.heard(0.27)
        var expected = 27
        var onDevice = 27
        repeat(12) { tap ->
            volume.press(-1)
            expected -= 1
            assertEquals(expected, percent())
            val old = onDevice
            val sent = volume.takeToSend()!!
            now += 600
            assertFalse(volume.heard(old / 100.0)) // read while the change was on its way
            onDevice = Math.round(sent * 100).toInt()
            volume.answered(true)
            now += if (tap % 3 == 0) 1900 else 200 // some taps come slowly
            assertFalse(volume.heard(old / 100.0)) // an old answer arriving late
            assertEquals(expected, percent())
        }
        assertEquals(expected, onDevice)
    }

    @Test
    fun pressesMadeWhileOneIsOnItsWayAreSentAsOne() {
        volume.heard(0.30)
        volume.press(-1)
        assertEquals(0.29, volume.takeToSend()!!, 0.0001)
        repeat(3) { volume.press(-1) }
        assertFalse(volume.heard(0.29))
        volume.answered(true)
        assertFalse(volume.heard(0.29)) // one is still waiting
        assertEquals(0.26, volume.takeToSend()!!, 0.0001)
        assertNull(volume.takeToSend())
    }

    @Test
    fun theDeviceIsBelievedAgainOnceThingsHaveSettled() {
        volume.heard(0.30)
        volume.press(-1)
        volume.takeToSend()
        volume.answered(true)
        now += CastVolume.HOLD_MS
        assertTrue(volume.heard(0.12)) // changed with the TV's own remote
        assertEquals(12, percent())
    }

    @Test
    fun aRefusedChangeLetsTheDeviceCorrectTheLevelAtOnce() {
        volume.heard(0.30)
        volume.press(1)
        volume.takeToSend()
        volume.answered(false)
        assertTrue(volume.heard(0.30))
        assertEquals(30, percent())
    }

    @Test
    fun aNewCastStartsAtTwentyPercentAtMostOrLowerAsLastTime() {
        assertEquals(0.2, CastVolume.startLimit(null), 0.0001)
        assertEquals(0.2, CastVolume.startLimit(0.5), 0.0001)
        assertEquals(0.08, CastVolume.startLimit(0.08), 0.0001)
        assertEquals(0.2, CastVolume.startLimit(0.0), 0.0001)
    }
}
