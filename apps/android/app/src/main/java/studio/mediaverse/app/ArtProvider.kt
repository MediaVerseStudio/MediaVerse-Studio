package studio.mediaverse.app

import android.content.ContentProvider
import android.content.ContentValues
import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.database.Cursor
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.ParcelFileDescriptor
import android.provider.MediaStore
import androidx.core.content.ContextCompat
import android.util.Size
import java.io.File
import java.io.FileNotFoundException
import java.util.concurrent.ConcurrentHashMap

/**
 * Album covers by song: `content://studio.mediaverse.app.art/track/<id>/<size>`. The notification, the lock screen
 * and Android Auto open covers by address from their own processes, so this is exported; it only ever answers
 * with a JPEG picture of a song's embedded cover, never the music or anything else. Covers are made once per size
 * and kept in the app's cache folder.
 */
class ArtProvider : ContentProvider() {
    override fun onCreate(): Boolean = true

    override fun getType(uri: Uri): String = "image/jpeg"

    override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
        if (mode != "r") throw SecurityException("Covers are read only.")
        val (id, size) = parse(uri) ?: throw FileNotFoundException("Not a cover address.")
        val file = cover(context ?: throw FileNotFoundException(), id, size) ?: throw FileNotFoundException("This song has no cover.")
        return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
    }

    override fun query(uri: Uri, projection: Array<out String>?, selection: String?, selectionArgs: Array<out String>?, sortOrder: String?): Cursor? = null
    override fun insert(uri: Uri, values: ContentValues?): Uri? = null
    override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?): Int = 0
    override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<out String>?): Int = 0

    companion object {
        const val AUTHORITY = "studio.mediaverse.app.art"
        private val SIZES = intArrayOf(96, 192, 320, 512, 800)

        fun uri(trackId: Long, size: Int = 512): Uri = Uri.parse("content://$AUTHORITY/track/$trackId/${fit(size)}")

        /** The nearest kept size at or above `wanted`, so the cache holds a few sizes only. */
        fun fit(wanted: Int): Int = SIZES.firstOrNull { it >= wanted } ?: SIZES.last()

        private fun parse(uri: Uri): Pair<Long, Int>? {
            val parts = uri.pathSegments
            if (uri.authority != AUTHORITY || parts.size != 3 || parts[0] != "track") return null
            val id = parts[1].toLongOrNull() ?: return null
            val size = parts[2].toIntOrNull() ?: return null
            return id to fit(size)
        }

        /** Whether the app may read album folder pictures directly (only via READ_EXTERNAL_STORAGE on Android 11-12; Android 13+ uses embedded art and MediaStore thumbnails without READ_MEDIA_IMAGES). */
        fun canReadImages(context: Context): Boolean {
            if (Build.VERSION.SDK_INT >= 33) return false
            return ContextCompat.checkSelfPermission(context, Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED
        }

        /** Forgets one song's remembered covers (its file was replaced). */
        fun forget(context: Context, trackId: Long) {
            File(context.cacheDir, "covers").listFiles { f -> f.name.startsWith("$trackId-") }?.forEach { it.delete() }
        }

        /** Forgets the songs found to have no cover, so a newly allowed folder picture gets a chance. */
        fun forgetMissing(context: Context) {
            File(context.cacheDir, "covers").listFiles { f -> f.name.endsWith(".none") }?.forEach { it.delete() }
        }

        private val PICTURE_TYPES = setOf("jpg", "jpeg", "png")
        private val FOLDER_NAMES = listOf("cover", "folder", "front", "albumart", "album", "artwork")

        /** The picture file in an album folder that is its cover: cover, folder, front or albumart; else a name saying cover/front. */
        fun pickFolderPicture(names: List<String>): String? {
            val pictures = names.filter { it.substringAfterLast(".", "").lowercase() in PICTURE_TYPES }
            val bare = { n: String -> n.substringBeforeLast(".").lowercase() }
            FOLDER_NAMES.firstNotNullOfOrNull { wanted -> pictures.firstOrNull { bare(it) == wanted } }?.let { return it }
            return pictures.firstOrNull { n -> bare(n).let { ("cover" in it || "front" in it || "folder" in it) && "back" !in it } }
        }

        /** The album folder's own picture for a song with no embedded cover (owner, 2026-11-10), scaled to fit the size. */
        private fun folderPicture(context: Context, trackId: Long, size: Int): Bitmap? {
            if (!canReadImages(context)) return null
            val audio = android.content.ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, trackId)
            val relative = try {
                context.contentResolver.query(audio, arrayOf(MediaStore.MediaColumns.RELATIVE_PATH), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null }
            } catch (_: Exception) {
                null
            } ?: return null
            val dir = File(Environment.getExternalStorageDirectory(), relative)
            val name = pickFolderPicture(dir.list()?.toList() ?: return null) ?: return null
            val path = File(dir, name).path
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeFile(path, bounds)
            if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
            var sample = 1
            while (bounds.outWidth / (sample * 2) >= size && bounds.outHeight / (sample * 2) >= size) sample *= 2
            val full = BitmapFactory.decodeFile(path, BitmapFactory.Options().apply { inSampleSize = sample }) ?: return null
            val scale = size.toFloat() / maxOf(full.width, full.height)
            if (scale >= 1f) return full
            val scaled = Bitmap.createScaledBitmap(full, (full.width * scale).toInt().coerceAtLeast(1), (full.height * scale).toInt().coerceAtLeast(1), true)
            if (scaled !== full) full.recycle()
            return scaled
        }

        /** A "no cover" answer is only trusted briefly: a song synced or re-scanned soon gets another look. */
        private const val NONE_VALID_MS = 5 * 60 * 1000L
        private val locks = ConcurrentHashMap<String, Any>()

        /** The song's own cover: Android's thumbnail, else MediaMetadataRetriever, else direct ID3v2 APIC scan, else the album folder. */
        private fun ownCover(context: Context, trackId: Long, size: Int): Bitmap? {
            val audio = android.content.ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, trackId)
            try {
                val thumb = context.contentResolver.loadThumbnail(audio, Size(size, size), null)
                if (thumb.width > 0 && thumb.height > 0) return thumb
                thumb.recycle()
            } catch (_: Exception) {
            }
            embedded(context, audio, size)?.let { return it }
            readId3Apic(context, audio, size)?.let { return it }
            return folderPicture(context, trackId, size)
        }

        private fun decodeScaled(bytes: ByteArray, offset: Int, length: Int, size: Int): Bitmap? {
            if (length <= 0) return null
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(bytes, offset, length, bounds)
            if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
            var sample = 1
            while (bounds.outWidth / (sample * 2) >= size && bounds.outHeight / (sample * 2) >= size) sample *= 2
            return BitmapFactory.decodeByteArray(bytes, offset, length, BitmapFactory.Options().apply { inSampleSize = sample })
        }

        private fun embedded(context: Context, audio: Uri, size: Int): Bitmap? {
            val retriever = android.media.MediaMetadataRetriever()
            return try {
                retriever.setDataSource(context, audio)
                val bytes = retriever.embeddedPicture ?: return null
                decodeScaled(bytes, 0, bytes.size, size)
            } catch (_: Exception) {
                null
            } finally {
                try { retriever.release() } catch (_: Exception) {}
            }
        }

        /** Direct ID3v2.3/v2.4 APIC frame reader fallback for MP3s that MediaStore / MediaMetadataRetriever skip. */
        private fun readId3Apic(context: Context, audio: Uri, size: Int): Bitmap? {
            return try {
                context.contentResolver.openInputStream(audio)?.use { stream ->
                    val header = ByteArray(10)
                    if (readFully(stream, header, 10) < 10) return null
                    if (header[0] != 'I'.code.toByte() || header[1] != 'D'.code.toByte() || header[2] != '3'.code.toByte()) return null
                    val version = header[3].toInt() and 0xFF
                    if (version != 3 && version != 4) return null
                    val tagSize = ((header[6].toInt() and 0x7F) shl 21) or
                        ((header[7].toInt() and 0x7F) shl 14) or
                        ((header[8].toInt() and 0x7F) shl 7) or
                        (header[9].toInt() and 0x7F)
                    if (tagSize <= 0 || tagSize > 8 * 1024 * 1024) return null
                    val tag = ByteArray(tagSize)
                    val got = readFully(stream, tag, tagSize)
                    if (got < 10) return null
                    var pos = 0
                    val flags = header[5].toInt() and 0xFF
                    if ((flags and 0x40) != 0 && pos + 4 <= got) {
                        val ext = if (version == 4) synchsafe(tag, pos) else bigEndian32(tag, pos)
                        pos += if (version == 4) ext else (ext + 4)
                    }
                    var fallback: Triple<ByteArray, Int, Int>? = null
                    while (pos + 10 <= got) {
                        if (tag[pos].toInt() == 0) break
                        val id = String(tag, pos, 4, Charsets.ISO_8859_1)
                        val frameSize = if (version == 4) synchsafe(tag, pos + 4) else bigEndian32(tag, pos + 4)
                        pos += 10
                        if (frameSize <= 0 || pos + frameSize > got) break
                        if (id == "APIC") {
                            val pic = parseApicImage(tag, pos, frameSize)
                            if (pic != null) {
                                if (pic.first == 3) {
                                    decodeScaled(tag, pic.second, pic.third, size)?.let { return it }
                                } else if (fallback == null || pic.first == 0) {
                                    fallback = Triple(tag, pic.second, pic.third)
                                }
                            }
                        }
                        pos += frameSize
                    }
                    fallback?.let { (buf, off, len) -> decodeScaled(buf, off, len, size) }
                }
            } catch (_: Exception) {
                null
            }
        }

        private fun readFully(stream: java.io.InputStream, buf: ByteArray, len: Int): Int {
            var total = 0
            while (total < len) {
                val n = stream.read(buf, total, len - total)
                if (n <= 0) break
                total += n
            }
            return total
        }

        private fun synchsafe(b: ByteArray, off: Int): Int =
            ((b[off].toInt() and 0x7F) shl 21) or ((b[off + 1].toInt() and 0x7F) shl 14) or
                ((b[off + 2].toInt() and 0x7F) shl 7) or (b[off + 3].toInt() and 0x7F)

        private fun bigEndian32(b: ByteArray, off: Int): Int =
            ((b[off].toInt() and 0xFF) shl 24) or ((b[off + 1].toInt() and 0xFF) shl 16) or
                ((b[off + 2].toInt() and 0xFF) shl 8) or (b[off + 3].toInt() and 0xFF)

        /** Parses an ID3v2 APIC frame body into (pictureType, imageOffset, imageLength). */
        private fun parseApicImage(buf: ByteArray, start: Int, len: Int): Triple<Int, Int, Int>? {
            val end = start + len
            if (len < 6) return null
            val encoding = buf[start].toInt() and 0xFF
            var p = start + 1
            while (p < end && buf[p].toInt() != 0) p++
            p++ // skip NUL after MIME
            if (p >= end) return null
            val picType = buf[p].toInt() and 0xFF
            p++
            if (encoding == 1 || encoding == 2) {
                while (p + 1 < end && !(buf[p].toInt() == 0 && buf[p + 1].toInt() == 0)) p += 2
                p += 2
            } else {
                while (p < end && buf[p].toInt() != 0) p++
                p++
            }
            if (p >= end) return null
            return Triple(picType, p, end - p)
        }

        /** Another song of the same album that has a cover: albums look the same on every song (an orphan track borrows its album's). */
        private fun albumMateCover(context: Context, trackId: Long, size: Int): Bitmap? {
            val audio = android.content.ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, trackId)
            return try {
                val albumId = context.contentResolver.query(audio, arrayOf(MediaStore.Audio.Media.ALBUM_ID), null, null, null)?.use { if (it.moveToFirst()) it.getLong(0) else null } ?: return null
                val mates = ArrayList<Long>()
                context.contentResolver.query(
                    MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, arrayOf(MediaStore.Audio.Media._ID),
                    "${MediaStore.Audio.Media.ALBUM_ID} = ? AND ${MediaStore.Audio.Media._ID} != ?", arrayOf(albumId.toString(), trackId.toString()),
                    "${MediaStore.Audio.Media.TRACK} ASC",
                )?.use { while (it.moveToNext() && mates.size < 40) mates.add(it.getLong(0)) }
                for (mate in mates) ownCover(context, mate, size)?.let { return it }
                null
            } catch (_: Exception) {
                null
            }
        }

        /** The cover file for a song at a size, made on first use; null when neither the song nor its album has one.
         *  Synchronized per track+size with unique temp files so Android Auto, SystemUI and WebView never race. */
        fun cover(context: Context, trackId: Long, size: Int): File? {
            val dir = File(context.cacheDir, "covers").apply { mkdirs() }
            val file = File(dir, "$trackId-$size.jpg")
            if (file.isFile && file.length() > 0) return file
            val key = "$trackId-$size"
            val lock = locks.computeIfAbsent(key) { Any() }
            synchronized(lock) {
                if (file.isFile && file.length() > 0) return file
                val none = File(dir, "$trackId-$size.none")
                if (none.isFile) {
                    if (System.currentTimeMillis() - none.lastModified() < NONE_VALID_MS) return null
                    none.delete()
                }
                val bitmap = ownCover(context, trackId, size) ?: albumMateCover(context, trackId, size)
                if (bitmap == null) {
                    runCatching { none.createNewFile() }
                    return null
                }
                val partial = File(dir, "$trackId-$size-${Thread.currentThread().id}-${System.nanoTime()}.tmp")
                try {
                    partial.outputStream().use { bitmap.compress(Bitmap.CompressFormat.JPEG, 88, it) }
                } finally {
                    bitmap.recycle()
                }
                if (!partial.renameTo(file)) {
                    if (!file.isFile || file.length() == 0L) {
                        runCatching { partial.copyTo(file, overwrite = true) }
                    }
                    partial.delete()
                }
                return if (file.isFile && file.length() > 0) file else null
            }
        }
    }
}
