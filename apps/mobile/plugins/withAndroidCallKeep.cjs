const fs = require('node:fs');
const path = require('node:path');
const {
  withAndroidManifest,
  withAndroidStyles,
  withAppBuildGradle,
  withDangerousMod,
  withMainActivity,
  withMainApplication,
} = require('expo/config-plugins');

const NATIVE_CRYPTO_MODULE_KT = `package com.halachat.app

import android.os.Build
import android.util.Base64
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.util.concurrent.Executors
import javax.crypto.Mac
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec
import kotlin.experimental.xor

/**
 * Hardware-accelerated Android PBKDF2-HMAC-SHA256 module for instant (<250ms)
 * 600,000-iteration E2EE PIN key derivation on a background thread without blocking Hermes JS.
 */
class HalaNativeCryptoModule(reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  private val executor = Executors.newSingleThreadExecutor()

  override fun getName(): String = "HalaNativeCrypto"

  @ReactMethod
  fun pbkdf2Sha256(
    passwordBase64: String,
    saltBase64: String,
    iterations: Int,
    keyLenBytes: Int,
    promise: Promise
  ) {
    executor.execute {
      try {
        val passwordBytes = Base64.decode(passwordBase64, Base64.DEFAULT)
        val saltBytes = Base64.decode(saltBase64, Base64.DEFAULT)
        val derived = derivePbkdf2Sha256(passwordBytes, saltBytes, iterations, keyLenBytes)
        promise.resolve(Base64.encodeToString(derived, Base64.NO_WRAP))
      } catch (e: Throwable) {
        promise.reject("PBKDF2_ERROR", e.message ?: "Native PBKDF2 derivation failed", e)
      }
    }
  }

  private fun isPureAscii(bytes: ByteArray): Boolean {
    for (b in bytes) {
      if ((b.toInt() and 0x80) != 0) return false
    }
    return true
  }

  private fun derivePbkdf2Sha256(
    passwordBytes: ByteArray,
    saltBytes: ByteArray,
    iterations: Int,
    keyLenBytes: Int
  ): ByteArray {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && isPureAscii(passwordBytes)) {
      try {
        val passwordChars = CharArray(passwordBytes.size) { i -> Char(passwordBytes[i].toInt() and 0xFF) }
        val spec = PBEKeySpec(passwordChars, saltBytes, iterations, keyLenBytes * 8)
        val skf = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256")
        val out = skf.generateSecret(spec).encoded
        passwordChars.fill('\\u0000')
        spec.clearPassword()
        if (out != null && out.size == keyLenBytes) {
          return out
        }
      } catch (_: Throwable) {
        // Fall through to ART native Mac HmacSHA256 implementation
      }
    }

    val mac = Mac.getInstance("HmacSHA256")
    mac.init(SecretKeySpec(passwordBytes, "HmacSHA256"))
    val hLen = mac.macLength
    val blockCount = (keyLenBytes + hLen - 1) / hLen
    val result = ByteArray(blockCount * hLen)
    val saltBlock = ByteArray(saltBytes.size + 4)
    System.arraycopy(saltBytes, 0, saltBlock, 0, saltBytes.size)

    for (blockIndex in 1..blockCount) {
      saltBlock[saltBytes.size] = (blockIndex ushr 24).toByte()
      saltBlock[saltBytes.size + 1] = (blockIndex ushr 16).toByte()
      saltBlock[saltBytes.size + 2] = (blockIndex ushr 8).toByte()
      saltBlock[saltBytes.size + 3] = blockIndex.toByte()

      var u = mac.doFinal(saltBlock)
      val t = u.copyOf()
      for (iter in 2..iterations) {
        u = mac.doFinal(u)
        for (k in 0 until hLen) {
          t[k] = t[k] xor u[k]
        }
      }
      System.arraycopy(t, 0, result, (blockIndex - 1) * hLen, hLen)
    }

    return result.copyOf(keyLenBytes)
  }
}
`;

const NATIVE_NOTIFICATION_HELPER_KT = `package com.halachat.app

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.MediaPlayer
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import androidx.core.app.ActivityCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.Person
import org.json.JSONObject
import java.util.ArrayDeque
import java.util.concurrent.ConcurrentHashMap
import kotlin.math.abs

/**
 * Native copyright-free Audio Engine for Hala Chat:
 * Loops incoming ringtones & calling/ringback pulses cleanly with Android AudioAttributes,
 * respects system ringer mode & user preferences, and plays instant one-shot previews/pings.
 */
object HalaAudioEngine {
  private val lock = Any()
  private val mainHandler = Handler(Looper.getMainLooper())
  private var callPlayer: MediaPlayer? = null
  private var previewPlayer: MediaPlayer? = null
  private var callAutoStopRunnable: Runnable? = null

  private fun getRawResId(context: Context, resName: String?): Int {
    val clean = resName?.trim().orEmpty().replace(Regex("[^a-zA-Z0-9_]"), "")
    if (clean.isEmpty()) return 0
    return context.resources.getIdentifier(clean, "raw", context.packageName)
  }

  private fun getVibrator(context: Context): Vibrator? {
    return try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        val vm = context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager
        vm?.defaultVibrator
      } else {
        @Suppress("DEPRECATION")
        context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
      }
    } catch (_: Throwable) {
      null
    }
  }

  private fun stopVibrator(context: Context) {
    try {
      getVibrator(context)?.cancel()
    } catch (_: Throwable) {
    }
  }

  private fun triggerPulseVibration(context: Context, pattern: LongArray, repeatIndex: Int) {
    try {
      val vibrator = getVibrator(context) ?: return
      if (!vibrator.hasVibrator()) return
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        vibrator.vibrate(VibrationEffect.createWaveform(pattern, repeatIndex))
      } else {
        @Suppress("DEPRECATION")
        vibrator.vibrate(pattern, repeatIndex)
      }
    } catch (_: Throwable) {
    }
  }

  private fun releasePlayerQuietly(player: MediaPlayer?) {
    if (player == null) return
    try {
      if (player.isPlaying) {
        player.stop()
      }
    } catch (_: Throwable) {
    }
    try {
      player.reset()
      player.release()
    } catch (_: Throwable) {
    }
  }

  fun startIncomingRingtone(context: Context, toneResName: String?, vibrate: Boolean) {
    stopCallAudio(context)
    val appCtx = context.applicationContext
    val am = appCtx.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
    val ringerMode = am?.ringerMode ?: AudioManager.RINGER_MODE_NORMAL
    if (ringerMode == AudioManager.RINGER_MODE_SILENT) return

    if (vibrate) {
      triggerPulseVibration(appCtx, longArrayOf(0, 500, 350, 500, 350, 500), 0)
    }

    if (ringerMode == AudioManager.RINGER_MODE_VIBRATE) return

    val targetName = toneResName?.trim()?.takeIf { it.isNotEmpty() } ?: "hala_call_ringtone"
    var resId = getRawResId(appCtx, targetName)
    if (resId == 0) resId = getRawResId(appCtx, "hala_call_ringtone")
    if (resId == 0) return

    synchronized(lock) {
      try {
        val player = MediaPlayer()
        val uri = Uri.parse("android.resource://" + appCtx.packageName + "/" + resId)
        player.setAudioAttributes(
          AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build()
        )
        player.setDataSource(appCtx, uri)
        player.isLooping = true
        player.prepare()
        player.start()
        callPlayer = player

        val stopper = Runnable { stopCallAudio(appCtx) }
        callAutoStopRunnable = stopper
        mainHandler.postDelayed(stopper, 48_000L)
      } catch (_: Throwable) {
        stopCallAudio(appCtx)
      }
    }
  }

  fun startRingbackTone(context: Context, phase: String, toneResName: String?) {
    stopCallAudio(context)
    val appCtx = context.applicationContext
    val defaultName = if (phase == "calling") "hala_ringback_sonar" else "hala_ringback_pulse"
    val targetName = if (phase == "calling") {
      "hala_ringback_sonar"
    } else {
      toneResName?.trim()?.takeIf { it.isNotEmpty() } ?: defaultName
    }

    var resId = getRawResId(appCtx, targetName)
    if (resId == 0) resId = getRawResId(appCtx, defaultName)
    if (resId == 0) return

    synchronized(lock) {
      try {
        val player = MediaPlayer()
        val uri = Uri.parse("android.resource://" + appCtx.packageName + "/" + resId)
        player.setAudioAttributes(
          AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .build()
        )
        player.setDataSource(appCtx, uri)
        player.isLooping = true
        player.setVolume(0.75f, 0.75f)
        player.prepare()
        player.start()
        callPlayer = player

        val stopper = Runnable { stopCallAudio(appCtx) }
        callAutoStopRunnable = stopper
        mainHandler.postDelayed(stopper, 50_000L)
      } catch (_: Throwable) {
        stopCallAudio(appCtx)
      }
    }
  }

  fun stopCallAudio(context: Context? = null) {
    synchronized(lock) {
      callAutoStopRunnable?.let { mainHandler.removeCallbacks(it) }
      callAutoStopRunnable = null
      releasePlayerQuietly(callPlayer)
      callPlayer = null
    }
    if (context != null) {
      stopVibrator(context.applicationContext)
    }
  }

  fun stopOneShot() {
    synchronized(lock) {
      releasePlayerQuietly(previewPlayer)
      previewPlayer = null
    }
  }

  fun playOneShotTone(context: Context, resName: String?, vibrate: Boolean) {
    stopOneShot()
    val appCtx = context.applicationContext
    if (vibrate) {
      triggerPulseVibration(appCtx, longArrayOf(0, 70), -1)
    }

    val am = appCtx.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
    if (am != null && am.ringerMode != AudioManager.RINGER_MODE_NORMAL) {
      return
    }

    val clean = resName?.trim()?.takeIf { it.isNotEmpty() } ?: "hala_message_tone"
    var resId = getRawResId(appCtx, clean)
    if (resId == 0) resId = getRawResId(appCtx, "hala_message_tone")
    if (resId == 0) return

    synchronized(lock) {
      try {
        val player = MediaPlayer()
        val uri = Uri.parse("android.resource://" + appCtx.packageName + "/" + resId)
        player.setAudioAttributes(
          AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION_COMMUNICATION_INSTANT)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build()
        )
        player.setDataSource(appCtx, uri)
        player.isLooping = false
        player.setOnCompletionListener { mp ->
          synchronized(lock) {
            if (previewPlayer === mp) {
              previewPlayer = null
            }
          }
          releasePlayerQuietly(mp)
        }
        player.prepare()
        player.start()
        previewPlayer = player
      } catch (_: Throwable) {
        stopOneShot()
      }
    }
  }
}

/**
 * Native Android Notification, CallStyle, Full-Screen Intent, Preference & Screen Wake-Up engine.
 * Runs in <10ms in foreground, background, and killed/screen-off states without waiting
 * for the JS runtime to boot.
 */
object HalaNotificationHelper {
  const val CHANNEL_MESSAGES = "hala_messages_v6"
  const val CHANNEL_CALLS = "hala_calls_v6"
  const val CHANNEL_STORIES = "hala_stories_v6"

  private const val PREFS_FILE = "hala_notif_prefs"
  private const val PREFS_KEY_JSON = "prefs_json"

  const val EXTRA_CHAT_ID = "hala_chat_id"
  const val EXTRA_CALL_ID = "hala_call_id"
  const val EXTRA_STORY_ID = "hala_story_id"
  const val EXTRA_CALL_ACTION = "hala_call_action"
  const val EXTRA_INCOMING_CALL = "hala_incoming_call"
  const val ACTION_CALL_DECLINE = "com.halachat.app.ACTION_CALL_DECLINE"

  private val LEGACY_CHANNELS = arrayOf(
    "hala_messages",
    "hala_messages_v2",
    "hala_messages_v3",
    "hala_messages_v4",
    "hala_messages_v5",
    "hala_calls",
    "hala_calls_v2",
    "hala_calls_v3",
    "hala_calls_v4",
    "hala_calls_v5"
  )

  private const val CALL_NOTIFICATION_BASE_ID = 90000
  private const val MESSAGE_NOTIFICATION_BASE_ID = 10000
  private const val STORY_NOTIFICATION_BASE_ID = 55000
  private const val ACTIVE_CALL_DEDUPE_WINDOW_MS = 35_000L

  @Volatile
  var activeChatId: String? = null

  @Volatile
  var isAppInForeground: Boolean = false

  @Volatile
  private var activeRingingCallId: String? = null

  @Volatile
  private var activeRingingCallStartedAt: Long = 0L

  private data class CachedMessage(val sender: String, val body: String, val timestamp: Long)
  private val chatMessageStacks = ConcurrentHashMap<String, ArrayDeque<CachedMessage>>()

  data class NotifPrefs(
    val messagesEnabled: Boolean = true,
    val messageTone: String = "hala_message_tone",
    val groupMode: String = "all",
    val groupTone: String = "hala_group_tritone",
    val storiesEnabled: Boolean = true,
    val callsEnabled: Boolean = true,
    val callTone: String = "hala_call_ringtone",
    val ringbackTone: String = "hala_ringback_pulse",
    val vibrationEnabled: Boolean = true,
    val highPriorityWake: Boolean = true,
    val lockscreenPrivacy: String = "public",
    val mutedChatIds: Map<String, Long> = emptyMap()
  )

  fun savePrefsJson(context: Context, jsonStr: String) {
    try {
      context.applicationContext
        .getSharedPreferences(PREFS_FILE, Context.MODE_PRIVATE)
        .edit()
        .putString(PREFS_KEY_JSON, jsonStr)
        .apply()
    } catch (_: Throwable) {
    }
  }

  fun readPrefs(context: Context): NotifPrefs {
    return try {
      val raw = context.applicationContext
        .getSharedPreferences(PREFS_FILE, Context.MODE_PRIVATE)
        .getString(PREFS_KEY_JSON, null)
      if (raw.isNullOrBlank()) return NotifPrefs()
      val obj = JSONObject(raw)
      val mutedMap = HashMap<String, Long>()
      val mutedObj = obj.optJSONObject("mutedChatIds")
      if (mutedObj != null) {
        val keys = mutedObj.keys()
        while (keys.hasNext()) {
          val k = keys.next()
          mutedMap[k] = mutedObj.optLong(k, 0L)
        }
      }
      NotifPrefs(
        messagesEnabled = obj.optBoolean("messagesEnabled", true),
        messageTone = obj.optString("messageTone", "hala_message_tone").ifBlank { "hala_message_tone" },
        groupMode = obj.optString("groupMode", "all").ifBlank { "all" },
        groupTone = obj.optString("groupTone", "hala_group_tritone").ifBlank { "hala_group_tritone" },
        storiesEnabled = obj.optBoolean("storiesEnabled", true),
        callsEnabled = obj.optBoolean("callsEnabled", true),
        callTone = obj.optString("callTone", "hala_call_ringtone").ifBlank { "hala_call_ringtone" },
        ringbackTone = obj.optString("ringbackTone", "hala_ringback_pulse").ifBlank { "hala_ringback_pulse" },
        vibrationEnabled = obj.optBoolean("vibrationEnabled", true),
        highPriorityWake = obj.optBoolean("highPriorityWake", true),
        lockscreenPrivacy = obj.optString("lockscreenPrivacy", "public").ifBlank { "public" },
        mutedChatIds = mutedMap
      )
    } catch (_: Throwable) {
      NotifPrefs()
    }
  }

  private fun isChatMuted(prefs: NotifPrefs, chatId: String): Boolean {
    if (chatId.isEmpty()) return false
    val until = prefs.mutedChatIds[chatId] ?: return false
    if (until == -1L) return true
    return until > System.currentTimeMillis()
  }

  private fun getRawSoundUri(context: Context, resName: String): Uri? {
    val clean = resName.trim().replace(Regex("[^a-zA-Z0-9_]"), "")
    if (clean.isEmpty()) return null
    val resId = context.resources.getIdentifier(clean, "raw", context.packageName)
    if (resId == 0) return null
    return Uri.parse("android.resource://" + context.packageName + "/" + resId)
  }

  fun canUseFullScreenIntent(context: Context): Boolean {
    if (Build.VERSION.SDK_INT >= 34) {
      return try {
        val nm = context.getSystemService(NotificationManager::class.java)
        nm != null && nm.canUseFullScreenIntent()
      } catch (_: Throwable) {
        false
      }
    }
    return true
  }

  fun hasNotificationPermission(context: Context): Boolean {
    if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) {
      return false
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      return ActivityCompat.checkSelfPermission(
        context,
        Manifest.permission.POST_NOTIFICATIONS
      ) == PackageManager.PERMISSION_GRANTED
    }
    return true
  }

  @Suppress("DEPRECATION")
  fun wakeScreen(context: Context, durationMs: Long) {
    try {
      val appCtx = context.applicationContext
      val pm = appCtx.getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return
      val km = appCtx.getSystemService(Context.KEYGUARD_SERVICE) as? android.app.KeyguardManager
      val isLocked = km?.isKeyguardLocked == true
      if (pm.isInteractive && !isLocked) return

      val safeDuration = durationMs.coerceIn(2_500L, 15_000L)
      try {
        val wl = pm.newWakeLock(
          PowerManager.FULL_WAKE_LOCK or
            PowerManager.ACQUIRE_CAUSES_WAKEUP or
            PowerManager.ON_AFTER_RELEASE,
          "HalaChat:ScreenWakeLock"
        )
        wl.setReferenceCounted(false)
        wl.acquire(safeDuration)
      } catch (_: Throwable) {
        val fallback = pm.newWakeLock(
          PowerManager.SCREEN_BRIGHT_WAKE_LOCK or
            PowerManager.ACQUIRE_CAUSES_WAKEUP or
            PowerManager.ON_AFTER_RELEASE,
          "HalaChat:FallbackWakeLock"
        )
        fallback.setReferenceCounted(false)
        fallback.acquire(safeDuration.coerceAtMost(10_000L))
      }
    } catch (_: Throwable) {
      // Ignore OEM wake lock restrictions cleanly
    }
  }

  fun ensureChannels(context: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val manager = context.getSystemService(NotificationManager::class.java) ?: return
    val prefs = readPrefs(context)

    val hasCurrentChannels =
      manager.getNotificationChannel(CHANNEL_MESSAGES) != null &&
        manager.getNotificationChannel(CHANNEL_CALLS) != null &&
        manager.getNotificationChannel(CHANNEL_STORIES) != null
    if (!hasCurrentChannels) {
      for (legacyId in LEGACY_CHANNELS) {
        try {
          manager.deleteNotificationChannel(legacyId)
        } catch (_: Throwable) {
        }
      }
    }

    val visibility = if (prefs.lockscreenPrivacy == "private") {
      NotificationCompat.VISIBILITY_PRIVATE
    } else {
      NotificationCompat.VISIBILITY_PUBLIC
    }

    val msgTone = getRawSoundUri(context, prefs.messageTone) ?: getRawSoundUri(context, "hala_message_tone")
    val messagesChannel = NotificationChannel(
      CHANNEL_MESSAGES,
      "Hala Messages",
      NotificationManager.IMPORTANCE_HIGH
    ).apply {
      description = "New chat messages, voice notes, and mentions"
      enableLights(true)
      lightColor = Color.parseColor("#087F75")
      enableVibration(prefs.vibrationEnabled)
      vibrationPattern = if (prefs.vibrationEnabled) longArrayOf(0, 180, 100, 180) else longArrayOf(0)
      setShowBadge(true)
      lockscreenVisibility = visibility
      if (msgTone != null) {
        val msgAttrs = AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_NOTIFICATION_COMMUNICATION_INSTANT)
          .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
          .build()
        setSound(msgTone, msgAttrs)
      }
    }
    manager.createNotificationChannel(messagesChannel)

    val storiesChannel = NotificationChannel(
      CHANNEL_STORIES,
      "Hala Stories & Moments",
      NotificationManager.IMPORTANCE_HIGH
    ).apply {
      description = "Friends' new Stories and Glimpses"
      enableLights(true)
      lightColor = Color.parseColor("#F5C451")
      enableVibration(prefs.vibrationEnabled)
      vibrationPattern = if (prefs.vibrationEnabled) longArrayOf(0, 140, 80, 140) else longArrayOf(0)
      setShowBadge(true)
      lockscreenVisibility = visibility
      if (msgTone != null) {
        val storyAttrs = AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_NOTIFICATION_COMMUNICATION_INSTANT)
          .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
          .build()
        setSound(msgTone, storyAttrs)
      }
    }
    manager.createNotificationChannel(storiesChannel)

    // Calls channel keeps sound silent on channel-level so HalaAudioEngine dynamically plays
    // the user's selected copyright-free ringtone cleanly without double audio on Android 8+.
    val callsChannel = NotificationChannel(
      CHANNEL_CALLS,
      "Hala Incoming Calls",
      NotificationManager.IMPORTANCE_HIGH
    ).apply {
      description = "Full-screen incoming voice and video calls"
      enableLights(true)
      lightColor = Color.parseColor("#087F75")
      enableVibration(false)
      setSound(null, null)
      setShowBadge(true)
      lockscreenVisibility = NotificationCompat.VISIBILITY_PUBLIC
    }
    manager.createNotificationChannel(callsChannel)
  }

  fun showMessageNotification(
    context: Context,
    senderName: String?,
    rawBody: String?,
    chatId: String?,
    messageId: String?,
    messageType: String?,
    isGroup: Boolean = false
  ) {
    val cleanChatId = chatId?.trim().orEmpty()
    if (isAppInForeground && cleanChatId.isNotEmpty() && activeChatId == cleanChatId) {
      return
    }

    val prefs = readPrefs(context)
    if (!prefs.messagesEnabled) return
    if (isChatMuted(prefs, cleanChatId)) return
    if (isGroup && prefs.groupMode == "off") return

    ensureChannels(context)
    if (!hasNotificationPermission(context)) {
      return
    }

    if (prefs.highPriorityWake) {
      wakeScreen(context, 4_500L)
    }

    val safeSender = senderName?.trim().takeUnless { it.isNullOrEmpty() } ?: "Hala Chat"
    val safeBody = formatSafeNotificationBody(rawBody, messageType)
    val stackKey = if (cleanChatId.isNotEmpty()) cleanChatId else (messageId?.trim().orEmpty().ifEmpty { "hala_general" })
    val notificationId = computeChatNotificationId(cleanChatId, stackKey)

    val stack = chatMessageStacks.computeIfAbsent(stackKey) { ArrayDeque() }
    synchronized(stack) {
      stack.addLast(CachedMessage(safeSender, safeBody, System.currentTimeMillis()))
      while (stack.size > 5) {
        stack.removeFirst()
      }
    }

    val openIntent = Intent(context, MainActivity::class.java).apply {
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
      if (cleanChatId.isNotEmpty()) {
        putExtra(EXTRA_CHAT_ID, cleanChatId)
      }
    }

    val immutableFlags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    val contentIntent = PendingIntent.getActivity(context, notificationId, openIntent, immutableFlags)

    val mePerson = Person.Builder().setName("You").build()
    val style = NotificationCompat.MessagingStyle(mePerson)
    synchronized(stack) {
      for (entry in stack) {
        val senderPerson = Person.Builder().setName(entry.sender).setImportant(true).build()
        style.addMessage(entry.body, entry.timestamp, senderPerson)
      }
    }

    val isPrivate = prefs.lockscreenPrivacy == "private"
    val toneName = if (isGroup) prefs.groupTone else prefs.messageTone
    val msgTone = getRawSoundUri(context, toneName) ?: getRawSoundUri(context, "hala_message_tone")

    val builder = NotificationCompat.Builder(context, CHANNEL_MESSAGES)
      .setSmallIcon(R.drawable.ic_hala_notification)
      .setColor(Color.parseColor("#087F75"))
      .setContentTitle(safeSender)
      .setContentText(safeBody)
      .setStyle(style)
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setCategory(NotificationCompat.CATEGORY_MESSAGE)
      .setVisibility(if (isPrivate) NotificationCompat.VISIBILITY_PRIVATE else NotificationCompat.VISIBILITY_PUBLIC)
      .setAutoCancel(true)
      .setContentIntent(contentIntent)

    if (isPrivate) {
      val publicNotif = NotificationCompat.Builder(context, CHANNEL_MESSAGES)
        .setSmallIcon(R.drawable.ic_hala_notification)
        .setColor(Color.parseColor("#087F75"))
        .setContentTitle("Hala Chat")
        .setContentText("New encrypted message")
        .build()
      builder.setPublicVersion(publicNotif)
    }

    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
      if (prefs.vibrationEnabled) {
        builder.setVibrate(longArrayOf(0, 180, 100, 180))
      }
      builder.setLights(Color.parseColor("#087F75"), 600, 1000)
      if (msgTone != null) {
        builder.setSound(msgTone)
      }
    } else if (isGroup && prefs.groupTone != prefs.messageTone) {
      // Play distinct copyright-free group chime on top/parallel only if custom group tone chosen
      HalaAudioEngine.playOneShotTone(context, prefs.groupTone, prefs.vibrationEnabled)
    }

    try {
      NotificationManagerCompat.from(context).notify(notificationId, builder.build())
    } catch (_: Throwable) {
    }
  }

  fun showStoryNotification(
    context: Context,
    senderName: String?,
    rawBody: String?,
    storyId: String?,
    mediaType: String?
  ) {
    if (isAppInForeground) {
      return
    }
    val prefs = readPrefs(context)
    if (!prefs.storiesEnabled) return

    ensureChannels(context)
    if (!hasNotificationPermission(context)) {
      return
    }

    if (prefs.highPriorityWake) {
      wakeScreen(context, 4_000L)
    }

    val cleanStoryId = storyId?.trim().orEmpty().ifEmpty { "story_" + System.currentTimeMillis() }
    val safeSender = senderName?.trim().takeUnless { it.isNullOrEmpty() } ?: "Hala Story"
    val safeBody = rawBody?.trim().takeUnless { it.isNullOrEmpty() }
      ?: if ("video".equals(mediaType?.trim(), ignoreCase = true)) {
        "\\uD83C\\uDFA5 Shared a new Story"
      } else {
        "\\uD83D\\uDCF8 Shared a new Story"
      }

    val notificationId = STORY_NOTIFICATION_BASE_ID + (abs(cleanStoryId.hashCode()) % 20_000) + 1
    val openIntent = Intent(context, MainActivity::class.java).apply {
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
      putExtra(EXTRA_STORY_ID, cleanStoryId)
    }
    val immutableFlags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    val contentIntent = PendingIntent.getActivity(context, notificationId, openIntent, immutableFlags)

    val isPrivate = prefs.lockscreenPrivacy == "private"
    val msgTone = getRawSoundUri(context, prefs.messageTone) ?: getRawSoundUri(context, "hala_message_tone")
    val builder = NotificationCompat.Builder(context, CHANNEL_STORIES)
      .setSmallIcon(R.drawable.ic_hala_notification)
      .setColor(Color.parseColor("#087F75"))
      .setContentTitle(safeSender)
      .setContentText(safeBody)
      .setStyle(NotificationCompat.BigTextStyle().bigText(safeBody))
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setCategory(NotificationCompat.CATEGORY_SOCIAL)
      .setVisibility(if (isPrivate) NotificationCompat.VISIBILITY_PRIVATE else NotificationCompat.VISIBILITY_PUBLIC)
      .setAutoCancel(true)
      .setContentIntent(contentIntent)

    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
      if (prefs.vibrationEnabled) {
        builder.setVibrate(longArrayOf(0, 180, 100, 180))
      }
      builder.setLights(Color.parseColor("#087F75"), 600, 1000)
      if (msgTone != null) {
        builder.setSound(msgTone)
      }
    }

    try {
      NotificationManagerCompat.from(context).notify(notificationId, builder.build())
    } catch (_: Throwable) {
    }
  }

  fun showIncomingCallNotification(
    context: Context,
    callerName: String?,
    callType: String?,
    callId: String?
  ) {
    val prefs = readPrefs(context)
    if (!prefs.callsEnabled) return

    ensureChannels(context)
    wakeScreen(context, 12_000L)

    val cleanCallId = callId?.trim().orEmpty()
    val now = System.currentTimeMillis()
    if (
      cleanCallId.isNotEmpty() &&
      cleanCallId == activeRingingCallId &&
      (now - activeRingingCallStartedAt) < ACTIVE_CALL_DEDUPE_WINDOW_MS
    ) {
      return
    }
    activeRingingCallId = cleanCallId
    activeRingingCallStartedAt = now

    // Start copyright-free looping Hala ringtone immediately when push arrives
    HalaAudioEngine.startIncomingRingtone(context, prefs.callTone, prefs.vibrationEnabled)

    if (!hasNotificationPermission(context)) {
      return
    }

    val isVideo = "video".equals(callType?.trim(), ignoreCase = true)
    val safeCaller = callerName?.trim().takeUnless { it.isNullOrEmpty() } ?: "Hala Contact"
    val subtitle = if (isVideo) "Incoming Hala Video Call" else "Incoming Hala Voice Call"
    val notificationId = computeCallNotificationId(cleanCallId)
    val immutableFlags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE

    val fullScreenIntent = Intent(context, MainActivity::class.java).apply {
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
      putExtra(EXTRA_INCOMING_CALL, true)
      putExtra(EXTRA_CALL_ACTION, "open")
      if (cleanCallId.isNotEmpty()) putExtra(EXTRA_CALL_ID, cleanCallId)
    }
    val fullScreenPendingIntent = PendingIntent.getActivity(
      context,
      notificationId + 1,
      fullScreenIntent,
      immutableFlags
    )

    val answerIntent = Intent(context, MainActivity::class.java).apply {
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
      putExtra(EXTRA_INCOMING_CALL, true)
      putExtra(EXTRA_CALL_ACTION, "answer")
      if (cleanCallId.isNotEmpty()) putExtra(EXTRA_CALL_ID, cleanCallId)
    }
    val answerPendingIntent = PendingIntent.getActivity(
      context,
      notificationId + 2,
      answerIntent,
      immutableFlags
    )

    val declineIntent = Intent(context, HalaCallActionReceiver::class.java).apply {
      action = ACTION_CALL_DECLINE
      if (cleanCallId.isNotEmpty()) putExtra(EXTRA_CALL_ID, cleanCallId)
    }
    val declinePendingIntent = PendingIntent.getBroadcast(
      context,
      notificationId + 3,
      declineIntent,
      immutableFlags
    )

    val callerPerson = Person.Builder()
      .setName(safeCaller)
      .setImportant(true)
      .build()

    val builder = NotificationCompat.Builder(context, CHANNEL_CALLS)
      .setSmallIcon(R.drawable.ic_hala_notification)
      .setColor(Color.parseColor("#087F75"))
      .setContentTitle(safeCaller)
      .setContentText(subtitle)
      .setPriority(NotificationCompat.PRIORITY_MAX)
      .setCategory(NotificationCompat.CATEGORY_CALL)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setOngoing(true)
      .setAutoCancel(false)
      .setOnlyAlertOnce(false)
      .setTimeoutAfter(45_000L)
      .setContentIntent(fullScreenPendingIntent)
      .setFullScreenIntent(fullScreenPendingIntent, true)

    try {
      val callStyle = NotificationCompat.CallStyle.forIncomingCall(
        callerPerson,
        declinePendingIntent,
        answerPendingIntent
      ).setIsVideo(isVideo)
      builder.setStyle(callStyle)
    } catch (_: Throwable) {
      builder
        .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Decline", declinePendingIntent)
        .addAction(android.R.drawable.ic_menu_call, "Answer", answerPendingIntent)
    }

    val notification = builder.build()
    notification.flags = notification.flags or Notification.FLAG_INSISTENT

    try {
      NotificationManagerCompat.from(context).notify(notificationId, notification)
    } catch (_: Throwable) {
    }
  }

  fun cancelChatNotification(context: Context, chatId: String?) {
    val cleanChatId = chatId?.trim().orEmpty()
    if (cleanChatId.isEmpty()) return
    chatMessageStacks.remove(cleanChatId)
    try {
      NotificationManagerCompat.from(context).cancel(computeChatNotificationId(cleanChatId, cleanChatId))
    } catch (_: Throwable) {
    }
  }

  fun cancelCallNotification(context: Context, callId: String?) {
    val cleanCallId = callId?.trim().orEmpty()
    if (cleanCallId.isEmpty() || cleanCallId == activeRingingCallId) {
      activeRingingCallId = null
      activeRingingCallStartedAt = 0L
    }
    HalaAudioEngine.stopCallAudio(context)
    try {
      val manager = NotificationManagerCompat.from(context)
      if (cleanCallId.isNotEmpty()) {
        manager.cancel(computeCallNotificationId(cleanCallId))
      } else {
        manager.cancel(CALL_NOTIFICATION_BASE_ID)
      }
    } catch (_: Throwable) {
    }
  }

  private fun computeChatNotificationId(chatId: String, fallbackKey: String): Int {
    val key = chatId.ifEmpty { fallbackKey }
    return MESSAGE_NOTIFICATION_BASE_ID + (abs(key.hashCode()) % 30_000) + 1
  }

  private fun computeCallNotificationId(callId: String): Int {
    if (callId.isEmpty()) return CALL_NOTIFICATION_BASE_ID
    return CALL_NOTIFICATION_BASE_ID + (abs(callId.hashCode()) % 9_000) + 1
  }

  private fun formatSafeNotificationBody(rawBody: String?, messageType: String?): String {
    val trimmed = rawBody?.trim().orEmpty()
    if (trimmed.isNotEmpty() && !looksLikeCiphertext(trimmed)) {
      return trimmed.take(180)
    }
    return when (messageType?.lowercase()) {
      "voice" -> "\\uD83C\\uDFA4 Voice message"
      "image" -> "\\uD83D\\uDCF7 Photo"
      "video" -> "\\uD83C\\uDFA5 Video"
      "file" -> "\\uD83D\\uDCCE File"
      "location" -> "\\uD83D\\uDCCD Location"
      "sticker" -> "\\u2728 Sticker"
      "poll" -> "\\uD83D\\uDCCA Poll"
      else -> "New encrypted message"
    }
  }

  private fun looksLikeCiphertext(text: String): Boolean {
    val t = text.trim()
    if (t.startsWith("{") && (t.contains("\\"iv\\"") || t.contains("\\"ciphertext\\"") || t.contains("\\"ct\\""))) {
      return true
    }
    if (
      t.startsWith("e2ee:", ignoreCase = true) ||
      t.startsWith("ENC:", ignoreCase = true) ||
      t.startsWith("v1:", ignoreCase = true)
    ) {
      return true
    }
    if (t.length >= 40 && !t.contains(" ") && t.matches(Regex("^[A-Za-z0-9+/=._:-]+$"))) {
      return true
    }
    return false
  }
}
`;

const NATIVE_CALL_ACTION_RECEIVER_KT = `package com.halachat.app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Handles Decline button taps directly from the Android CallStyle notification
 * or lockscreen without opening the app UI.
 */
class HalaCallActionReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent?) {
    if (intent?.action != HalaNotificationHelper.ACTION_CALL_DECLINE) return
    val callId = intent.getStringExtra(HalaNotificationHelper.EXTRA_CALL_ID)?.trim().orEmpty()
    HalaNotificationHelper.cancelCallNotification(context, callId)
    if (callId.isNotEmpty()) {
      HalaNotificationModule.dispatchOrQueueAction(null, callId, "decline")
    }
  }
}
`;

const NATIVE_FCM_SERVICE_KT = `package com.halachat.app

import com.google.firebase.messaging.RemoteMessage
import io.invertase.firebase.messaging.ReactNativeFirebaseMessagingService

/**
 * High-priority native FCM receiver for Android:
 * Intercepts Cloud Function data-only pushes in foreground, background, and killed/screen-off
 * states to immediately wake the screen and display native CallStyle / MessagingStyle
 * notifications with Hala's bundled custom copyright-free tones, then delegates to RNFB Messaging.
 */
class HalaFirebaseMessagingService : ReactNativeFirebaseMessagingService() {

  override fun onNewToken(token: String) {
    super.onNewToken(token)
  }

  override fun onMessageReceived(remoteMessage: RemoteMessage) {
    try {
      val data = remoteMessage.data
      val notification = remoteMessage.notification
      val payloadType = data["type"]?.trim().orEmpty()
      val callId = data["callId"]?.trim().orEmpty()
      val isCallPush = payloadType.equals("call", ignoreCase = true) || callId.isNotEmpty()

      if (isCallPush) {
        val callerName = data["callerName"]?.trim().takeUnless { it.isNullOrEmpty() }
          ?: notification?.body?.replace("Call from ", "")?.trim()
          ?: "Hala Contact"
        val callType = data["callType"]?.trim().takeUnless { it.isNullOrEmpty() } ?: "voice"
        HalaNotificationHelper.showIncomingCallNotification(
          applicationContext,
          callerName,
          callType,
          callId
        )
      } else if (payloadType.equals("story", ignoreCase = true)) {
        val senderName = data["senderName"]?.trim().takeUnless { it.isNullOrEmpty() }
          ?: notification?.title
          ?: "Hala Story"
        val body = data["body"]?.trim().takeUnless { it.isNullOrEmpty() }
          ?: notification?.body
        val storyId = data["storyId"]?.trim()
        val mediaType = data["mediaType"]?.trim()
        HalaNotificationHelper.showStoryNotification(
          applicationContext,
          senderName,
          body,
          storyId,
          mediaType
        )
      } else {
        val senderName = data["senderName"]?.trim().takeUnless { it.isNullOrEmpty() }
          ?: notification?.title
          ?: "Hala Chat"
        val body = data["body"]?.trim().takeUnless { it.isNullOrEmpty() }
          ?: notification?.body
        val chatId = data["chatId"]?.trim()
        val messageId = data["messageId"]?.trim()
        val messageType = data["messageType"]?.trim()
        val isGroup = payloadType.equals("group", ignoreCase = true) ||
          "group".equals(data["chatType"]?.trim(), ignoreCase = true)

        if (!chatId.isNullOrEmpty() || !body.isNullOrEmpty() || notification != null) {
          HalaNotificationHelper.showMessageNotification(
            applicationContext,
            senderName,
            body,
            chatId,
            messageId,
            messageType,
            isGroup
          )
        }
      }
    } catch (_: Throwable) {
      // Never block ReactNativeFirebaseMessagingService dispatch
    }

    super.onMessageReceived(remoteMessage)
  }
}
`;

const NATIVE_NOTIFICATION_MODULE_KT = `package com.halachat.app

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule

/**
 * React Native bridge exposing Android native notification channels, copyright-free audio playback,
 * notification prefs/mute persistence, CallStyle cancellation, foreground active-chat suppression,
 * Android 14+ full-screen call intent settings, and deep-link tap/Answer/Decline action delivery.
 */
class HalaNotificationModule(private val reactCtx: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactCtx) {

  companion object {
    @Volatile
    private var activeReactContext: ReactApplicationContext? = null

    @Volatile
    private var pendingChatId: String? = null

    @Volatile
    private var pendingCallId: String? = null

    @Volatile
    private var pendingCallAction: String? = null

    @Volatile
    private var pendingStoryId: String? = null

    fun handleIncomingIntent(intent: Intent?) {
      if (intent == null) return
      val chatId = intent.getStringExtra(HalaNotificationHelper.EXTRA_CHAT_ID)?.trim()
      val callId = intent.getStringExtra(HalaNotificationHelper.EXTRA_CALL_ID)?.trim()
      val storyId = intent.getStringExtra(HalaNotificationHelper.EXTRA_STORY_ID)?.trim()
      val callAction = intent.getStringExtra(HalaNotificationHelper.EXTRA_CALL_ACTION)?.trim()
      if (!chatId.isNullOrEmpty() || !callId.isNullOrEmpty() || !storyId.isNullOrEmpty()) {
        dispatchOrQueueAction(chatId, callId, callAction, storyId)
      }
    }

    fun dispatchOrQueueAction(
      chatId: String?,
      callId: String?,
      callAction: String?,
      storyId: String? = null
    ) {
      val ctx = activeReactContext
      if (ctx != null && ctx.hasActiveReactInstance()) {
        try {
          val map = Arguments.createMap().apply {
            if (!chatId.isNullOrEmpty()) putString("chatId", chatId)
            if (!callId.isNullOrEmpty()) putString("callId", callId)
            if (!callAction.isNullOrEmpty()) putString("callAction", callAction)
            if (!storyId.isNullOrEmpty()) putString("storyId", storyId)
          }
          ctx
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit("HalaNotificationAction", map)
          return
        } catch (_: Throwable) {
        }
      }
      pendingChatId = chatId
      pendingCallId = callId
      pendingCallAction = callAction
      pendingStoryId = storyId
    }
  }

  override fun initialize() {
    super.initialize()
    activeReactContext = reactCtx
    HalaNotificationHelper.ensureChannels(reactCtx)
  }

  override fun invalidate() {
    if (activeReactContext === reactCtx) {
      activeReactContext = null
    }
    super.invalidate()
  }

  override fun getName(): String = "HalaNotifications"

  @ReactMethod
  fun ensureChannels() {
    HalaNotificationHelper.ensureChannels(reactCtx)
  }

  @ReactMethod
  fun setNotificationPrefs(prefsJson: String) {
    HalaNotificationHelper.savePrefsJson(reactCtx, prefsJson)
    HalaNotificationHelper.ensureChannels(reactCtx)
  }

  @ReactMethod
  fun previewTone(resName: String) {
    HalaAudioEngine.playOneShotTone(reactCtx, resName, false)
  }

  @ReactMethod
  fun stopPreviewTone() {
    HalaAudioEngine.stopOneShot()
  }

  @ReactMethod
  fun startCallRingtone(resName: String?, vibrate: Boolean) {
    HalaAudioEngine.startIncomingRingtone(reactCtx, resName, vibrate)
  }

  @ReactMethod
  fun startCallRingback(phase: String, resName: String?) {
    HalaAudioEngine.startRingbackTone(reactCtx, phase, resName)
  }

  @ReactMethod
  fun stopCallAudio() {
    HalaAudioEngine.stopCallAudio(reactCtx)
  }

  @ReactMethod
  fun playInAppMessageTone(isGroup: Boolean) {
    val prefs = HalaNotificationHelper.readPrefs(reactCtx)
    if (!prefs.messagesEnabled) return
    val tone = if (isGroup) prefs.groupTone else prefs.messageTone
    HalaAudioEngine.playOneShotTone(reactCtx, tone, prefs.vibrationEnabled)
  }

  @ReactMethod
  fun setActiveChatId(chatId: String?) {
    val clean = chatId?.trim().takeUnless { it.isNullOrEmpty() }
    HalaNotificationHelper.activeChatId = clean
    if (clean != null) {
      HalaNotificationHelper.cancelChatNotification(reactCtx, clean)
    }
  }

  @ReactMethod
  fun setAppForeground(inForeground: Boolean) {
    HalaNotificationHelper.isAppInForeground = inForeground
  }

  @ReactMethod
  fun cancelChatNotification(chatId: String) {
    HalaNotificationHelper.cancelChatNotification(reactCtx, chatId)
  }

  @ReactMethod
  fun cancelCallNotification(callId: String?) {
    HalaNotificationHelper.cancelCallNotification(reactCtx, callId)
  }

  @ReactMethod
  fun wakeScreen(durationMs: Double) {
    HalaNotificationHelper.wakeScreen(reactCtx, durationMs.toLong())
  }

  @ReactMethod
  fun canUseFullScreenIntent(promise: Promise) {
    promise.resolve(HalaNotificationHelper.canUseFullScreenIntent(reactCtx))
  }

  @ReactMethod
  fun openFullScreenIntentSettings() {
    try {
      val intent = if (Build.VERSION.SDK_INT >= 34) {
        Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT).apply {
          data = Uri.parse("package:" + reactCtx.packageName)
        }
      } else {
        Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
          putExtra(Settings.EXTRA_APP_PACKAGE, reactCtx.packageName)
        }
      }
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      reactCtx.startActivity(intent)
    } catch (_: Throwable) {
      try {
        val fallback = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
          data = Uri.parse("package:" + reactCtx.packageName)
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        reactCtx.startActivity(fallback)
      } catch (_: Throwable) {
      }
    }
  }

  @ReactMethod
  fun consumePendingLaunchAction(promise: Promise) {
    val chatId = pendingChatId
    val callId = pendingCallId
    val callAction = pendingCallAction
    val storyId = pendingStoryId
    pendingChatId = null
    pendingCallId = null
    pendingCallAction = null
    pendingStoryId = null

    if (chatId.isNullOrEmpty() && callId.isNullOrEmpty() && storyId.isNullOrEmpty()) {
      promise.resolve(null)
      return
    }
    val map = Arguments.createMap().apply {
      if (!chatId.isNullOrEmpty()) putString("chatId", chatId)
      if (!callId.isNullOrEmpty()) putString("callId", callId)
      if (!callAction.isNullOrEmpty()) putString("callAction", callAction)
      if (!storyId.isNullOrEmpty()) putString("storyId", storyId)
    }
    promise.resolve(map)
  }
}
`;

const NATIVE_DEVICE_TOOLS_MODULE_KT = `package com.halachat.app

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import android.util.Base64
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.concurrent.Executors

/**
 * Native Android utilities for edge-to-edge WindowInsets measurement,
 * Storage Access Framework (ACTION_OPEN_DOCUMENT) photo & file picking,
 * and FileProvider decrypted attachment opening without extra third-party native packages.
 */
class HalaDeviceToolsModule(private val reactCtx: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactCtx) {

  companion object {
    private const val REQ_PICK_DOCUMENT = 49102
    private const val MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024
  }

  private val executor = Executors.newSingleThreadExecutor()

  @Volatile
  private var pendingPickPromise: Promise? = null

  private val activityListener = object : BaseActivityEventListener() {
    override fun onActivityResult(
      activity: Activity,
      requestCode: Int,
      resultCode: Int,
      data: Intent?
    ) {
      if (requestCode != REQ_PICK_DOCUMENT) return
      val promise = pendingPickPromise
      pendingPickPromise = null
      if (promise == null) return

      if (resultCode != Activity.RESULT_OK || data?.data == null) {
        promise.resolve(null)
        return
      }

      val uri = data.data!!
      executor.execute {
        readPickedUri(uri, promise)
      }
    }
  }

  init {
    reactCtx.addActivityEventListener(activityListener)
  }

  override fun getName(): String = "HalaDeviceTools"

  @ReactMethod
  fun getSystemInsets(promise: Promise) {
    val activity = currentActivity
    if (activity == null) {
      val fallback = Arguments.createMap().apply {
        putDouble("top", 0.0)
        putDouble("bottom", 0.0)
        putDouble("imeBottom", 0.0)
        putBoolean("imeVisible", false)
      }
      promise.resolve(fallback)
      return
    }

    activity.runOnUiThread {
      try {
        val density = reactCtx.resources.displayMetrics.density.coerceAtLeast(1f).toDouble()
        val insets = ViewCompat.getRootWindowInsets(activity.window.decorView)
        if (insets == null) {
          val empty = Arguments.createMap().apply {
            putDouble("top", 0.0)
            putDouble("bottom", 0.0)
            putDouble("imeBottom", 0.0)
            putBoolean("imeVisible", false)
          }
          promise.resolve(empty)
          return@runOnUiThread
        }
        val sys = insets.getInsets(WindowInsetsCompat.Type.systemBars())
        val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
        val map = Arguments.createMap().apply {
          putDouble("top", sys.top / density)
          putDouble("bottom", sys.bottom / density)
          putDouble("imeBottom", ime.bottom / density)
          putBoolean("imeVisible", insets.isVisible(WindowInsetsCompat.Type.ime()))
        }
        promise.resolve(map)
      } catch (e: Throwable) {
        val fallback = Arguments.createMap().apply {
          putDouble("top", 0.0)
          putDouble("bottom", 0.0)
          putDouble("imeBottom", 0.0)
          putBoolean("imeVisible", false)
        }
        promise.resolve(fallback)
      }
    }
  }

  @ReactMethod
  fun pickMediaOrFile(mimeFilter: String?, promise: Promise) {
    val activity = currentActivity
    if (activity == null) {
      promise.reject("NO_ACTIVITY", "Active screen unavailable for file picker")
      return
    }

    pendingPickPromise?.reject("PICK_CANCELLED", "Replaced by a newer picker request")
    pendingPickPromise = promise

    try {
      val safeMime = mimeFilter?.trim()?.takeIf { it.isNotEmpty() } ?: "*/*"
      val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
        addCategory(Intent.CATEGORY_OPENABLE)
        type = safeMime
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
      activity.startActivityForResult(intent, REQ_PICK_DOCUMENT)
    } catch (e: Throwable) {
      pendingPickPromise = null
      promise.reject("PICK_LAUNCH_ERROR", e.message ?: "Unable to open picker", e)
    }
  }

  @ReactMethod
  fun openBase64File(base64Data: String, fileName: String?, mimeType: String?, promise: Promise) {
    executor.execute {
      try {
        val raw = Base64.decode(base64Data, Base64.DEFAULT)
        val cleanName = (fileName ?: "attachment")
          .replace(Regex("[^a-zA-Z0-9._-]"), "_")
          .take(80)
          .ifBlank { "attachment.bin" }

        val dir = File(reactCtx.cacheDir, "hala_shared_files")
        if (!dir.exists()) dir.mkdirs()
        val outFile = File(dir, "\${System.currentTimeMillis()}_\${cleanName}")
        outFile.writeBytes(raw)

        val authority = reactCtx.packageName + ".halafileprovider"
        val contentUri = FileProvider.getUriForFile(reactCtx, authority, outFile)
        val safeMime = mimeType?.trim()?.takeIf { it.isNotEmpty() } ?: "*/*"

        val viewIntent = Intent(Intent.ACTION_VIEW).apply {
          setDataAndType(contentUri, safeMime)
          addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        val chooser = Intent.createChooser(viewIntent, cleanName).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        reactCtx.startActivity(chooser)
        promise.resolve(true)
      } catch (e: ActivityNotFoundException) {
        promise.reject("NO_VIEWER_APP", "No app found on device to open this file type", e)
      } catch (e: Throwable) {
        promise.reject("OPEN_FILE_ERROR", e.message ?: "Unable to open file", e)
      }
    }
  }

  private fun readPickedUri(uri: Uri, promise: Promise) {
    try {
      val resolver = reactCtx.contentResolver
      var displayName = "attachment"
      var reportedSize = -1L

      resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)
        ?.use { cursor ->
          if (cursor.moveToFirst()) {
            val nameIdx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
            val sizeIdx = cursor.getColumnIndex(OpenableColumns.SIZE)
            if (nameIdx >= 0) {
              cursor.getString(nameIdx)?.takeIf { it.isNotBlank() }?.let { displayName = it }
            }
            if (sizeIdx >= 0 && !cursor.isNull(sizeIdx)) {
              reportedSize = cursor.getLong(sizeIdx)
            }
          }
        }

      if (reportedSize > MAX_ATTACHMENT_BYTES) {
        promise.reject("FILE_TOO_LARGE", "Attachment exceeds 20 MB limit")
        return
      }

      val mimeType = resolver.getType(uri) ?: "application/octet-stream"
      val bytesOut = ByteArrayOutputStream()
      resolver.openInputStream(uri)?.use { input ->
        val buf = ByteArray(16 * 1024)
        var total = 0
        while (true) {
          val read = input.read(buf)
          if (read <= 0) break
          total += read
          if (total > MAX_ATTACHMENT_BYTES) {
            promise.reject("FILE_TOO_LARGE", "Attachment exceeds 20 MB limit")
            return
          }
          bytesOut.write(buf, 0, read)
        }
      } ?: run {
        promise.reject("READ_ERROR", "Unable to read selected file")
        return
      }

      val rawBytes = bytesOut.toByteArray()
      if (rawBytes.isEmpty()) {
        promise.reject("EMPTY_FILE", "Selected file is empty")
        return
      }

      val result = Arguments.createMap().apply {
        putString("uri", uri.toString())
        putString("name", displayName)
        putString("mimeType", mimeType)
        putInt("size", rawBytes.size)
        putString("base64", Base64.encodeToString(rawBytes, Base64.NO_WRAP))
      }
      promise.resolve(result)
    } catch (e: Throwable) {
      promise.reject("PICK_READ_ERROR", e.message ?: "Failed to read attachment", e)
    }
  }
}
`;

const NATIVE_CRYPTO_PACKAGE_KT = `package com.halachat.app

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

class HalaNativeCryptoPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(
      HalaNativeCryptoModule(reactContext),
      HalaNotificationModule(reactContext),
      HalaDeviceToolsModule(reactContext)
    )

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}
`;

const HALA_FILE_PATHS_XML = `<?xml version="1.0" encoding="utf-8"?>
<paths>
  <cache-path name="hala_cache" path="." />
  <files-path name="hala_files" path="." />
</paths>
`;

const HALA_NOTIFICATION_ICON_XML = `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp"
    android:height="24dp"
    android:viewportWidth="24"
    android:viewportHeight="24"
    android:tint="#FFFFFF">
  <path
      android:fillColor="#FFFFFF"
      android:pathData="M12,2C6.48,2 2,5.94 2,10.8C2,13.52 3.39,15.97 5.62,17.61L4.6,21.55C4.48,22.02 4.98,22.39 5.4,22.14L9.57,19.66C10.35,19.82 11.17,19.9 12,19.9C17.52,19.9 22,15.96 22,11.1C22,6.24 17.52,2 12,2ZM8.5,12C7.67,12 7,11.33 7,10.5C7,9.67 7.67,9 8.5,9C9.33,9 10,9.67 10,10.5C10,11.33 9.33,12 8.5,12ZM12,12C11.17,12 10.5,11.33 10.5,10.5C10.5,9.67 11.17,9 12,9C12.83,9 13.5,9.67 13.5,10.5C13.5,11.33 12.83,12 12,12ZM15.5,12C14.67,12 14,11.33 14,10.5C14,9.67 14.67,9 15.5,9C16.33,9 17,9.67 17,10.5C17,11.33 16.33,12 15.5,12Z" />
</vector>
`;

/**
 * Ensures react-native-callkeep's VoiceConnectionService, Firebase default notification channel,
 * monochrome notification icon, native Android CallStyle/MessagingStyle/WakeLock push receiver,
 * custom Hala audio tones, lockscreen wake flags on MainActivity, clean reinstall (allowBackup=false),
 * Android 12+ branded splash styling, and hardware-accelerated native PBKDF2 crypto module
 * are wired cleanly during Expo Prebuild.
 */
module.exports = function withAndroidCallKeep(config) {
  const withManifest = withAndroidManifest(config, (modConfig) => {
    const manifest = modConfig.modResults.manifest;
    manifest.$ = manifest.$ || {};
    if (!manifest.$['xmlns:tools']) {
      manifest.$['xmlns:tools'] = 'http://schemas.android.com/tools';
    }

    const app = manifest.application?.[0];
    if (!app) return modConfig;

    // Disable Google Auto Backup so uninstall/reinstall starts cleanly on phone/OTP registration
    app.$ = app.$ || {};
    app.$['android:allowBackup'] = 'false';
    const existingReplace = String(app.$['tools:replace'] || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!existingReplace.includes('android:allowBackup')) {
      existingReplace.push('android:allowBackup');
    }
    app.$['tools:replace'] = existingReplace.join(',');

    // Enable lockscreen wake-up & display over lockscreen on MainActivity for incoming calls
    app.activity = app.activity || [];
    const mainActivity = app.activity.find(
      (a) =>
        a.$?.['android:name'] === '.MainActivity' ||
        a.$?.['android:name'] === 'com.halachat.app.MainActivity'
    );
    if (mainActivity && mainActivity.$) {
      mainActivity.$['android:showWhenLocked'] = 'true';
      mainActivity.$['android:turnScreenOn'] = 'true';
      mainActivity.$['android:windowSoftInputMode'] = 'adjustResize';
    }

    app.service = app.service || [];
    const ensureService = (name, entry) => {
      const exists = app.service.some((s) => s.$?.['android:name'] === name);
      if (!exists) {
        app.service.push(entry);
      }
    };

    ensureService('.HalaFirebaseMessagingService', {
      $: {
        'android:name': '.HalaFirebaseMessagingService',
        'android:exported': 'false',
      },
      'intent-filter': [
        {
          $: { 'android:priority': '999' },
          action: [{ $: { 'android:name': 'com.google.firebase.MESSAGING_EVENT' } }],
        },
      ],
    });

    ensureService('io.wazo.callkeep.VoiceConnectionService', {
      $: {
        'android:name': 'io.wazo.callkeep.VoiceConnectionService',
        'android:label': 'Hala Chat',
        'android:permission': 'android.permission.BIND_TELECOM_CONNECTION_SERVICE',
        'android:exported': 'true',
        'android:foregroundServiceType': 'phoneCall',
      },
      'intent-filter': [
        {
          action: [{ $: { 'android:name': 'android.telecom.ConnectionService' } }],
        },
      ],
    });

    ensureService('io.wazo.callkeep.RNCallKeepBackgroundMessagingService', {
      $: {
        'android:name': 'io.wazo.callkeep.RNCallKeepBackgroundMessagingService',
        'android:exported': 'false',
      },
    });

    app.receiver = app.receiver || [];
    const hasDeclineReceiver = app.receiver.some(
      (r) => r.$?.['android:name'] === '.HalaCallActionReceiver'
    );
    if (!hasDeclineReceiver) {
      app.receiver.push({
        $: {
          'android:name': '.HalaCallActionReceiver',
          'android:exported': 'false',
        },
      });
    }

    app.provider = app.provider || [];
    const hasHalaFileProvider = app.provider.some(
      (p) => p.$?.['android:authorities'] === '${applicationId}.halafileprovider'
    );
    if (!hasHalaFileProvider) {
      app.provider.push({
        $: {
          'android:name': 'androidx.core.content.FileProvider',
          'android:authorities': '${applicationId}.halafileprovider',
          'android:exported': 'false',
          'android:grantUriPermissions': 'true',
        },
        'meta-data': [
          {
            $: {
              'android:name': 'android.support.FILE_PROVIDER_PATHS',
              'android:resource': '@xml/hala_file_paths',
            },
          },
        ],
      });
    }

    app['meta-data'] = app['meta-data'] || [];
    const upsertMetaData = (metaName, attrKey, attrValue, withToolsReplace = false) => {
      const existing = app['meta-data'].find((m) => m.$?.['android:name'] === metaName);
      if (existing) {
        existing.$ = {
          ...existing.$,
          'android:name': metaName,
          [attrKey]: attrValue,
          ...(withToolsReplace ? { 'tools:replace': attrKey } : {}),
        };
      } else {
        app['meta-data'].push({
          $: {
            'android:name': metaName,
            [attrKey]: attrValue,
            ...(withToolsReplace ? { 'tools:replace': attrKey } : {}),
          },
        });
      }
    };

    upsertMetaData(
      'com.google.firebase.messaging.default_notification_channel_id',
      'android:value',
      'hala_messages_v6',
      true
    );
    upsertMetaData(
      'com.google.firebase.messaging.default_notification_icon',
      'android:resource',
      '@drawable/ic_hala_notification',
      true
    );

    manifest['uses-feature'] = manifest['uses-feature'] || [];
    for (const featureName of [
      'android.hardware.camera',
      'android.hardware.camera.autofocus',
      'android.hardware.microphone',
    ]) {
      const exists = manifest['uses-feature'].some((f) => f.$?.['android:name'] === featureName);
      if (!exists) {
        manifest['uses-feature'].push({
          $: { 'android:name': featureName, 'android:required': 'false' },
        });
      }
    }

    return modConfig;
  });

  const withStyles = withAndroidStyles(withManifest, (modConfig) => {
    const styles = modConfig.modResults.resources?.style;
    if (!Array.isArray(styles)) return modConfig;

    const upsertItem = (styleGroup, name, value, extraAttrs = {}) => {
      styleGroup.item = styleGroup.item || [];
      const existing = styleGroup.item.find((it) => it.$?.name === name);
      if (existing) {
        existing.$ = { ...existing.$, name, ...extraAttrs };
        existing._ = value;
      } else {
        styleGroup.item.push({ $: { name, ...extraAttrs }, _: value });
      }
    };

    const splashStyle = styles.find((s) => s.$?.name === 'Theme.App.SplashScreen');
    if (splashStyle) {
      upsertItem(splashStyle, 'android:windowSplashScreenBackground', '#066355', {
        'tools:targetApi': '31',
      });
      upsertItem(
        splashStyle,
        'android:windowSplashScreenAnimatedIcon',
        '@mipmap/ic_launcher_foreground',
        { 'tools:targetApi': '31' }
      );
      upsertItem(splashStyle, 'android:windowBackground', '#066355');
    }

    const appTheme = styles.find((s) => s.$?.name === 'AppTheme');
    if (appTheme) {
      upsertItem(appTheme, 'android:windowBackground', '#066355');
    }

    return modConfig;
  });

  const withNativeFiles = withDangerousMod(withStyles, [
    'android',
    async (modConfig) => {
      const platformRoot = modConfig.modRequest.platformProjectRoot;
      const projectRoot = modConfig.modRequest.projectRoot;
      const pkgDir = path.join(platformRoot, 'app/src/main/java/com/halachat/app');
      fs.mkdirSync(pkgDir, { recursive: true });

      fs.writeFileSync(path.join(pkgDir, 'HalaNativeCryptoModule.kt'), NATIVE_CRYPTO_MODULE_KT, 'utf8');
      fs.writeFileSync(path.join(pkgDir, 'HalaNotificationHelper.kt'), NATIVE_NOTIFICATION_HELPER_KT, 'utf8');
      fs.writeFileSync(path.join(pkgDir, 'HalaCallActionReceiver.kt'), NATIVE_CALL_ACTION_RECEIVER_KT, 'utf8');
      fs.writeFileSync(path.join(pkgDir, 'HalaFirebaseMessagingService.kt'), NATIVE_FCM_SERVICE_KT, 'utf8');
      fs.writeFileSync(path.join(pkgDir, 'HalaNotificationModule.kt'), NATIVE_NOTIFICATION_MODULE_KT, 'utf8');
      fs.writeFileSync(path.join(pkgDir, 'HalaDeviceToolsModule.kt'), NATIVE_DEVICE_TOOLS_MODULE_KT, 'utf8');
      fs.writeFileSync(path.join(pkgDir, 'HalaNativeCryptoPackage.kt'), NATIVE_CRYPTO_PACKAGE_KT, 'utf8');

      const xmlDir = path.join(platformRoot, 'app/src/main/res/xml');
      fs.mkdirSync(xmlDir, { recursive: true });
      fs.writeFileSync(path.join(xmlDir, 'hala_file_paths.xml'), HALA_FILE_PATHS_XML, 'utf8');

      const drawableDir = path.join(platformRoot, 'app/src/main/res/drawable');
      fs.mkdirSync(drawableDir, { recursive: true });
      fs.writeFileSync(
        path.join(drawableDir, 'ic_hala_notification.xml'),
        HALA_NOTIFICATION_ICON_XML,
        'utf8'
      );

      // Copy all copyright-free Hala message, group, call & ringback .wav tones into Android res/raw/
      const rawDir = path.join(platformRoot, 'app/src/main/res/raw');
      fs.mkdirSync(rawDir, { recursive: true });
      const soundsDir = path.join(projectRoot, 'assets/sounds');
      if (fs.existsSync(soundsDir)) {
        for (const fileName of fs.readdirSync(soundsDir)) {
          if (fileName.endsWith('.wav')) {
            const src = path.join(soundsDir, fileName);
            fs.copyFileSync(src, path.join(rawDir, fileName));
          }
        }
      }

      return modConfig;
    },
  ]);

  const withMainActivityHook = withMainActivity(withNativeFiles, (modConfig) => {
    let contents = modConfig.modResults.contents;
    if (!contents.includes('import android.content.Intent')) {
      contents = contents.replace(
        'import android.os.Bundle',
        'import android.content.Intent\nimport android.os.Bundle'
      );
    }
    if (!contents.includes('import android.os.Build')) {
      contents = contents.replace(
        'import android.os.Bundle',
        'import android.os.Build\nimport android.os.Bundle'
      );
    }
    if (!contents.includes('HalaNotificationModule.handleIncomingIntent')) {
      const superOnCreate = 'super.onCreate(null)';
      if (contents.includes(superOnCreate)) {
        contents = contents.replace(
          superOnCreate,
          `${superOnCreate}\n    HalaNotificationHelper.ensureChannels(this)\n    HalaNotificationModule.handleIncomingIntent(intent)\n    applyIncomingCallLockscreenFlags(intent)`
        );
      }

      const helperMethods = `
  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    HalaNotificationModule.handleIncomingIntent(intent)
    applyIncomingCallLockscreenFlags(intent)
  }

  private fun applyIncomingCallLockscreenFlags(intent: Intent?) {
    if (intent?.getBooleanExtra(HalaNotificationHelper.EXTRA_INCOMING_CALL, false) == true) {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
        setShowWhenLocked(true)
        setTurnScreenOn(true)
      }
      HalaNotificationHelper.wakeScreen(this, 10_000L)
    }
  }
`;
      const lastBrace = contents.lastIndexOf('}');
      if (lastBrace !== -1) {
        contents = `${contents.slice(0, lastBrace)}${helperMethods}\n}`;
      }
    }
    modConfig.modResults.contents = contents;
    return modConfig;
  });

  const withGradleDeps = withAppBuildGradle(withMainActivityHook, (modConfig) => {
    let contents = modConfig.modResults.contents;
    if (!contents.includes('com.google.firebase:firebase-messaging')) {
      let firebaseBomVersion = '33.12.0';
      try {
        const rnfbPkgPath = path.join(
          modConfig.modRequest.projectRoot,
          'node_modules/@react-native-firebase/app/package.json'
        );
        if (fs.existsSync(rnfbPkgPath)) {
          const rnfbPkg = JSON.parse(fs.readFileSync(rnfbPkgPath, 'utf8'));
          if (rnfbPkg?.sdkVersions?.android?.firebase) {
            firebaseBomVersion = String(rnfbPkg.sdkVersions.android.firebase);
          }
        }
      } catch {}

      const depsSnippet = `
    // Expose Firebase Messaging on :app compile classpath for HalaFirebaseMessagingService
    implementation platform("com.google.firebase:firebase-bom:${firebaseBomVersion}")
    implementation("com.google.firebase:firebase-messaging")`;

      const anchor = 'implementation("com.facebook.react:react-android")';
      if (contents.includes(anchor)) {
        contents = contents.replace(anchor, `${anchor}\n${depsSnippet}`);
      } else {
        contents = contents.replace(/dependencies\s*\{/, `dependencies {\n${depsSnippet}`);
      }
    }
    modConfig.modResults.contents = contents;
    return modConfig;
  });

  return withMainApplication(withGradleDeps, (modConfig) => {
    let contents = modConfig.modResults.contents;
    if (!contents.includes('HalaNativeCryptoPackage')) {
      const anchor = 'val packages = PackageList(this).packages';
      if (contents.includes(anchor)) {
        contents = contents.replace(
          anchor,
          `${anchor}\n            packages.add(HalaNativeCryptoPackage())`
        );
      }
    }
    modConfig.modResults.contents = contents;
    return modConfig;
  });
};
