package studio.mediaverse.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.PI
import kotlin.math.sin

class SpectrumTapTest {
    @Test
    fun lowToneLightsLowBandAndHighToneLightsHighBand() {
        val rate = 44_100
        fun tone(hz: Double) = FloatArray(1024) { i -> (0.5 * sin(2.0 * PI * hz * i / rate)).toFloat() }

        val low = SpectrumTap.computeBands(tone(100.0), rate)
        val high = SpectrumTap.computeBands(tone(5_000.0), rate)
        assertEquals(SpectrumTap.BANDS, low.size)
        assertEquals(SpectrumTap.BANDS, high.size)

        val lowPeak = low.indices.maxByOrNull { low[it] }!!
        val highPeak = high.indices.maxByOrNull { high[it] }!!
        assertTrue("100 Hz peak band $lowPeak should be low", lowPeak < SpectrumTap.BANDS * 0.25)
        assertTrue("5 kHz peak band $highPeak should be high", highPeak > SpectrumTap.BANDS * 0.70)
        assertTrue("peak magnitude should be significant", low[lowPeak] > 180)
    }

    @Test
    fun silenceProducesAllZeroBands() {
        val silence = SpectrumTap.computeBands(FloatArray(1024), 44_100)
        assertTrue(silence.all { it == 0 })
    }
}
