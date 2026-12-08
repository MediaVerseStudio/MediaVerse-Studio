package studio.mediaverse.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import kotlin.math.log10

class ReplayGainTest {
    @Test
    fun safeGainPrefersAlbumAndClampsToPreventPeakClipping() {
        val normal = ReplayGain.Tags(albumGainDb = -6.5, albumPeak = 0.98, trackGainDb = -3.0, trackPeak = 0.95)
        assertEquals(-6.5f, ReplayGain.safeGainDb(normal), 0.001f)

        val quietHighPeak = ReplayGain.Tags(albumGainDb = 8.0, albumPeak = 0.8)
        val maxWithoutClip = (-20.0 * log10(0.8)).toFloat()
        assertEquals(maxWithoutClip, ReplayGain.safeGainDb(quietHighPeak), 0.001f)

        val legacyMinus12 = ReplayGain.Tags(albumGainDb = 2.0, albumPeak = 0.5, referenceLufs = -12.0)
        // -12 LUFS shifted to -18 LUFS standard is -6 dB: 2 + (-6) = -4.0 dB
        assertEquals(-4.0f, ReplayGain.safeGainDb(legacyMinus12), 0.001f)
    }

    @Test
    fun readsId3v23ReplayGainTagsAndSkipsPicture() {
        val out = ByteArrayOutputStream()
        fun writeTxxx(desc: String, value: String): ByteArray {
            val body = ByteArrayOutputStream()
            body.write(0) // ISO-8859-1
            body.write(desc.toByteArray(Charsets.ISO_8859_1))
            body.write(0)
            body.write(value.toByteArray(Charsets.ISO_8859_1))
            val b = body.toByteArray()
            val frame = ByteArrayOutputStream()
            frame.write("TXXX".toByteArray(Charsets.ISO_8859_1))
            frame.write(byteArrayOf((b.size ushr 24).toByte(), (b.size ushr 16).toByte(), (b.size ushr 8).toByte(), b.size.toByte()))
            frame.write(byteArrayOf(0, 0))
            frame.write(b)
            return frame.toByteArray()
        }
        val f1 = writeTxxx("REPLAYGAIN_ALBUM_GAIN", "-7.25 dB")
        val f2 = writeTxxx("REPLAYGAIN_ALBUM_PEAK", "0.950000")
        val framesSize = f1.size + f2.size
        out.write("ID3".toByteArray(Charsets.ISO_8859_1))
        out.write(byteArrayOf(3, 0, 0))
        out.write(
            byteArrayOf(
                ((framesSize ushr 21) and 0x7F).toByte(),
                ((framesSize ushr 14) and 0x7F).toByte(),
                ((framesSize ushr 7) and 0x7F).toByte(),
                (framesSize and 0x7F).toByte(),
            ),
        )
        out.write(f1)
        out.write(f2)

        val parsed = ReplayGain.read(ByteArrayInputStream(out.toByteArray()))!!
        assertEquals(-7.25, parsed.albumGainDb!!, 0.001)
        assertEquals(0.95, parsed.albumPeak!!, 0.001)
        assertEquals(-7.25f, ReplayGain.safeGainDb(parsed), 0.001f)
    }

    @Test
    fun readsFlacVorbisCommentReplayGain() {
        val out = ByteArrayOutputStream()
        out.write("fLaC".toByteArray(Charsets.ISO_8859_1))
        val vc = ByteArrayOutputStream()
        fun writeLe32(v: Int) {
            vc.write(byteArrayOf((v and 0xFF).toByte(), ((v ushr 8) and 0xFF).toByte(), ((v ushr 16) and 0xFF).toByte(), ((v ushr 24) and 0xFF).toByte()))
        }
        val vendor = "MediaVerse".toByteArray(Charsets.UTF_8)
        writeLe32(vendor.size)
        vc.write(vendor)
        val comments = listOf("REPLAYGAIN_TRACK_GAIN=+3.40 dB", "REPLAYGAIN_TRACK_PEAK=0.500000")
        writeLe32(comments.size)
        for (c in comments) {
            val cb = c.toByteArray(Charsets.UTF_8)
            writeLe32(cb.size)
            vc.write(cb)
        }
        val vcBytes = vc.toByteArray()
        out.write(byteArrayOf((0x80 or 4).toByte(), ((vcBytes.size ushr 16) and 0xFF).toByte(), ((vcBytes.size ushr 8) and 0xFF).toByte(), (vcBytes.size and 0xFF).toByte()))
        out.write(vcBytes)

        val parsed = ReplayGain.read(ByteArrayInputStream(out.toByteArray()))!!
        assertEquals(3.4, parsed.trackGainDb!!, 0.001)
        assertEquals(0.5, parsed.trackPeak!!, 0.001)
        assertEquals(3.4f, ReplayGain.safeGainDb(parsed), 0.001f)
        assertNull(ReplayGain.read(ByteArrayInputStream(byteArrayOf(1, 2, 3, 4))))
    }

    @Test
    fun readsMultiPageOpusR128TagsNormalizedToMinus18Lufs() {
        fun oggPage(continued: Boolean, body: ByteArray, segmentLacing: ByteArray): ByteArray {
            val page = ByteArrayOutputStream()
            page.write("OggS".toByteArray(Charsets.ISO_8859_1))
            page.write(byteArrayOf(0, if (continued) 1 else 0))
            page.write(ByteArray(20)) // granule (8), serial (4), seq (4), checksum (4)
            page.write(segmentLacing.size and 0xFF)
            page.write(segmentLacing)
            page.write(body)
            return page.toByteArray()
        }

        val headPacket = "OpusHead\u0001\u0002".toByteArray(Charsets.ISO_8859_1) + ByteArray(9)
        val comments = ByteArrayOutputStream().apply {
            write("OpusTags".toByteArray(Charsets.ISO_8859_1))
            val vendor = "MediaVerse".toByteArray(Charsets.UTF_8)
            write(byteArrayOf((vendor.size and 0xFF).toByte(), 0, 0, 0))
            write(vendor)
            val entry = "R128_TRACK_GAIN=-1024".toByteArray(Charsets.UTF_8) // -4.0 dB vs -23 LUFS -> +1.0 dB vs -18 LUFS
            write(byteArrayOf(1, 0, 0, 0))
            write(byteArrayOf((entry.size and 0xFF).toByte(), 0, 0, 0))
            write(entry)
        }.toByteArray()

        // Split OpusTags packet across two Ogg pages (first segment = 255 bytes -> continued on page 2).
        val p0 = oggPage(false, headPacket, byteArrayOf(headPacket.size.toByte()))
        // Pad comments so split segment is 255 bytes:
        val padded = comments + ByteArray((260 - comments.size).coerceAtLeast(10))
        val part1 = padded.copyOfRange(0, 255)
        val part2 = padded.copyOfRange(255, padded.size)
        val p1 = oggPage(false, part1, byteArrayOf(255.toByte()))
        val p2 = oggPage(true, part2, byteArrayOf(part2.size.toByte()))

        val parsed = ReplayGain.read(ByteArrayInputStream(p0 + p1 + p2))!!
        assertEquals(-4.0, parsed.trackGainDb!!, 0.001)
        assertEquals(-23.0, parsed.referenceLufs!!, 0.001)
        assertEquals(1.0f, ReplayGain.safeGainDb(parsed), 0.001f)
    }
}
