package studio.mediaverse.app

import java.io.EOFException
import java.io.InputStream

// InputStream.readNBytes(int) and skipNBytes(long) only exist from Android 13 and 14; the app runs from Android 11,
// where calling them crashes with NoSuchMethodError. These do the same on every version.

/** Reads until `limit` bytes or the end of the stream, whichever comes first (like readNBytes(limit)). */
internal fun InputStream.readAtMost(limit: Int): ByteArray {
    require(limit >= 0)
    val out = java.io.ByteArrayOutputStream(minOf(limit, 64 * 1024))
    val buffer = ByteArray(minOf(limit, 64 * 1024).coerceAtLeast(1))
    var left = limit
    while (left > 0) {
        val n = read(buffer, 0, minOf(left, buffer.size))
        if (n < 0) break
        out.write(buffer, 0, n)
        left -= n
    }
    return out.toByteArray()
}

/** Skips exactly `count` bytes, or throws EOFException if the stream ends first (like skipNBytes(count)). */
internal fun InputStream.skipExactly(count: Long) {
    var left = count
    while (left > 0) {
        val skipped = skip(left)
        if (skipped > 0) {
            left -= skipped
        } else if (read() < 0) {
            throw EOFException("The stream ended $left bytes early.")
        } else {
            left -= 1
        }
    }
}
