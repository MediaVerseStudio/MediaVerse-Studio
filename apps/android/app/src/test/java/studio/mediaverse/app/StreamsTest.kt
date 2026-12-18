package studio.mediaverse.app

import java.io.ByteArrayInputStream
import java.io.EOFException
import java.io.FilterInputStream
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Test

class StreamsTest {
    /** Hands out at most 3 bytes per read and skips nothing, like a slow network stream. */
    private fun trickle(bytes: ByteArray) = object : FilterInputStream(ByteArrayInputStream(bytes)) {
        override fun read(b: ByteArray, off: Int, len: Int) = super.read(b, off, minOf(len, 3))
        override fun skip(n: Long) = 0L
    }

    @Test
    fun readsUpToTheLimitAcrossShortReads() {
        val data = ByteArray(20) { it.toByte() }
        assertArrayEquals(data.copyOf(10), trickle(data).readAtMost(10))
        assertArrayEquals(data, trickle(data).readAtMost(100))
        assertEquals(0, trickle(data).readAtMost(0).size)
    }

    @Test
    fun skipsExactlyEvenWhenSkipDoesNothing() {
        val data = ByteArray(20) { it.toByte() }
        val stream = trickle(data)
        stream.skipExactly(7)
        assertArrayEquals(byteArrayOf(7, 8, 9), stream.readAtMost(3))
    }

    @Test(expected = EOFException::class)
    fun skippingPastTheEndFails() {
        trickle(ByteArray(5)).skipExactly(6)
    }
}
