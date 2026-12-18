package studio.mediaverse.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class JellyfinDiscoveryTest {
    @Test
    fun takesAServersAnswer() {
        val found = JellyfinDiscovery.accept("4b06f3b2aba0402488af1d3ebdf6b41b", "jellyfin", "http://192.168.68.13:8096/")
        assertEquals("4b06f3b2aba0402488af1d3ebdf6b41b", found?.id)
        assertEquals("jellyfin", found?.name)
        assertEquals("http://192.168.68.13:8096", found?.address)
    }

    @Test
    fun namesAServerWithoutOne() {
        assertEquals("Jellyfin", JellyfinDiscovery.accept("x", "", "https://music.local:8920")?.name)
        assertEquals("Jellyfin", JellyfinDiscovery.accept("x", null, "https://music.local:8920")?.name)
    }

    @Test
    fun refusesOtherAnswers() {
        assertNull(JellyfinDiscovery.accept(null, "jellyfin", "http://192.168.68.13:8096"))
        assertNull(JellyfinDiscovery.accept("", "jellyfin", "http://192.168.68.13:8096"))
        assertNull(JellyfinDiscovery.accept("x", "jellyfin", "file:///etc/hosts"))
        assertNull(JellyfinDiscovery.accept("x", "jellyfin", ""))
        assertNull(JellyfinDiscovery.accept("x", "jellyfin", "not an address"))
    }
}
