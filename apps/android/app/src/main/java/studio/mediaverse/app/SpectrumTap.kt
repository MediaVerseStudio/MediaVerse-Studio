package studio.mediaverse.app

import androidx.media3.common.C
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.audio.TeeAudioProcessor
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.ln
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Computes 38 log-spaced frequency bands (40 Hz to 10 kHz, 0..255) from ExoPlayer's live PCM output
 * without re-reading or decoding the file in WebView, and with no RECORD_AUDIO permission.
 * Does zero work unless [active] is true (Now Playing screen open on the phone).
 */
@UnstableApi
object SpectrumTap : TeeAudioProcessor.AudioBufferSink {
    const val BANDS = 38
    private const val FFT_SIZE = 1024
    private const val LOW_HZ = 40.0
    private const val HIGH_HZ = 10_000.0
    private const val EMIT_INTERVAL_MS = 32L

    @Volatile
    private var resetPending = false

    @Volatile
    var active: Boolean = false
        set(value) {
            field = value
            if (!value) resetPending = true
        }

    @Volatile
    var listener: ((IntArray) -> Unit)? = null

    private var sampleRate = 44_100
    private var channelCount = 2
    private var encoding = C.ENCODING_PCM_16BIT
    private val ring = FloatArray(FFT_SIZE)
    private var ringPos = 0
    private var ringFilled = 0
    private var lastEmitMs = 0L

    private val hann = FloatArray(FFT_SIZE) { i ->
        (0.5 - 0.5 * cos(2.0 * PI * i / (FFT_SIZE - 1))).toFloat()
    }

    private val cosTable = DoubleArray(FFT_SIZE / 2) { k -> cos(-2.0 * PI * k / FFT_SIZE) }
    private val sinTable = DoubleArray(FFT_SIZE / 2) { k -> sin(-2.0 * PI * k / FFT_SIZE) }

    override fun flush(sampleRateHz: Int, channelCount: Int, encoding: Int) {
        this.sampleRate = if (sampleRateHz > 0) sampleRateHz else 44_100
        this.channelCount = channelCount.coerceAtLeast(1)
        this.encoding = encoding
        ringPos = 0
        ringFilled = 0
        resetPending = false
    }

    override fun handleBuffer(buffer: ByteBuffer) {
        if (!active || listener == null) return
        if (resetPending) {
            ringPos = 0
            ringFilled = 0
            resetPending = false
        }
        val remaining = buffer.remaining()
        if (remaining <= 0) return

        val copy = buffer.duplicate().order(ByteOrder.LITTLE_ENDIAN)
        when (encoding) {
            C.ENCODING_PCM_16BIT -> feedPcm16(copy, remaining)
            C.ENCODING_PCM_FLOAT -> feedPcmFloat(copy, remaining)
            else -> return
        }

        val now = System.currentTimeMillis()
        if (ringFilled < FFT_SIZE || now - lastEmitMs < EMIT_INTERVAL_MS) return
        lastEmitMs = now

        val ordered = FloatArray(FFT_SIZE)
        for (i in 0 until FFT_SIZE) {
            ordered[i] = ring[(ringPos + i) % FFT_SIZE]
        }
        val bands = computeBands(ordered, sampleRate)
        listener?.invoke(bands)
    }

    private fun feedPcm16(buf: ByteBuffer, byteCount: Int) {
        val frameBytes = channelCount * 2
        val frames = byteCount / frameBytes
        for (f in 0 until frames) {
            var sum = 0f
            for (c in 0 until channelCount) {
                sum += buf.short / 32768f
            }
            pushSample(sum / channelCount)
        }
    }

    private fun feedPcmFloat(buf: ByteBuffer, byteCount: Int) {
        val frameBytes = channelCount * 4
        val frames = byteCount / frameBytes
        for (f in 0 until frames) {
            var sum = 0f
            for (c in 0 until channelCount) {
                sum += buf.float
            }
            pushSample(sum / channelCount)
        }
    }

    private fun pushSample(sample: Float) {
        ring[ringPos] = sample
        ringPos = (ringPos + 1) % FFT_SIZE
        if (ringFilled < FFT_SIZE) ringFilled++
    }

    /** Pure FFT band mapper exposed for JVM unit testing without ExoPlayer. */
    fun computeBands(samples: FloatArray, sampleRateHz: Int, bands: Int = BANDS): IntArray {
        val rate = if (sampleRateHz > 0) sampleRateHz else 44_100
        val re = FloatArray(FFT_SIZE)
        val im = FloatArray(FFT_SIZE)
        val n = min(FFT_SIZE, samples.size)
        for (i in 0 until n) re[i] = samples[i] * hann[i]
        fft(re, im)

        val hzPerBin = rate.toDouble() / FFT_SIZE
        val maxBin = FFT_SIZE / 2
        val topHz = min(HIGH_HZ, rate * 0.45)
        val ratio = max(2.0, topHz / LOW_HZ)
        var previous = max(1, (LOW_HZ / hzPerBin).roundToInt())

        val out = IntArray(bands)
        for (b in 0 until bands) {
            val highHz = LOW_HZ * ratio.pow((b + 1).toDouble() / bands)
            val to = min(maxBin, max(previous + 1, (highHz / hzPerBin).roundToInt()))
            val from = min(previous, maxBin - 1)
            val end = max(from + 1, to)
            var peak = 0.0
            for (k in from until end) {
                val magSq = re[k].toDouble() * re[k].toDouble() + im[k].toDouble() * im[k].toDouble()
                if (magSq > peak) peak = magSq
            }
            val amplitude = sqrt(peak) / (FFT_SIZE / 4.0)
            val db = 20.0 * log10(amplitude + 1e-9) + 6.0 * (b.toDouble() / bands)
            out[b] = (((db + 70.0) / 70.0) * 255.0).roundToInt().coerceIn(0, 255)
            previous = to
        }
        return out
    }

    private fun fft(re: FloatArray, im: FloatArray) {
        var j = 0
        for (i in 1 until FFT_SIZE) {
            var bit = FFT_SIZE shr 1
            while (j and bit != 0) {
                j = j xor bit
                bit = bit shr 1
            }
            j = j xor bit
            if (i < j) {
                val tr = re[i]; re[i] = re[j]; re[j] = tr
                val ti = im[i]; im[i] = im[j]; im[j] = ti
            }
        }
        var size = 2
        while (size <= FFT_SIZE) {
            val half = size shr 1
            val stride = FFT_SIZE / size
            var start = 0
            while (start < FFT_SIZE) {
                for (k in 0 until half) {
                    val c = cosTable[k * stride]
                    val s = sinTable[k * stride]
                    val a = start + k
                    val b = a + half
                    val tr = (re[b] * c - im[b] * s).toFloat()
                    val ti = (re[b] * s + im[b] * c).toFloat()
                    re[b] = re[a] - tr
                    im[b] = im[a] - ti
                    re[a] += tr
                    im[a] += ti
                }
                start += size
            }
            size = size shl 1
        }
    }
}
