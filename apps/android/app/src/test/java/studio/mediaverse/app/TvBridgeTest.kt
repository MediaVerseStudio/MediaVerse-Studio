package studio.mediaverse.app

import android.view.KeyEvent
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class TvBridgeTest {
    @Test
    fun mapsDpadBackAndMediaKeysForGoogleTv() {
        assertEquals(TvKeyMap.JsKey("ArrowUp", 38), TvKeyMap.jsKeyFor(KeyEvent.KEYCODE_DPAD_UP))
        assertEquals(TvKeyMap.JsKey("ArrowDown", 40), TvKeyMap.jsKeyFor(KeyEvent.KEYCODE_DPAD_DOWN))
        assertEquals(TvKeyMap.JsKey("ArrowLeft", 37), TvKeyMap.jsKeyFor(KeyEvent.KEYCODE_DPAD_LEFT))
        assertEquals(TvKeyMap.JsKey("ArrowRight", 39), TvKeyMap.jsKeyFor(KeyEvent.KEYCODE_DPAD_RIGHT))
        assertEquals(TvKeyMap.JsKey("Enter", 13), TvKeyMap.jsKeyFor(KeyEvent.KEYCODE_DPAD_CENTER))
        assertEquals(TvKeyMap.JsKey("Escape", 27), TvKeyMap.jsKeyFor(KeyEvent.KEYCODE_BACK))
        assertEquals(TvKeyMap.JsKey("MediaPlayPause", 10252), TvKeyMap.jsKeyFor(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE))
        assertEquals(TvKeyMap.JsKey("MediaTrackNext", 10233), TvKeyMap.jsKeyFor(KeyEvent.KEYCODE_MEDIA_NEXT))
        assertEquals(TvKeyMap.JsKey("MediaTrackPrevious", 10232), TvKeyMap.jsKeyFor(KeyEvent.KEYCODE_MEDIA_PREVIOUS))
        // Volume and Home keys must pass through to Android TV OS.
        assertNull(TvKeyMap.jsKeyFor(KeyEvent.KEYCODE_VOLUME_UP))
        assertNull(TvKeyMap.jsKeyFor(KeyEvent.KEYCODE_HOME))
    }

    @Test
    fun convertsPrefixLengthsToIpv4SubnetMasks() {
        assertEquals("255.255.255.0", TvNetwork.prefixToSubnetMask(24))
        assertEquals("255.255.0.0", TvNetwork.prefixToSubnetMask(16))
        assertEquals("255.0.0.0", TvNetwork.prefixToSubnetMask(8))
        assertEquals("255.255.254.0", TvNetwork.prefixToSubnetMask(23))
        assertEquals("0.0.0.0", TvNetwork.prefixToSubnetMask(0))
        assertEquals("255.255.255.255", TvNetwork.prefixToSubnetMask(32))
    }
}
