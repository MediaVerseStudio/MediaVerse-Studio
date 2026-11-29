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
        assertEquals(13, CastVolume.afterKey(0.08, 20, 10_000, 1))
        assertEquals(75, CastVolume.afterKey(0.80, 20, 10_000, -1))
    }

    @Test
    fun quickPressesAddUp() {
        assertEquals(23, CastVolume.afterKey(0.08, 18, 200, 1))
    }

    @Test
    fun theLevelStaysInRange() {
        assertEquals(0, CastVolume.afterKey(0.02, 0, 10_000, -1))
        assertEquals(100, CastVolume.afterKey(0.98, 0, 10_000, 1))
        assertNull(CastVolume.afterKey(0.5, 50, 10_000, 0))
    }
}
