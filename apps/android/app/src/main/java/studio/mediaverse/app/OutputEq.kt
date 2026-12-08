package studio.mediaverse.app

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.media.audiofx.DynamicsProcessing
import android.media.audiofx.Equalizer
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.pow

/**
 * Per-output equalizer + DynamicsProcessing headroom/peak limiter (API 28+, always present at minSdk 30).
 * Keeps car/headphone playback clean:
 *  - Detects the active media-routed output (`getAudioDevicesForAttributes` on API 33+, fallback to output scan).
 *  - Applies automatic pre-amp headroom compensation when EQ bands boost, plus a soft-knee/brickwall limiter
 *    at -0.5 dBFS so neither EQ boosts nor ReplayGain gains hard-clip on Bluetooth / Android Auto / headphones.
 *  - Unregisters both AudioDeviceCallback and Player.Listener cleanly in [detach].
 */
object OutputEq {
    private const val TAG = "MediaVerseEq"
    private const val FILE = "output_eq"

    data class Output(val type: Int, val name: String)

    fun pick(outputs: List<Output>): Output? {
        fun rank(o: Output) = when (o.type) {
            AudioDeviceInfo.TYPE_BLUETOOTH_A2DP, AudioDeviceInfo.TYPE_BLE_HEADSET, AudioDeviceInfo.TYPE_BLE_SPEAKER, AudioDeviceInfo.TYPE_BLE_BROADCAST, AudioDeviceInfo.TYPE_HEARING_AID -> 0
            AudioDeviceInfo.TYPE_USB_HEADSET, AudioDeviceInfo.TYPE_USB_DEVICE, AudioDeviceInfo.TYPE_USB_ACCESSORY -> 1
            AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_LINE_ANALOG, AudioDeviceInfo.TYPE_LINE_DIGITAL -> 2
            AudioDeviceInfo.TYPE_BUILTIN_SPEAKER -> 3
            else -> 9
        }
        return outputs.filter { rank(it) < 9 }.minByOrNull { rank(it) }
    }

    fun pickActiveOrFallback(routed: List<Output>, all: List<Output>): Output? =
        pick(routed) ?: pick(all)

    fun keyOf(o: Output): Pair<String, String> = when (o.type) {
        AudioDeviceInfo.TYPE_BLUETOOTH_A2DP, AudioDeviceInfo.TYPE_BLE_HEADSET, AudioDeviceInfo.TYPE_BLE_SPEAKER, AudioDeviceInfo.TYPE_BLE_BROADCAST, AudioDeviceInfo.TYPE_HEARING_AID ->
            "bt:${o.name.lowercase()}" to "Bluetooth: ${o.name}"
        AudioDeviceInfo.TYPE_USB_HEADSET, AudioDeviceInfo.TYPE_USB_DEVICE, AudioDeviceInfo.TYPE_USB_ACCESSORY -> "usb" to "USB audio"
        AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_LINE_ANALOG, AudioDeviceInfo.TYPE_LINE_DIGITAL -> "wired" to "Wired headphones"
        else -> "speaker" to "Phone speaker"
    }

    fun clampLevels(levels: List<Int>, count: Int, min: Int, max: Int): List<Int> =
        List(count) { i -> (levels.getOrNull(i) ?: 0).coerceIn(min, max) }

    /** Automatic pre-amp attenuation (dB) so positive EQ boosts keep headroom instead of clipping. */
    fun eqPreampDb(levelsMb: List<Int>, enabled: Boolean): Float {
        if (!enabled || levelsMb.isEmpty()) return 0f
        val maxBoostMb = levelsMb.maxOrNull()?.coerceAtLeast(0) ?: 0
        return if (maxBoostMb > 0) -(maxBoostMb / 100f) * 0.6f else 0f
    }

    private val mediaAttributes: AudioAttributes by lazy {
        AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
            .build()
    }

    private var eq: Equalizer? = null
    private var dynamics: DynamicsProcessing? = null
    private var appContext: Context? = null
    private var audioManager: AudioManager? = null
    private var attachedPlayer: ExoPlayer? = null
    private var playerListener: Player.Listener? = null
    private var deviceCallback: AudioDeviceCallback? = null
    private var trackGainDb: Float = 0f

    @Synchronized
    fun attach(context: Context, player: ExoPlayer) {
        detach()
        appContext = context.applicationContext
        audioManager = context.getSystemService(AudioManager::class.java)
        attachedPlayer = player
        val listener = object : Player.Listener {
            override fun onAudioSessionIdChanged(audioSessionId: Int) = build(audioSessionId)
        }
        playerListener = listener
        player.addListener(listener)
        val callback = object : AudioDeviceCallback() {
            override fun onAudioDevicesAdded(addedDevices: Array<out AudioDeviceInfo>) = apply()
            override fun onAudioDevicesRemoved(removedDevices: Array<out AudioDeviceInfo>) = apply()
        }
        deviceCallback = callback
        audioManager?.registerAudioDeviceCallback(callback, Handler(Looper.getMainLooper()))
        build(player.audioSessionId)
    }

    @Synchronized
    fun detach() {
        playerListener?.let { l -> attachedPlayer?.removeListener(l) }
        playerListener = null
        attachedPlayer = null
        deviceCallback?.let { cb -> audioManager?.unregisterAudioDeviceCallback(cb) }
        deviceCallback = null
        runCatching { eq?.release() }
        eq = null
        runCatching { dynamics?.release() }
        dynamics = null
    }

    @Synchronized
    fun setTrackGain(gainDb: Float) {
        trackGainDb = gainDb.coerceIn(-18f, 12f)
        apply()
    }

    @Synchronized
    private fun build(session: Int) {
        runCatching { eq?.release() }
        eq = null
        runCatching { dynamics?.release() }
        dynamics = null
        if (session == 0) return
        eq = runCatching { Equalizer(0, session) }
            .onFailure { Log.i(TAG, "no equalizer: ${it.message}") }
            .getOrNull()
        dynamics = runCatching {
            val config = DynamicsProcessing.Config.Builder(
                DynamicsProcessing.VARIANT_FAVOR_FREQUENCY_RESOLUTION,
                2,
                false, 0,
                false, 0,
                false, 0,
                true,
            ).build()
            val limiter = DynamicsProcessing.Limiter(true, true, 0, 1.0f, 40.0f, 10.0f, -0.5f, 0.0f)
            config.setLimiterAllChannelsTo(limiter)
            DynamicsProcessing(0, session, config).apply { enabled = true }
        }.onFailure { Log.i(TAG, "no dynamics limiter: ${it.message}") }.getOrNull()
        apply()
    }

    private fun current(): Pair<String, String> {
        val am = audioManager
        val routed = if (am != null && Build.VERSION.SDK_INT >= 33) {
            runCatching {
                am.getAudioDevicesForAttributes(mediaAttributes).map { Output(it.type, it.productName?.toString() ?: "") }
            }.getOrDefault(emptyList())
        } else {
            emptyList()
        }
        val all = am?.getDevices(AudioManager.GET_DEVICES_OUTPUTS)?.map { Output(it.type, it.productName?.toString() ?: "") } ?: emptyList()
        return keyOf(pickActiveOrFallback(routed, all) ?: Output(AudioDeviceInfo.TYPE_BUILTIN_SPEAKER, ""))
    }

    private fun prefs() = appContext?.getSharedPreferences(FILE, Context.MODE_PRIVATE)

    private fun saved(key: String): Pair<Boolean, List<Int>> {
        val text = prefs()?.getString(key, null) ?: return false to emptyList()
        val parts = text.split('|')
        return (parts.getOrNull(0) == "1") to (parts.getOrNull(1)?.split(',')?.mapNotNull { it.toIntOrNull() } ?: emptyList())
    }

    @Synchronized
    fun apply() {
        val (key, _) = current()
        val (on, levels) = saved(key)
        var fixed = emptyList<Int>()
        eq?.let { e ->
            runCatching {
                val range = e.bandLevelRange
                fixed = clampLevels(levels, e.numberOfBands.toInt(), range[0].toInt(), range[1].toInt())
                for (band in 0 until e.numberOfBands) e.setBandLevel(band.toShort(), fixed[band].toShort())
                e.enabled = on
            }.onFailure { Log.i(TAG, "equalizer: ${it.message}") }
        }
        val totalGainDb = (trackGainDb + eqPreampDb(fixed, on)).coerceIn(-24f, 12f)
        val dp = dynamics
        if (dp != null) {
            runCatching {
                dp.setInputGainAllChannelsTo(totalGainDb)
                dp.enabled = true
            }.onFailure { Log.i(TAG, "dynamics gain: ${it.message}") }
        } else if (!SleepTimer.isFading()) {
            // Without DynamicsProcessing, never amplify above 1.0 (avoid clipping); still honor attenuation.
            attachedPlayer?.volume = if (totalGainDb < 0f) 10.0.pow(totalGainDb / 20.0).toFloat().coerceIn(0f, 1f) else 1f
        }
    }

    @Synchronized
    fun state(): JSONObject {
        val out = JSONObject()
        val e = eq ?: return out.put("available", false)
        val (key, name) = current()
        val (on, levels) = saved(key)
        val range = e.bandLevelRange
        val count = e.numberOfBands.toInt()
        val hz = JSONArray()
        for (b in 0 until count) hz.put(e.getCenterFreq(b.toShort()) / 1000)
        return out.put("available", true).put("key", key).put("name", name).put("enabled", on)
            .put("min", range[0].toInt()).put("max", range[1].toInt()).put("hz", hz)
            .put("levels", JSONArray(clampLevels(levels, count, range[0].toInt(), range[1].toInt())))
    }

    @Synchronized
    fun set(key: String, enabled: Boolean, levels: List<Int>) {
        if (key != current().first) return
        prefs()?.edit()?.putString(key, (if (enabled) "1" else "0") + "|" + levels.joinToString(","))?.apply()
        apply()
    }
}
