package studio.mediaverse.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class CastVolumeTest {
    @Test
    fun nothingIsSentWhileTheLevelIsUnknown() {
        assertNull(CastVolume.afterKey(null, 20, 10_000, 1))
        assertNull(CastVolume.afterKey(null, 20, 0, -1))
    }

    @Test
    fun aFirstPressStepsFromTheDevicesOwnLevel() {
        assertEquals(9, CastVolume.afterKey(0.08, 20, 10_000, 1))
        assertEquals(79, CastVolume.afterKey(0.80, 20, 10_000, -1))
    }

    @Test
    fun quickPressesAddUp() {
        assertEquals(19, CastVolume.afterKey(0.08, 18, 200, 1))
    }

    @Test
    fun aNewCastStartsAtTwentyPercentAtMostOrLowerAsLastTime() {
        assertEquals(0.2, CastVolume.startLimit(null), 0.0001)
        assertEquals(0.2, CastVolume.startLimit(0.5), 0.0001)
        assertEquals(0.08, CastVolume.startLimit(0.08), 0.0001)
        assertEquals(0.2, CastVolume.startLimit(0.0), 0.0001)
    }

    @Test
    fun theLevelStaysInRange() {
        assertEquals(0, CastVolume.afterKey(0.0, 0, 10_000, -1))
        assertEquals(100, CastVolume.afterKey(1.0, 0, 10_000, 1))
        assertNull(CastVolume.afterKey(0.5, 50, 10_000, 0))
    }
}
