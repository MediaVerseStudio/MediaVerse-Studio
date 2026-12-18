package studio.mediaverse.app

import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import java.io.ByteArrayInputStream
import java.io.FilterInputStream
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL

/**
 * Songs and pictures from home-network servers (Jellyfin, a computer running MediaVerse Studio) for the Google TV
 * page. The page is served from https://appassets.androidplatform.net and those servers speak plain http; the
 * WebView blocks http audio and pictures in an https page as mixed content, whatever mixedContentMode says
 * (seen on Google TV, Android 14, WebView 159, 2026-12-17). The page asks for `/lan?u=<encoded http address>` on
 * its own origin and this fetches it, passing the Range header through so seeking works.
 */
object TvLanProxy {
    const val PATH = "/lan"

    private val passHeaders = listOf("Content-Type", "Content-Length", "Content-Range", "Accept-Ranges", "Last-Modified", "Cache-Control")

    /** The address a `/lan` request names, when it is http or https; null for anything else. */
    fun targetOf(raw: String?): URL? {
        if (raw.isNullOrBlank()) return null
        val url = runCatching { URL(raw) }.getOrNull() ?: return null
        if (url.protocol != "http" && url.protocol != "https") return null
        if (url.host.isNullOrBlank()) return null
        return url
    }

    /** Runs on the WebView's network thread (shouldInterceptRequest), so blocking here is fine. */
    fun serve(request: WebResourceRequest): WebResourceResponse {
        if (request.method != "GET") return problem(405, "Method Not Allowed")
        val target = targetOf(request.url.getQueryParameter("u")) ?: return problem(400, "Bad Request")
        return try {
            if (!HomeHttp.allHomeAddresses(target.host)) return problem(403, "Forbidden")
            val connection = target.openConnection() as HttpURLConnection
            connection.instanceFollowRedirects = false
            connection.connectTimeout = 15_000
            connection.readTimeout = 60_000
            request.requestHeaders.entries.firstOrNull { it.key.equals("Range", ignoreCase = true) }
                ?.let { connection.setRequestProperty("Range", it.value) }
            val status = connection.responseCode
            // WebResourceResponse refuses 3xx codes; the servers never redirect a song or picture.
            if (status < 200 || status in 300..399) {
                connection.disconnect()
                return problem(502, "Bad Gateway")
            }
            val rawStream = if (status >= 400) connection.errorStream else connection.inputStream
            val body: InputStream = if (rawStream != null) {
                object : FilterInputStream(rawStream) {
                    override fun close() {
                        try {
                            super.close()
                        } finally {
                            runCatching { connection.disconnect() }
                        }
                    }
                }
            } else {
                connection.disconnect()
                ByteArrayInputStream(ByteArray(0))
            }
            val headers = passHeaders.mapNotNull { name -> connection.getHeaderField(name)?.let { name to it } }.toMap()
            val mime = connection.contentType?.substringBefore(';')?.trim()?.ifBlank { null } ?: "application/octet-stream"
            val reason = connection.responseMessage?.ifBlank { null } ?: if (status < 400) "OK" else "Error"
            WebResourceResponse(mime, null, status, reason, headers, body)
        } catch (_: Exception) {
            problem(502, "Bad Gateway")
        }
    }

    private fun problem(status: Int, reason: String) =
        WebResourceResponse("text/plain", "utf-8", status, reason, emptyMap(), ByteArrayInputStream(ByteArray(0)))
}
