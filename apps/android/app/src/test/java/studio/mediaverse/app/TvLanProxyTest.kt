package studio.mediaverse.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class TvLanProxyTest {
    @Test
    fun takesHttpAndHttpsAddresses() {
        assertEquals("192.168.68.13", TvLanProxy.targetOf("http://192.168.68.13:8096/Audio/abc/stream?static=true")?.host)
        assertEquals(8096, TvLanProxy.targetOf("https://jellyfin.local:8096/Items/x/Images/Primary")?.port)
    }

    @Test
    fun refusesEverythingElse() {
        assertNull(TvLanProxy.targetOf(null))
        assertNull(TvLanProxy.targetOf(""))
        assertNull(TvLanProxy.targetOf("file:///data/data/studio.mediaverse.app/shared_prefs/x.xml"))
        assertNull(TvLanProxy.targetOf("ftp://192.168.68.13/song.mp3"))
        assertNull(TvLanProxy.targetOf("not an address"))
    }
}
