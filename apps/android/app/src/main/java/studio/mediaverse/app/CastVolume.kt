package studio.mediaverse.app

/** What the phone's volume keys ask of a TV or speaker, in percent. */
object CastVolume {
    /** One point of the device's own scale, as its remote does: bigger steps are too coarse on a loud speaker. */
    const val STEP = 1
    /** Shown by the system's volume panel until the device has said its level. Never sent to the device. */
    const val UNKNOWN_SHOWN = 20
    /** Presses closer together than this add up, even before the device has answered the first. */
    const val RUN_MS = 1500L

    /** A new cast starts no louder than this (0 to 1). */
    const val START_LIMIT = 0.2

    /** The most a new cast may start at: the level last used on this device when that was lower than the limit. */
    fun startLimit(previous: Double?): Double = if (previous != null && previous > 0 && previous < START_LIMIT) previous else START_LIMIT

    /**
     * The level to send after a key press, or null to send nothing: while the device's level is unknown, a step from a
     * guess could make it suddenly loud. [known] is the device's level (0 to 1), [last] what the keys asked for last and
     * [sinceLastMs] how long ago that was.
     */
    fun afterKey(known: Double?, last: Int, sinceLastMs: Long, direction: Int): Int? {
        if (known == null || direction == 0) return null
        val from = if (sinceLastMs < RUN_MS) last else Math.round(known * 100).toInt()
        return (from + if (direction > 0) STEP else -STEP).coerceIn(0, 100)
    }
}
