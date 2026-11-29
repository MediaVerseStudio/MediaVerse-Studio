package studio.mediaverse.app

/** The volume rules for casting to a TV or speaker. */
object CastVolume {
    /** Below this percentage a key moves one point, for fine control when quiet; from here up it moves two. */
    const val FINE_BELOW = 20

    /** The percentage one key press leads to from [percent]: one point up to 20, two above it. */
    fun step(percent: Int, up: Boolean): Int {
        val size = if (percent > FINE_BELOW || (up && percent == FINE_BELOW)) 2 else 1
        return (percent + if (up) size else -size).coerceIn(0, 100)
    }
    /** Shown by the system's volume panel until the device has said its level. Never sent to the device. */
    const val UNKNOWN_SHOWN = 20
    /** How long after the device has answered a change before what it reports is believed again. */
    const val HOLD_MS = 3000L
    /** A new cast starts no louder than this (0 to 1). */
    const val START_LIMIT = 0.2

    /** The most a new cast may start at: the level last used on this device when that was lower than the limit. */
    fun startLimit(previous: Double?): Double = if (previous != null && previous > 0 && previous < START_LIMIT) previous else START_LIMIT
}

/**
 * One cast device's volume as the phone's controls see it. A device takes half a second or more to answer, and what it
 * reports meanwhile is the old level. So while someone is changing the volume, their level is the only one that counts:
 * the keys step from it and it is what is shown. Changes are sent one at a time, and only the newest. The device's word
 * is taken again [CastVolume.HOLD_MS] after it has answered the last change. [clock] is milliseconds that only go forward.
 */
class VolumeState(private val clock: () -> Long) {
    private var shown = -1.0
    private var unsent: Double? = null
    private var sending = false
    private var heldUntil = Long.MIN_VALUE

    /** 0 to 1, or null until the device has said its level. */
    @Synchronized
    fun level(): Double? = shown.takeIf { it >= 0 }

    /** A volume key: the new level, or null while the level is unknown (a step from a guess could make it loud). */
    @Synchronized
    fun press(direction: Int): Double? {
        if (shown < 0 || direction == 0) return null
        return choose(CastVolume.step(Math.round(shown * 100).toInt(), direction > 0) / 100.0)
    }

    /** A level the person picked, now waiting to be sent. */
    @Synchronized
    fun choose(level: Double): Double {
        shown = level.coerceIn(0.0, 1.0)
        unsent = shown
        return shown
    }

    /** The level to send now, if one is waiting. [answered] follows when the device has replied, or failed to. */
    @Synchronized
    fun takeToSend(): Double? = unsent?.also {
        unsent = null
        sending = true
    }

    @Synchronized
    fun answered(ok: Boolean) {
        sending = false
        heldUntil = if (ok) clock() + CastVolume.HOLD_MS else Long.MIN_VALUE
    }

    /** What the device reports. True when it was believed. */
    @Synchronized
    fun heard(level: Double): Boolean {
        if (level !in 0.0..1.0 || unsent != null || sending || clock() < heldUntil) return false
        shown = level
        return true
    }
}
