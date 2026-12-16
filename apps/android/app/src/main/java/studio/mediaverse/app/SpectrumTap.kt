package studio.mediaverse.app

import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.TeeAudioProcessor
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Single-pass live PCM visualizer tap (no double-decoding, no RECORD_AUDIO permission).
 *
 * Driven by [SyncedAudioSink] right as decoded PCM bytes enter AudioTrack, paired with each buffer's
 * [presentationTimeUs] and AudioSink's hardware-latency-compensated [getCurrentPositionUs]. Every 16 ms
 * slice of audio is condensed in O(N) (zero FFT, zero per-buffer allocations) into a bass-weighted energy
 * value (0..255) and batched with its exact speaker-output delay in milliseconds so WebView renders at
 * native 60–120 fps locked to the exact beat leaving the speaker or Bluetooth headphones.
 */
@UnstableApi
object SpectrumTap : TeeAudioProcessor.AudioBufferSink {
    const val BANDS = 38
    const val SLICE_MS = 16
    private const val FFT_SIZE = 1024
    private const val LOW_HZ = 40.0
    private const val HIGH_HZ = 10_000.0
    private const val EMIT_INTERVAL_MS = 24L
    private const val MAX_BATCH_SLICES = 6

    @Volatile
    private var resetPending = false

    @Volatile
    var active: Boolean = false
        set(value) {
            field = value
            if (!value) resetPending = true
        }

    /**
     * Timestamped 16 ms PCM envelope batches: `(delayMsUntilSpeaker, stepMs, levels0To255)`.
     * Delivered ~6–10 times/second; WebView interpolates smoothly at native 60–120 fps.
     */
    @Volatile
    var envelopeListener: ((delayMs: Long, stepMs: Int, levels: IntArray) -> Unit)? = null

    /** Fired on pause, seek, or track flush so WebView drops any queued future slices immediately. */
    @Volatile
    var resetListener: (() -> Unit)? = null

    /** Optional 38-band FFT listener (kept for tests). */
    @Volatile
    var listener: ((IntArray) -> Unit)? = null

    private var sampleRate = 44_100
    private var channelCount = 2
    private var encoding = C.ENCODING_PCM_16BIT

    // Timestamped 16 ms envelope state (accessed only on ExoPlayer's playback thread).
    private var lastInputPtsUs = C.TIME_UNSET
    private var streamPosUs = C.TIME_UNSET
    private var sliceStartUs = C.TIME_UNSET
    private var lpState = 0f
    private var bassSumSq = 0.0
    private var fullSumSq = 0.0
    private var sliceCounted = 0
    private var sliceFrames = 0
    private val batch = IntArray(32)
    private var batchLen = 0
    private var batchStartUs = C.TIME_UNSET
    private var lastBatchEmitMs = 0L

    // Legacy FFT ring buffer (only used if [listener] is attached).
    private val ring = FloatArray(FFT_SIZE)
    private var ringPos = 0
    private var ringFilled = 0
    private var lastEmitMs = 0L

    private val hann = FloatArray(FFT_SIZE) { i ->
        (0.5 - 0.5 * cos(2.0 * PI * i / (FFT_SIZE - 1))).toFloat()
    }
    private val cosTable = DoubleArray(FFT_SIZE / 2) { k -> cos(-2.0 * PI * k / FFT_SIZE) }
    private val sinTable = DoubleArray(FFT_SIZE / 2) { k -> sin(-2.0 * PI * k / FFT_SIZE) }

    fun configureStream(sampleRateHz: Int, channelCount: Int, pcmEncoding: Int) {
        this.sampleRate = if (sampleRateHz > 0) sampleRateHz else 44_100
        this.channelCount = channelCount.coerceAtLeast(1)
        this.encoding = if (pcmEncoding == C.ENCODING_INVALID || pcmEncoding == Format.NO_VALUE) C.ENCODING_PCM_16BIT else pcmEncoding
        resetEnvelopeState()
    }

    fun onStreamReset() {
        resetEnvelopeState()
        resetListener?.invoke()
    }

    private fun resetEnvelopeState() {
        lastInputPtsUs = C.TIME_UNSET
        streamPosUs = C.TIME_UNSET
        sliceStartUs = C.TIME_UNSET
        lpState = 0f
        bassSumSq = 0.0
        fullSumSq = 0.0
        sliceCounted = 0
        sliceFrames = 0
        batchLen = 0
        batchStartUs = C.TIME_UNSET
        resetPending = false
    }

    /**
     * Processes PCM bytes just accepted into AudioTrack, slicing them into 16 ms beat-energy windows stamped with
     * their exact AudioSink presentation delay (`sliceTimeUs - playheadUs`).
     */
    fun onConsumedPcm(buffer: ByteBuffer, presentationTimeUs: Long, playheadUs: Long) {
        val emit = envelopeListener ?: return
        if (!active) return
        if (resetPending) resetEnvelopeState()

        val bytes = buffer.remaining()
        if (bytes <= 0) return

        val bytesPerSample = when (encoding) {
            C.ENCODING_PCM_16BIT -> 2
            C.ENCODING_PCM_FLOAT -> 4
            else -> return
        }
        val frameBytes = channelCount * bytesPerSample
        val totalFrames = bytes / frameBytes
        if (totalFrames <= 0) return

        // Anchor to presentationTimeUs when a new input buffer starts; continue advancing across partial writes.
        if (presentationTimeUs != lastInputPtsUs || streamPosUs == C.TIME_UNSET) {
            lastInputPtsUs = presentationTimeUs
            streamPosUs = presentationTimeUs
            if (sliceFrames == 0) sliceStartUs = streamPosUs
        }

        val copy = buffer.order(ByteOrder.LITTLE_ENDIAN)
        val basePos = copy.position()
        val rate = sampleRate.coerceAtLeast(8_000)
        val framesPerSlice = ((rate * SLICE_MS) / 1000).coerceAtLeast(64)
        val stride = if (rate >= 32_000) 2 else 1
        val alpha = lpAlpha(rate)

        var lp = lpState
        var bSq = bassSumSq
        var fSq = fullSumSq
        var counted = sliceCounted
        var inSlice = sliceFrames
        var frameIndex = 0

        while (frameIndex < totalFrames) {
            copy.position(basePos + frameIndex * frameBytes)
            var sum = 0f
            if (encoding == C.ENCODING_PCM_16BIT) {
                for (c in 0 until channelCount) sum += copy.short / 32768f
            } else {
                for (c in 0 until channelCount) sum += copy.float
            }
            val sample = sum / channelCount
            lp += alpha * (sample - lp)
            bSq += (lp * lp).toDouble()
            fSq += (sample * sample).toDouble()
            counted++

            val step = min(stride, totalFrames - frameIndex)
            frameIndex += step
            inSlice += step
            streamPosUs += (step * 1_000_000L) / rate

            if (inSlice >= framesPerSlice) {
                val bassRms = sqrt(bSq / counted)
                val fullRms = sqrt(fSq / counted)
                val energy = 0.82 * bassRms + 0.18 * fullRms
                val db = 20.0 * log10(energy + 1e-6)
                val level = (((db + 54.0) / 46.0) * 255.0).roundToInt().coerceIn(0, 255)

                if (batchLen == 0) batchStartUs = if (sliceStartUs != C.TIME_UNSET) sliceStartUs else streamPosUs
                if (batchLen < batch.size) batch[batchLen++] = level

                bSq = 0.0
                fSq = 0.0
                counted = 0
                inSlice = 0
                sliceStartUs = streamPosUs

                if (batchLen >= MAX_BATCH_SLICES) {
                    flushBatch(emit, playheadUs)
                }
            }
        }

        lpState = lp
        bassSumSq = bSq
        fullSumSq = fSq
        sliceCounted = counted
        sliceFrames = inSlice

        if (batchLen > 0 && System.currentTimeMillis() - lastBatchEmitMs >= 48L) {
            flushBatch(emit, playheadUs)
        }
    }

    private fun flushBatch(
        emit: (Long, Int, IntArray) -> Unit,
        playheadUs: Long,
    ) {
        if (batchLen <= 0) return
        val delayMs = if (playheadUs != AudioSink.CURRENT_POSITION_NOT_SET && batchStartUs != C.TIME_UNSET) {
            ((batchStartUs - playheadUs) / 1000L).coerceIn(0L, 2_500L)
        } else {
            90L
        }
        val payload = batch.copyOf(batchLen)
        batchLen = 0
        batchStartUs = C.TIME_UNSET
        lastBatchEmitMs = System.currentTimeMillis()
        emit(delayMs, SLICE_MS, payload)
    }

    private fun lpAlpha(rate: Int): Float {
        // ~180 Hz single-pole low-pass filter so kick drum and bass drive the beat cleanly.
        val rc = 1.0 / (2.0 * PI * 180.0)
        val dt = 1.0 / rate
        return (dt / (rc + dt)).toFloat().coerceIn(0.01f, 0.5f)
    }

    override fun flush(sampleRateHz: Int, channelCount: Int, encoding: Int) {
        configureStream(sampleRateHz, channelCount, encoding)
        ringPos = 0
        ringFilled = 0
    }

    override fun handleBuffer(buffer: ByteBuffer) {
        val wantBands = listener ?: return
        if (!active) return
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
        for (i in 0 until FFT_SIZE) ordered[i] = ring[(ringPos + i) % FFT_SIZE]
        wantBands.invoke(computeBands(ordered, sampleRate))
    }

    private fun feedPcm16(buf: ByteBuffer, byteCount: Int) {
        val frameBytes = channelCount * 2
        val frames = byteCount / frameBytes
        for (f in 0 until frames) {
            var sum = 0f
            for (c in 0 until channelCount) sum += buf.short / 32768f
            pushSample(sum / channelCount)
        }
    }

    private fun feedPcmFloat(buf: ByteBuffer, byteCount: Int) {
        val frameBytes = channelCount * 4
        val frames = byteCount / frameBytes
        for (f in 0 until frames) {
            var sum = 0f
            for (c in 0 until channelCount) sum += buf.float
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
