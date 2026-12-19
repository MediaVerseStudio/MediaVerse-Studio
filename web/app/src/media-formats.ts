// Audio format capability helpers shared across Library, Now Playing, Flags, and Review.
// MediaVerse Studio is MP3-first, and supports editing tags/lyrics/artwork on all formats
// handled by the sidecar's tag writer (library_media.rs) without extra complexity.

/** Local audio files whose embedded tags, lyrics, and artwork can be read and written directly. */
const EDITABLE_AUDIO_RE = /\.(mp3|flac|m4a|mp4|ogg|opus|wav)$/i;

/** Local audio files the sidecar can decode directly for defect scanning and Lyric AI listening. */
const LISTENABLE_AUDIO_RE = /\.(mp3|flac|wav)$/i;

/** True when `path` is a local audio file that supports embedded lyrics, artwork, and tag edits. */
export function isEditableAudio(path: string): boolean {
  return !path.startsWith("jellyfin:") && EDITABLE_AUDIO_RE.test(path);
}

/** True when `path` is a local audio file that the sidecar can decode directly (MP3, FLAC, WAV). */
export function isListenableAudio(path: string): boolean {
  return !path.startsWith("jellyfin:") && LISTENABLE_AUDIO_RE.test(path);
}
