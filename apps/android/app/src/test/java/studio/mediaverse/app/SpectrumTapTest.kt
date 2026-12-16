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

    @Test
    fun consumedPcmSlicesCarryAccurateSpeakerDelay() {
        val rate = 44_100
        val frames = rate / 5 // 200 ms of stereo 16-bit 80 Hz bass
        val buf = java.nio.ByteBuffer.allocate(frames * 4).order(java.nio.ByteOrder.LITTLE_ENDIAN)
        for (i in 0 until frames) {
            val s = (0.6 * sin(2.0 * PI * 80.0 * i / rate) * 32767.0).toInt().coerceIn(-32768, 32767).toShort()
            buf.putShort(s)
            buf.putShort(s)
        }
        buf.flip()

        val batches = mutableListOf<Triple<Long, Int, IntArray>>()
        var resets = 0
        SpectrumTap.configureStream(rate, 2, androidx.media3.common.C.ENCODING_PCM_16BIT)
        SpectrumTap.active = true
        SpectrumTap.envelopeListener = { delayMs, stepMs, levels -> batches.add(Triple(delayMs, stepMs, levels)) }
        SpectrumTap.resetListener = { resets++ }
        try {
            // Presentation is 350 ms ahead of the speaker playhead.
            SpectrumTap.onConsumedPcm(buf, 1_350_000L, 1_000_000L)
            assertTrue("should emit timestamped envelope batches", batches.isNotEmpty())
            assertEquals(350L, batches.first().first)
            assertEquals(SpectrumTap.SLICE_MS, batches.first().second)
            assertTrue("80 Hz bass should produce strong glow energy", batches.first().third.max() > 170)

            SpectrumTap.onStreamReset()
            assertEquals(1, resets)
        } finally {
            SpectrumTap.active = false
            SpectrumTap.envelopeListener = null
            SpectrumTap.resetListener = null
        }
    }
}
