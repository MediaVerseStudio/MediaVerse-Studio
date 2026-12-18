package studio.mediaverse.app

import org.json.JSONArray
import org.json.JSONObject
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.Inet4Address
import java.net.InetAddress
import java.net.NetworkInterface
import java.net.SocketTimeoutException
import java.net.URL

/**
 * Finds Jellyfin servers on the home network the way Jellyfin's own apps do: the UDP message
 * "who is JellyfinServer?" to port 7359, answered with {"Address":"http://192.168.68.13:8096","Id":"…","Name":"…"}.
 * Sent to 255.255.255.255 and to each Wi-Fi network's own broadcast address (a /22 home network's is
 * 192.168.71.255, not .255; the owner's, 2026-12-17). Same message as the desktop app (electron/jellyfin.js).
 */
object JellyfinDiscovery {
    const val PORT = 7359
    private const val MESSAGE = "who is JellyfinServer?"

    data class Found(val id: String, val name: String, val address: String)

    /** A server's answer, when it names an http(s) address; null for anything else. */
    fun parse(reply: String): Found? {
        val json = runCatching { JSONObject(reply) }.getOrNull() ?: return null
        return accept(json.optString("Id"), json.optString("Name"), json.optString("Address"))
    }

    /** The answer's fields checked: an ID and an http(s) address with a host; a missing name becomes "Jellyfin". */
    fun accept(id: String?, name: String?, address: String?): Found? {
        if (id.isNullOrBlank()) return null
        val base = address?.trim()?.trimEnd('/') ?: return null
        val url = runCatching { URL(base) }.getOrNull() ?: return null
        if (url.protocol != "http" && url.protocol != "https") return null
        if (url.host.isNullOrBlank()) return null
        return Found(id.take(64), name?.trim()?.ifBlank { null }?.take(120) ?: "Jellyfin", base)
    }

    /** Asks the network and gathers answers for `waitMs`. Blocks: call it off the main thread. */
    fun find(waitMs: Int = 2_000): List<Found> {
        val found = LinkedHashMap<String, Found>()
        val payload = MESSAGE.toByteArray(Charsets.UTF_8)
        DatagramSocket().use { socket ->
            socket.broadcast = true
            for (target in targets()) {
                runCatching { socket.send(DatagramPacket(payload, payload.size, target, PORT)) }
            }
            val deadline = System.currentTimeMillis() + waitMs
            val buffer = ByteArray(4096)
            while (true) {
                val left = deadline - System.currentTimeMillis()
                if (left <= 0) break
                socket.soTimeout = left.toInt().coerceAtLeast(1)
                val packet = DatagramPacket(buffer, buffer.size)
                try {
                    socket.receive(packet)
                } catch (_: SocketTimeoutException) {
                    break
                }
                // Only answers from, and addresses on, the home network.
                if (!HomeHttp.isHomeAddress(packet.address)) continue
                val server = parse(String(packet.data, 0, packet.length, Charsets.UTF_8)) ?: continue
                if (runCatching { HomeHttp.allHomeAddresses(URL(server.address).host) }.getOrDefault(false)) found.putIfAbsent(server.id, server)
            }
        }
        return found.values.toList()
    }

    private fun targets(): List<InetAddress> {
        val list = mutableListOf<InetAddress>(InetAddress.getByName("255.255.255.255"))
        runCatching {
            for (iface in NetworkInterface.getNetworkInterfaces().toList()) {
                if (!iface.isUp || iface.isLoopback || iface.isPointToPoint) continue
                for (address in iface.interfaceAddresses) {
                    if (address.address is Inet4Address) address.broadcast?.let { if (it !in list) list += it }
                }
            }
        }
        return list
    }

    fun toJson(servers: List<Found>): JSONArray =
        JSONArray().apply { servers.forEach { put(JSONObject().put("id", it.id).put("name", it.name).put("address", it.address)) } }
}
