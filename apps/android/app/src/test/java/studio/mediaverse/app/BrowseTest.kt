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

    @Test
    fun folderTreeCollapsesCommonRootAndListsSubfoldersAndSongs() {
        val lib = Library(sample)
        assertEquals("Music", lib.folders.rootPath)
        val top = lib.folders.subfolders(lib.folders.rootPath)
        assertEquals(listOf("Artist A", "Artist B"), top.map { it.name })
        assertEquals(2, top[0].trackCount)
        assertEquals(1, top[0].childFolderCount)

        val artistAChildren = lib.folders.subfolders("Music/Artist A")
        assertEquals(listOf("Album X"), artistAChildren.map { it.name })
        assertEquals(listOf(1L, 2L), lib.folders.directSongs("Music/Artist A/Album X").map { it.id })
        assertEquals(listOf(1L, 2L), lib.folders.allSongsUnder("Music/Artist A").map { it.id })
    }
    @Test
    fun carRootKeepsWithinTheTabLimitAndMovesTheRestUnderMore() {
        // A car that shows every tab (or says nothing about the limit beyond six).
        assertEquals(Browse.ALL_TABS to emptyList<String>(), Browse.rootLayout(6))
        assertEquals("root", Browse.rootId(6))
        // Android Auto's default of four (older head units such as 800x480 MIB2): nothing is lost, it moves under More.
        val (top, more) = Browse.rootLayout(4)
        assertEquals(listOf("artists", "albums", "playlists", Browse.MORE), top)
        assertEquals(listOf("folders", "genres", "songs"), more)
        assertEquals("root:4", Browse.rootId(4))
        for (limit in 1..8) {
            val (t, m) = Browse.rootLayout(limit)
            assertTrue("limit $limit shows ${t.size}", t.size <= maxOf(limit, 1))
            assertEquals("limit $limit loses a tab", Browse.ALL_TABS.toSet(), (t.filter { it != Browse.MORE } + m).toSet())
        }
    }
}
