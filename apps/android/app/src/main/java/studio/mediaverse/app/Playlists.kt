package studio.mediaverse.app

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.text.Normalizer
import kotlin.math.abs

/**
 * Playlists created on the phone (mirrored from web/app/phone/phone-playlists.ts so Android Auto can browse and
 * play them without needing the WebView open). Each entry keeps its ID plus title/artist/album/duration fallback
 * matching in case MediaStore re-numbers files.
 */
object Playlists {
    private const val FILE = "phone_playlists"

    data class Entry(val id: String, val title: String, val artist: String, val album: String, val ms: Long)
    data class Playlist(val id: String, val name: String, val entries: List<Entry>, val updated: Long)

    fun saveRaw(context: Context, json: String) {
        val cleaned = parse(json)
        val array = JSONArray()
        for (p in cleaned) {
            val entries = JSONArray()
            for (e in p.entries) {
                entries.put(
                    JSONObject()
                        .put("id", e.id)
                        .put("title", e.title)
                        .put("artist", e.artist)
                        .put("album", e.album)
                        .put("ms", e.ms),
                )
            }
            array.put(
                JSONObject()
                    .put("id", p.id)
                    .put("name", p.name)
                    .put("entries", entries)
                    .put("updated", p.updated),
            )
        }
        context.applicationContext
            .getSharedPreferences(Profiles.file(context, FILE), Context.MODE_PRIVATE)
            .edit()
            .putString("json", array.toString())
            .apply()
    }

    fun all(context: Context): List<Playlist> {
        val raw = context.applicationContext
            .getSharedPreferences(Profiles.file(context, FILE), Context.MODE_PRIVATE)
            .getString("json", "[]") ?: "[]"
        return parse(raw)
    }

    fun byId(context: Context, id: String): Playlist? = all(context).firstOrNull { it.id == id }

    fun parse(json: String): List<Playlist> {
        val arr = runCatching { JSONArray(json) }.getOrNull() ?: return emptyList()
        val out = ArrayList<Playlist>(arr.length())
        for (i in 0 until arr.length()) {
            val obj = arr.optJSONObject(i) ?: continue
            val id = obj.optString("id").takeIf { it.isNotBlank() } ?: continue
            val name = obj.optString("name").takeIf { it.isNotBlank() } ?: continue
            val entriesArr = obj.optJSONArray("entries") ?: continue
            val entries = ArrayList<Entry>(entriesArr.length())
            for (j in 0 until entriesArr.length()) {
                val e = entriesArr.optJSONObject(j) ?: continue
                val eid = e.optString("id")
                val title = e.optString("title")
                if (eid.isEmpty() && title.isEmpty()) continue
                entries += Entry(
                    id = eid,
                    title = title,
                    artist = e.optString("artist"),
                    album = e.optString("album"),
                    ms = e.optLong("ms", 0L),
                )
            }
            out += Playlist(id, name, entries, obj.optLong("updated", 0L))
        }
        return out.sortedBy { it.name.lowercase() }
    }

    private fun matchKey(text: String): String =
        Normalizer.normalize(text, Normalizer.Form.NFKD)
            .replace(Regex("\\p{M}+"), "")
            .lowercase()
            .replace(Regex("[^a-z0-9]+"), " ")
            .trim()

    fun resolve(playlist: Playlist, library: Library): List<Track> {
        var byKey: Map<String, List<Track>>? = null
        val found = ArrayList<Track>(playlist.entries.size)
        for (entry in playlist.entries) {
            val sameId = entry.id.toLongOrNull()?.let { library.byId[it] }
            if (sameId != null && matchKey(sameId.title) == matchKey(entry.title)) {
                found += sameId
                continue
            }
            val map = byKey ?: buildMap<String, MutableList<Track>> {
                for (song in library.songs) {
                    val artists = setOfNotNull(song.artist, song.albumArtist).filter { it.isNotBlank() }
                    for (artist in artists) {
                        val key = "${matchKey(artist)}\u0000${matchKey(song.title)}"
                        getOrPut(key) { ArrayList() }.add(song)
                    }
                }
            }.also { byKey = it }
            val candidates = map["${matchKey(entry.artist)}\u0000${matchKey(entry.title)}"] ?: continue
            val sameAlbum = candidates.filter { matchKey(it.album ?: "") == matchKey(entry.album) }
            val pool = sameAlbum.ifEmpty { candidates }
            val best = pool.minByOrNull { abs(it.durationMs - entry.ms) }
            if (best != null) found += best
        }
        return found
    }

    enum class SmartKind(val id: String, val title: String, val subtitle: String) {
        RECENT("recent", "Recently played", "The last 100 songs you played"),
        ADDED("added", "Recently added", "The newest 100 songs on the phone"),
        NEVER("never", "Not played yet", "Songs you have not listened to"),
    }

    fun smartTracks(context: Context, library: Library, id: String, limit: Int = 100): List<Track>? {
        val played = PlayStats.timestamps(context)
        return when (id) {
            SmartKind.RECENT.id -> library.songs
                .filter { (played[it.id] ?: 0L) > 0L }
                .sortedByDescending { played[it.id] ?: 0L }
                .take(limit)
            SmartKind.ADDED.id -> library.songs
                .filter { it.added > 0L }
                .sortedByDescending { it.added }
                .take(limit)
            SmartKind.NEVER.id -> library.songs
                .filter { !played.containsKey(it.id) }
            else -> null
        }
    }
}
