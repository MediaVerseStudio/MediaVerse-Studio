package studio.mediaverse.app

import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.view.KeyEvent
import android.view.View
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.WebViewAssetLoader
import java.net.Inet4Address
import java.net.NetworkInterface

/**
 * Pure key-mapping helper for Google TV / Android TV remotes so D-pad, Back, and media buttons map cleanly
 * to the standard DOM KeyboardEvent keys handled by `web/app/tv/spatial.ts`.
 */
object TvKeyMap {
    data class JsKey(val key: String, val keyCode: Int)

    fun jsKeyFor(androidKeyCode: Int): JsKey? = when (androidKeyCode) {
        KeyEvent.KEYCODE_DPAD_UP -> JsKey("ArrowUp", 38)
        KeyEvent.KEYCODE_DPAD_DOWN -> JsKey("ArrowDown", 40)
        KeyEvent.KEYCODE_DPAD_LEFT -> JsKey("ArrowLeft", 37)
        KeyEvent.KEYCODE_DPAD_RIGHT -> JsKey("ArrowRight", 39)
        KeyEvent.KEYCODE_DPAD_CENTER,
        KeyEvent.KEYCODE_ENTER,
        KeyEvent.KEYCODE_NUMPAD_ENTER -> JsKey("Enter", 13)
        KeyEvent.KEYCODE_BACK,
        KeyEvent.KEYCODE_ESCAPE -> JsKey("Escape", 27)
        KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE -> JsKey("MediaPlayPause", 10252)
        KeyEvent.KEYCODE_MEDIA_PLAY -> JsKey("MediaPlay", 415)
        KeyEvent.KEYCODE_MEDIA_PAUSE -> JsKey("MediaPause", 19)
        KeyEvent.KEYCODE_MEDIA_STOP -> JsKey("MediaStop", 413)
        KeyEvent.KEYCODE_MEDIA_NEXT -> JsKey("MediaTrackNext", 10233)
        KeyEvent.KEYCODE_MEDIA_PREVIOUS -> JsKey("MediaTrackPrevious", 10232)
        KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> JsKey("MediaFastForward", 417)
        KeyEvent.KEYCODE_MEDIA_REWIND -> JsKey("MediaRewind", 412)
        else -> null
    }
}

/** Pure IPv4 network helpers for automatic PC & Jellyfin server discovery on Google TV / Android TV. */
object TvNetwork {
    data class LanInfo(val ip: String, val subnetMask: String)

    fun prefixToSubnetMask(prefixLength: Int): String {
        val clamped = prefixLength.coerceIn(0, 32)
        val mask = if (clamped == 0) 0L else (0xFFFFFFFFL shl (32 - clamped)) and 0xFFFFFFFFL
        return "${(mask ushr 24) and 0xFF}.${(mask ushr 16) and 0xFF}.${(mask ushr 8) and 0xFF}.${mask and 0xFF}"
    }

    fun findLocalIpv4(): LanInfo? = runCatching {
        val ifaces = NetworkInterface.getNetworkInterfaces()?.toList() ?: return null
        val candidates = mutableListOf<Pair<Int, LanInfo>>()
        for (iface in ifaces) {
            if (!iface.isUp || iface.isLoopback || iface.isVirtual || iface.isPointToPoint) continue
            val name = iface.name.lowercase()
            val priority = when {
                name.startsWith("eth") || name.startsWith("en") -> 0
                name.startsWith("wlan") || name.startsWith("wl") -> 1
                else -> 2
            }
            for (addr in iface.interfaceAddresses) {
                val inet = addr.address as? Inet4Address ?: continue
                val ip = inet.hostAddress ?: continue
                if (inet.isLoopbackAddress || inet.isLinkLocalAddress || ip.startsWith("169.254.")) continue
                if (!ShareServer.isHomeNetworkAddress(ip)) continue
                candidates += priority to LanInfo(ip, prefixToSubnetMask(addr.networkPrefixLength.toInt()))
            }
        }
        candidates.minByOrNull { it.first }?.second
    }.getOrNull()
}

/**
 * Google TV / Android TV entry point (D233): runs the remote-control-first living-room UI (`web/app/dist-tv`)
 * full-screen in landscape inside the same single Play Store app (`studio.mediaverse.app`).
 */
class TvActivity : ComponentActivity() {
    private lateinit var web: WebView
    private val askLocalNetwork = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted && ::web.isInitialized) web.reload()
    }

    private inner class TvBridge {
        @JavascriptInterface
        fun getLocalIp(): String = TvNetwork.findLocalIpv4()?.ip ?: ""

        @JavascriptInterface
        fun getSubnetMask(): String = TvNetwork.findLocalIpv4()?.subnetMask ?: ""

        @JavascriptInterface
        fun keepScreenOn(on: Boolean) {
            runOnUiThread {
                if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            }
        }

        /** The app that installed this one (Google Play's is "com.android.vending"), so the page knows where a new version comes from. */
        @JavascriptInterface
        fun installer(): String = BuildConfigInfo.installer(this@TvActivity)

        @JavascriptInterface
        fun exitApp() {
            runOnUiThread { finish() }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enterImmersiveTvMode()

        web = WebView(this).apply {
            setBackgroundColor(0xFF06070B.toInt())
            isVerticalScrollBarEnabled = false
            isHorizontalScrollBarEnabled = false
            overScrollMode = View.OVER_SCROLL_NEVER
            isFocusable = true
            isFocusableInTouchMode = true
        }
        setContentView(web)

        val loader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mediaPlaybackRequiresUserGesture = false
            useWideViewPort = true
            loadWithOverviewMode = true
            setSupportZoom(false)
            builtInZoomControls = false
            displayZoomControls = false
            // TV page is served from https://appassets.androidplatform.net while home PCs / Jellyfin speak LAN HTTP: this lets
            // its data requests through; songs and pictures go through TvLanProxy (WebView blocks those regardless).
            mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
        }

        web.addJavascriptInterface(TvBridge(), "mvAndroidTv")

        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                val url = request.url
                if (url.scheme == "https" && url.host == ORIGIN_HOST && url.path == TvLanProxy.PATH) return TvLanProxy.serve(request)
                return loader.shouldInterceptRequest(url)
            }

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val url = request.url
                if (url.scheme == "https" && url.host == ORIGIN_HOST) return false
                if (url.scheme == "https" || url.scheme == "http") {
                    runCatching { startActivity(Intent(Intent.ACTION_VIEW, url)) }
                }
                return true
            }
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                dispatchJsKey(TvKeyMap.JsKey("Escape", 27))
            }
        })

        if (Build.VERSION.SDK_INT >= 37 &&
            ContextCompat.checkSelfPermission(this, LOCAL_NETWORK_PERMISSION) != PackageManager.PERMISSION_GRANTED
        ) {
            askLocalNetwork.launch(LOCAL_NETWORK_PERMISSION)
        }

        web.requestFocus()
        web.loadUrl("https://$ORIGIN_HOST/assets/tv/index.html")
    }

    // Home or another app: WebView.onPause() marks the page hidden, so the TV page's visibilitychange handler pauses the
    // music and releases the keep-screen-on hold (there is no media session for background play on TV).
    override fun onPause() {
        web.onPause()
        super.onPause()
    }

    override fun onResume() {
        super.onResume()
        web.onResume()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) enterImmersiveTvMode()
    }

    private fun enterImmersiveTvMode() {
        WindowCompat.setDecorFitsSystemWindows(window, false)
        val controller = WindowCompat.getInsetsController(window, window.decorView)
        controller.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        controller.hide(WindowInsetsCompat.Type.systemBars())
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        val mapped = TvKeyMap.jsKeyFor(event.keyCode) ?: return super.dispatchKeyEvent(event)
        if (event.action == KeyEvent.ACTION_DOWN) {
            dispatchJsKey(mapped, event.repeatCount > 0)
        }
        return true
    }

    private fun dispatchJsKey(jsKey: TvKeyMap.JsKey, repeat: Boolean = false) {
        val script = """
            (function() {
              var ev = new KeyboardEvent('keydown', {
                key: '${jsKey.key}',
                code: '${jsKey.key}',
                keyCode: ${jsKey.keyCode},
                which: ${jsKey.keyCode},
                repeat: $repeat,
                bubbles: true,
                cancelable: true
              });
              Object.defineProperty(ev, 'keyCode', { value: ${jsKey.keyCode} });
              Object.defineProperty(ev, 'which', { value: ${jsKey.keyCode} });
              (document.activeElement || document).dispatchEvent(ev);
            })();
        """.trimIndent()
        web.evaluateJavascript(script, null)
    }

    override fun onDestroy() {
        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        web.removeJavascriptInterface("mvAndroidTv")
        web.destroy()
        super.onDestroy()
    }

    companion object {
        private const val ORIGIN_HOST = "appassets.androidplatform.net"
        private const val LOCAL_NETWORK_PERMISSION = "android.permission.ACCESS_LOCAL_NETWORK"
    }
}
