package studio.mediaverse.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class BrowseTest {
    private val sample = listOf(
        Track(1, "Song One", "Artist A", "Album X", "Artist A", "Rock", 2020, 1, 1, 180_000, "Music/Artist A/Album X/"),
        Track(2, "Song Two", "Artist A", "Album X", "Artist A", "Rock", 2020, 2, 1, 200_000, "Music/Artist A/Album X/"),
        Track(3, "Acoustic Song", "Artist B", "Album Y", "Artist B", "Folk", 2021, 1, 1, 210_000, "Music/Artist B/Album Y/"),
    )

    @Test
    fun playlistsResolveByIdAndByMetadataFallback() {
        val lib = Library(sample)
        val playlist = Playlists.Playlist(
            id = "p1",
            name = "Road Trip",
            updated = 1000L,
            entries = listOf(
                Playlists.Entry("1", "Song One", "Artist A", "Album X", 180_000L),
                Playlists.Entry("999", "Song Two", "Artist A", "Album X", 200_000L),
                Playlists.Entry("888", "Missing Song", "Nobody", "None", 120_000L),
            ),
        )
        val resolved = Playlists.resolve(playlist, lib)
        assertEquals(listOf(1L, 2L), resolved.map { it.id })
    }

    @Test
    fun malformedPlaylistJsonReturnsEmpty() {
        assertTrue(Playlists.parse("not-json").isEmpty())
    }
}
