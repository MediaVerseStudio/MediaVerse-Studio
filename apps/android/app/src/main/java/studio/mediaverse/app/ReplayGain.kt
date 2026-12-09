package studio.mediaverse.app

import android.content.Context
import java.io.BufferedInputStream
import java.io.EOFException
import java.io.InputStream
import java.nio.charset.Charset
import kotlin.math.log10

/**
 * Reads ReplayGain tags (album gain/peak first, falling back to track gain/peak) from MP3 (ID3v2 TXXX),
 * FLAC (Vorbis comments), OGG/Opus (Vorbis/OpusTags), and M4A/MP4 (iTunes freeform atoms), without reading
 * the audio payload or failing on large embedded covers.
 */
object ReplayGain {
    const val STANDARD_LUFS = -18.0
    private const val MAX_HEADER_BYTES = 16 * 1024 * 1024
    private const val MAX_TAG_TEXT_BYTES = 4096

    data class Tags(
        val albumGainDb: Double? = null,
        val albumPeak: Double? = null,
        val trackGainDb: Double? = null,
        val trackPeak: Double? = null,
        val referenceLufs: Double? = null,
    )

    fun readGainDb(context: Context, track: Track): Float {
        val tags = runCatching { context.contentResolver.openInputStream(track.uri)?.use { read(it) } }.getOrNull() ?: return 0f
        return safeGainDb(tags)
    }

    fun read(raw: InputStream): Tags? {
        val input = BufferedInputStream(raw, 64 * 1024)
        input.mark(16)
        val head = ByteArray(12)
        val got = readUpTo(input, head)
        input.reset()
        return when {
            got >= 10 && head[0] == 'I'.code.toByte() && head[1] == 'D'.code.toByte() && head[2] == '3'.code.toByte() -> readId3(input)
            got >= 4 && String(head, 0, 4, Charsets.ISO_8859_1) == "fLaC" -> readFlac(input)
            got >= 4 && String(head, 0, 4, Charsets.ISO_8859_1) == "OggS" -> readOgg(input)
            got >= 8 && String(head, 4, 4, Charsets.ISO_8859_1) == "ftyp" -> readMp4(input)
            else -> null
        }
    }

    fun parseDb(text: String?): Double? {
        if (text.isNullOrBlank()) return null
        val match = Regex("([+-]?\\d+(?:\\.\\d+)?)").find(text.trim()) ?: return null
        return match.groupValues[1].toDoubleOrNull()?.takeIf { it.isFinite() }
    }

    fun parsePeak(text: String?): Double? = parseDb(text)?.takeIf { it > 0.0 && it < 10.0 }

    fun safeGainDb(tags: Tags): Float {
        val rawGain = tags.albumGainDb ?: tags.trackGainDb ?: return 0f
        val peak = if (tags.albumGainDb != null) (tags.albumPeak ?: tags.trackPeak) else tags.trackPeak
        // If an older tag explicitly records a LUFS reference (e.g. -12 LUFS), shift into our -18 LUFS baseline.
        val refShift = tags.referenceLufs?.takeIf { it in -30.0..-5.0 }?.let { STANDARD_LUFS - it } ?: 0.0
        var gain = rawGain + refShift
        if (peak != null && peak > 0.0) {
            gain = minOf(gain, -20.0 * log10(peak))
        }
        return gain.coerceIn(-18.0, 12.0).toFloat()
    }

    private class Collector {
        var albumGain: Double? = null
        var albumPeak: Double? = null
        var trackGain: Double? = null
        var trackPeak: Double? = null
        var refLufs: Double? = null
        var r128AlbumGain: Double? = null
        var r128TrackGain: Double? = null

        fun accept(keyRaw: String, value: String) {
            when (keyRaw.trim().uppercase()) {
                "REPLAYGAIN_ALBUM_GAIN" -> parseDb(value)?.let { albumGain = it }
                "REPLAYGAIN_ALBUM_PEAK" -> parsePeak(value)?.let { albumPeak = it }
                "REPLAYGAIN_TRACK_GAIN" -> parseDb(value)?.let { trackGain = it }
                "REPLAYGAIN_TRACK_PEAK" -> parsePeak(value)?.let { trackPeak = it }
                "REPLAYGAIN_REFERENCE_LOUDNESS" -> parseDb(value)?.let { refLufs = it }
                // RFC 7845 stores Q7.8 fixed-point dB relative to -23.0 LUFS.
                "R128_ALBUM_GAIN" -> parseDb(value)?.let { r128AlbumGain = it / 256.0 }
                "R128_TRACK_GAIN" -> parseDb(value)?.let { r128TrackGain = it / 256.0 }
            }
        }

        fun build(): Tags? {
            if (albumGain != null || trackGain != null) return Tags(albumGain, albumPeak, trackGain, trackPeak, refLufs)
            if (r128AlbumGain != null || r128TrackGain != null) return Tags(r128AlbumGain, albumPeak, r128TrackGain, trackPeak, -23.0)
            return null
        }
    }

    // ---------- ID3v2 ----------

    private fun readId3(rawInput: InputStream): Tags? {
        val header = readFully(rawInput, 10)
        val version = header[3].toInt() and 0xFF
        val flags = header[5].toInt() and 0xFF
        val rawSize = synchsafe(header, 6)
        if (rawSize <= 0 || rawSize > MAX_HEADER_BYTES) return null

        val input: InputStream
        var left: Int
        if (version == 3 && (flags and 0x80) != 0) {
            val clean = deunsync(readFully(rawInput, rawSize))
            input = java.io.ByteArrayInputStream(clean)
            left = clean.size
        } else {
            input = rawInput
            left = rawSize
        }

        if (version >= 3 && (flags and 0x40) != 0 && left >= 4) {
            val ext = readFully(input, 4)
            val extSize = if (version == 4) synchsafe(ext, 0) else int32(ext, 0)
            val skip = if (version == 4) extSize - 4 else extSize
            if (skip > 0 && skip <= left - 4) {
                skipFully(input, skip.toLong())
                left -= 4 + skip
            } else return null
        }

        val collector = Collector()
        val headerBytes = if (version == 2) 6 else 10
        while (left >= headerBytes) {
            val fh = readFully(input, headerBytes)
            left -= headerBytes
            if (fh[0] == 0.toByte()) break
            val id = String(fh, 0, if (version == 2) 3 else 4, Charsets.ISO_8859_1)
            val size = when (version) {
                2 -> ((fh[3].toInt() and 0xFF) shl 16) or ((fh[4].toInt() and 0xFF) shl 8) or (fh[5].toInt() and 0xFF)
                3 -> int32(fh, 4)
                else -> synchsafe(fh, 4)
            }
            if (size <= 0 || size > left) break
            left -= size
            val f2 = if (version >= 3) fh[9].toInt() and 0xFF else 0
            val compressedOrEncrypted = when (version) {
                3 -> (f2 and 0xC0) != 0
                4 -> (f2 and 0x0C) != 0
                else -> false
            }
            if (id == "TXXX" && !compressedOrEncrypted && size <= MAX_TAG_TEXT_BYTES) {
                var payload = readFully(input, size)
                if (version == 4 && ((flags and 0x80) != 0 || (f2 and 0x02) != 0)) payload = deunsync(payload)
                if (version == 4 && (f2 and 0x01) != 0) {
                    payload = if (payload.size > 4) payload.copyOfRange(4, payload.size) else ByteArray(0)
                }
                parseTxxx(payload, collector)
            } else {
                skipFully(input, size.toLong())
            }
        }
        return collector.build()
    }

    private fun deunsync(data: ByteArray): ByteArray {
        val out = java.io.ByteArrayOutputStream(data.size)
        var i = 0
        while (i < data.size) {
            val b = data[i].toInt() and 0xFF
            out.write(b)
            if (b == 0xFF && i + 1 < data.size && data[i + 1] == 0.toByte()) i++
            i++
        }
        return out.toByteArray()
    }

    private fun parseTxxx(payload: ByteArray, collector: Collector) {
        if (payload.size < 2) return
        val enc = payload[0].toInt() and 0xFF
        val charset = id3Charset(enc)
        val wide = enc == 1 || enc == 2
        val sep = findNull(payload, 1, wide)
        if (sep < 0) return
        val key = decodeId3(payload, 1, sep, enc, charset)
        val valueStart = sep + if (wide) 2 else 1
        if (valueStart >= payload.size) return
        val valueEnd = findNull(payload, valueStart, wide).let { if (it < 0) payload.size else it }
        val value = decodeId3(payload, valueStart, valueEnd, enc, charset)
        collector.accept(key, value)
    }

    // ---------- FLAC ----------

    private fun readFlac(input: InputStream): Tags? {
        skipFully(input, 4)
        val collector = Collector()
        while (true) {
            val bh = readFully(input, 4)
            val last = (bh[0].toInt() and 0x80) != 0
            val kind = bh[0].toInt() and 0x7F
            val size = ((bh[1].toInt() and 0xFF) shl 16) or ((bh[2].toInt() and 0xFF) shl 8) or (bh[3].toInt() and 0xFF)
            if (kind == 4 && size in 8..MAX_HEADER_BYTES) {
                val block = readFully(input, size)
                parseVorbisComments(block, 0, collector)
            } else {
                if (size > 0) skipFully(input, size.toLong())
            }
            if (last) break
        }
        return collector.build()
    }

    // ---------- OGG / Opus ----------

    private fun readOgg(input: InputStream): Tags? {
        val collector = Collector()
        val packet = java.io.ByteArrayOutputStream()
        var packetIndex = 0
        var pages = 0
        while (pages < 64 && packetIndex < 2) {
            val magic = ByteArray(4)
            if (readUpTo(input, magic) < 4) break
            if (String(magic, Charsets.ISO_8859_1) != "OggS") break
            val header = readFully(input, 23)
            val continued = (header[1].toInt() and 0x01) != 0
            if (!continued && packet.size() > 0) packet.reset()
            val segments = header[22].toInt() and 0xFF
            val table = readFully(input, segments)
            var bodySize = 0
            for (b in table) bodySize += b.toInt() and 0xFF
            if (bodySize in 1..MAX_HEADER_BYTES) {
                val body = readFully(input, bodySize)
                var off = 0
                for (b in table) {
                    val len = b.toInt() and 0xFF
                    if (len > 0 && packet.size() + len <= MAX_HEADER_BYTES) packet.write(body, off, len)
                    off += len
                    if (len < 255) {
                        val bytes = packet.toByteArray()
                        packet.reset()
                        if (packetIndex == 1) {
                            val vorbisTag = findAscii(bytes, "\u0003vorbis")
                            if (vorbisTag >= 0) {
                                parseVorbisComments(bytes, vorbisTag + 7, collector)
                                return collector.build()
                            }
                            val opusTag = findAscii(bytes, "OpusTags")
                            if (opusTag >= 0) {
                                parseVorbisComments(bytes, opusTag + 8, collector)
                                return collector.build()
                            }
                        }
                        packetIndex++
                        if (packetIndex >= 2) break
                    }
                }
            } else if (bodySize > 0) {
                skipFully(input, bodySize.toLong())
                packet.reset()
                if (table.isEmpty() || (table.last().toInt() and 0xFF) < 255) packetIndex++
            }
            pages++
        }
        return collector.build()
    }

    private fun parseVorbisComments(data: ByteArray, start: Int, collector: Collector) {
        if (start + 8 > data.size) return
        var pos = start
        val vendorLen = int32Le(data, pos)
        pos += 4
        if (vendorLen < 0 || pos + vendorLen + 4 > data.size) return
        pos += vendorLen
        val count = int32Le(data, pos)
        pos += 4
        for (i in 0 until count.coerceIn(0, 1024)) {
            if (pos + 4 > data.size) break
            val len = int32Le(data, pos)
            pos += 4
            if (len < 0 || pos + len > data.size) break
            val entry = String(data, pos, len, Charsets.UTF_8)
            pos += len
            val eq = entry.indexOf('=')
            if (eq > 0) collector.accept(entry.substring(0, eq), entry.substring(eq + 1))
        }
    }

    // ---------- MP4 / M4A ----------

    private fun readMp4(input: InputStream): Tags? {
        val collector = Collector()
        var pos = 0L
        while (pos < MAX_HEADER_BYTES) {
            val box = readBoxHeader(input) ?: break
            if (box.size < 8) break
            if (box.type == "moov" && box.size <= MAX_HEADER_BYTES) {
                val bytes = readFully(input, (box.size - box.headerBytes).toInt())
                scanMp4Container(bytes, 0, bytes.size, collector)
                break
            }
            skipFully(input, box.size - box.headerBytes)
            pos += box.size
        }
        return collector.build()
    }

    private fun scanMp4Container(bytes: ByteArray, from: Int, to: Int, collector: Collector) {
        var pos = from
        while (pos + 8 <= to) {
            val size = int32(bytes, pos).toLong() and 0xFFFFFFFFL
            if (size < 8 || pos + size > to) break
            val type = String(bytes, pos + 4, 4, Charsets.ISO_8859_1)
            val bodyStart = pos + 8
            val bodyEnd = (pos + size).toInt()
            when (type) {
                "udta", "ilst" -> scanMp4Container(bytes, bodyStart, bodyEnd, collector)
                "meta" -> if (bodyStart + 4 <= bodyEnd) scanMp4Container(bytes, bodyStart + 4, bodyEnd, collector)
                "----" -> parseMp4Freeform(bytes, bodyStart, bodyEnd, collector)
            }
            pos = bodyEnd
        }
    }

    private fun parseMp4Freeform(bytes: ByteArray, from: Int, to: Int, collector: Collector) {
        var pos = from
        var mean: String? = null
        var name: String? = null
        var value: String? = null
        while (pos + 8 <= to) {
            val size = int32(bytes, pos)
            if (size < 8 || pos + size > to) break
            val type = String(bytes, pos + 4, 4, Charsets.ISO_8859_1)
            if (type == "mean" && size > 12) {
                mean = String(bytes, pos + 12, size - 12, Charsets.UTF_8)
            } else if (type == "name" && size > 12) {
                name = String(bytes, pos + 12, size - 12, Charsets.UTF_8)
            } else if (type == "data" && size > 16) {
                val dataType = int32(bytes, pos + 8) and 0x00FFFFFF
                value = when (dataType) {
                    1 -> String(bytes, pos + 16, size - 16, Charsets.UTF_8)
                    2 -> String(bytes, pos + 16, size - 16, Charsets.UTF_16BE)
                    else -> null
                }
            }
            pos += size
        }
        val itunesMean = mean == null || mean.equals("com.apple.iTunes", ignoreCase = true)
        if (itunesMean && name != null && value != null) collector.accept(name, value)
    }

    // ---------- Helpers ----------

    private data class Box(val type: String, val size: Long, val headerBytes: Int)

    private fun readBoxHeader(input: InputStream): Box? {
        val head = ByteArray(8)
        if (readUpTo(input, head) < 8) return null
        val size32 = int32(head, 0).toLong() and 0xFFFFFFFFL
        val type = String(head, 4, 4, Charsets.ISO_8859_1)
        if (size32 == 1L) {
            val ext = readFully(input, 8)
            var size64 = 0L
            for (b in ext) size64 = (size64 shl 8) or (b.toLong() and 0xFFL)
            return Box(type, size64, 16)
        }
        return Box(type, size32, 8)
    }

    private fun findAscii(data: ByteArray, needle: String): Int {
        val target = needle.toByteArray(Charsets.ISO_8859_1)
        outer@ for (i in 0..(data.size - target.size)) {
            for (j in target.indices) if (data[i + j] != target[j]) continue@outer
            return i
        }
        return -1
    }

    private fun id3Charset(enc: Int): Charset = when (enc) {
        1 -> Charsets.UTF_16
        2 -> Charsets.UTF_16BE
        3 -> Charsets.UTF_8
        else -> Charsets.ISO_8859_1
    }

    private fun decodeId3(data: ByteArray, from: Int, to: Int, enc: Int, charset: Charset): String {
        if (to <= from) return ""
        val raw = String(data, from, to - from, charset)
        return if (enc == 1) raw.trimStart('\uFEFF') else raw
    }

    private fun findNull(data: ByteArray, from: Int, wide: Boolean): Int {
        if (!wide) {
            for (i in from until data.size) if (data[i] == 0.toByte()) return i
            return -1
        }
        var i = from
        while (i + 1 < data.size) {
            if (data[i] == 0.toByte() && data[i + 1] == 0.toByte()) return i
            i += 2
        }
        return -1
    }

    private fun synchsafe(b: ByteArray, off: Int): Int =
        ((b[off].toInt() and 0x7F) shl 21) or ((b[off + 1].toInt() and 0x7F) shl 14) or ((b[off + 2].toInt() and 0x7F) shl 7) or (b[off + 3].toInt() and 0x7F)

    private fun int32(b: ByteArray, off: Int): Int =
        ((b[off].toInt() and 0xFF) shl 24) or ((b[off + 1].toInt() and 0xFF) shl 16) or ((b[off + 2].toInt() and 0xFF) shl 8) or (b[off + 3].toInt() and 0xFF)

    private fun int32Le(b: ByteArray, off: Int): Int =
        (b[off].toInt() and 0xFF) or ((b[off + 1].toInt() and 0xFF) shl 8) or ((b[off + 2].toInt() and 0xFF) shl 16) or ((b[off + 3].toInt() and 0xFF) shl 24)

    private fun readUpTo(input: InputStream, buffer: ByteArray): Int {
        var total = 0
        while (total < buffer.size) {
            val n = input.read(buffer, total, buffer.size - total)
            if (n < 0) break
            total += n
        }
        return total
    }

    private fun readFully(input: InputStream, count: Int): ByteArray {
        val buffer = ByteArray(count)
        if (readUpTo(input, buffer) < count) throw EOFException()
        return buffer
    }

    private fun skipFully(input: InputStream, count: Long) {
        var left = count
        while (left > 0) {
            val skipped = input.skip(left)
            if (skipped > 0) left -= skipped
            else {
                if (input.read() < 0) throw EOFException()
                left--
            }
        }
    }
}
