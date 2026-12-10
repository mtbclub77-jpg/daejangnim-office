package com.daejangnim.office

import android.app.*
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioManager
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

class OfficeNotifyService : Service() {

    companion object {
        @Volatile
        var isAppForeground = false

        private const val CH_KEEPALIVE = "office_keepalive"
        private const val CH_MESSAGES = "office_messages"
        private const val CH_MESSAGES_VIBRATE = "office_messages_vibrate"
        private const val CH_MESSAGES_SILENT = "office_messages_silent"
        private const val KEEPALIVE_ID = 1001

        fun start(context: Context) {
            val intent = Intent(context, OfficeNotifyService::class.java)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
        }
    }

    @Volatile
    private var running = false
    private var worker: Thread? = null
    private var notifSeq = 2000

    override fun onCreate() {
        super.onCreate()
        ensureChannels()
        val notif = NotificationCompat.Builder(this, CH_KEEPALIVE)
            .setSmallIcon(R.drawable.ic_stat_office)
            .setContentTitle("대장님 비서실")
            .setContentText("새 메시지 실시간 알림 대기 중")
            .setOngoing(true)
            .setPriority(NotificationCompat.PRIORITY_MIN)
            .build()

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(KEEPALIVE_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } else {
            startForeground(KEEPALIVE_ID, notif)
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (!running) {
            running = true
            worker = Thread { pollLoop() }.apply { start() }
        }
        return START_STICKY
    }

    override fun onDestroy() {
        running = false
        worker?.interrupt()
        super.onDestroy()
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        try {
            val restartIntent = Intent(applicationContext, OfficeNotifyService::class.java)
            val pi = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                PendingIntent.getForegroundService(
                    applicationContext,
                    1002,
                    restartIntent,
                    PendingIntent.FLAG_ONE_SHOT or PendingIntent.FLAG_IMMUTABLE
                )
            } else {
                PendingIntent.getService(
                    applicationContext,
                    1002,
                    restartIntent,
                    PendingIntent.FLAG_ONE_SHOT or PendingIntent.FLAG_IMMUTABLE
                )
            }
            val am = getSystemService(ALARM_SERVICE) as AlarmManager
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, System.currentTimeMillis() + 2000L, pi)
            } else {
                am.set(AlarmManager.RTC_WAKEUP, System.currentTimeMillis() + 2000L, pi)
            }
        } catch (_: Exception) {}
        super.onTaskRemoved(rootIntent)
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun ensureChannels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = getSystemService(NOTIFICATION_SERVICE) as NotificationManager
        nm.createNotificationChannel(
            NotificationChannel(CH_KEEPALIVE, "비서실 연결 유지", NotificationManager.IMPORTANCE_MIN).apply {
                setShowBadge(false)
            }
        )
        nm.createNotificationChannel(
            NotificationChannel(CH_MESSAGES, "비서실 새 메시지", NotificationManager.IMPORTANCE_HIGH).apply {
                enableVibration(true)
                description = "맹대리·댕주임·밍사원 새 보고 알림 (소리+진동)"
            }
        )
        // 진동 모드: 소리 없이 진동만
        nm.createNotificationChannel(
            NotificationChannel(CH_MESSAGES_VIBRATE, "비서실 새 메시지 (진동)", NotificationManager.IMPORTANCE_HIGH).apply {
                setSound(null, null)
                enableVibration(true)
                description = "휴대폰이 진동 모드일 때 소리 없이 진동만 울립니다"
            }
        )
        // 무음 모드: 소리·진동 없음
        nm.createNotificationChannel(
            NotificationChannel(CH_MESSAGES_SILENT, "비서실 새 메시지 (무음)", NotificationManager.IMPORTANCE_LOW).apply {
                setSound(null, null)
                enableVibration(false)
                description = "휴대폰이 무음 모드일 때 소리·진동 없이 표시만 합니다"
            }
        )
    }

    private fun ringerMode(): Int {
        val am = getSystemService(Context.AUDIO_SERVICE) as? AudioManager
        return am?.ringerMode ?: AudioManager.RINGER_MODE_NORMAL
    }

    /** 휴대폰 벨소리 모드에 맞는 알림 채널을 고른다. (일반=소리+진동, 진동=진동만, 무음=표시만) */
    private fun messageChannelForCurrentMode(ringer: Int): String = when (ringer) {
        AudioManager.RINGER_MODE_VIBRATE -> CH_MESSAGES_VIBRATE
        AudioManager.RINGER_MODE_SILENT -> CH_MESSAGES_SILENT
        else -> CH_MESSAGES
    }

    private fun pollLoop() {
        while (running) {
            try {
                checkOnce()
            } catch (_: InterruptedException) {
                break
            } catch (_: Exception) {}
            try {
                Thread.sleep(12_000L)
            } catch (_: InterruptedException) {
                break
            }
        }
    }

    private fun getValidIdToken(): String? {
        val prefs = getSharedPreferences("office_prefs", MODE_PRIVATE)
        val refreshToken = prefs.getString("refresh_token", "") ?: ""
        val apiKey = prefs.getString("api_key", "") ?: ""
        if (refreshToken.isBlank() || apiKey.isBlank()) return null

        val nowSec = System.currentTimeMillis() / 1000L
        val cached = prefs.getString("id_token", "") ?: ""
        val exp = prefs.getLong("token_exp", 0L)
        if (cached.isNotBlank() && exp > nowSec + 300L) {
            return cached
        }

        val url = URL("https://securetoken.googleapis.com/v1/token?key=$apiKey")
        val conn = (url.openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            connectTimeout = 10_000
            readTimeout = 10_000
            doOutput = true
            setRequestProperty("Content-Type", "application/x-www-form-urlencoded")
            setRequestProperty("Referer", "https://mtbclub77-jpg.github.io/")
        }
        val body = "grant_type=refresh_token&refresh_token=${URLEncoder.encode(refreshToken, "UTF-8")}"
        conn.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
        if (conn.responseCode !in 200..299) return null

        val res = JSONObject(conn.inputStream.bufferedReader().readText())
        val newIdToken = res.optString("id_token", "")
        val newRefresh = res.optString("refresh_token", refreshToken)
        val expiresIn = res.optLong("expires_in", 3600L)
        if (newIdToken.isBlank()) return null

        prefs.edit()
            .putString("id_token", newIdToken)
            .putString("refresh_token", newRefresh)
            .putLong("token_exp", nowSec + expiresIn)
            .apply()
        return newIdToken
    }

    private fun checkOnce() {
        val prefs = getSharedPreferences("office_prefs", MODE_PRIVATE)
        val dbUrl = prefs.getString("db_url", "") ?: ""
        if (dbUrl.isBlank()) return
        val token = getValidIdToken() ?: return

        val lastTs = prefs.getLong("last_ts", 0L)
        var maxTs = lastTs

        val channels = listOf(
            "command" to "통합 회의실",
            "updates" to "패치방",
            "sns" to "부수입·SNS방"
        )

        val pending = mutableListOf<Triple<String, String, JSONObject>>()

        for ((ch, chTitle) in channels) {
            val u = "$dbUrl/office/channels/$ch/messages.json?orderBy=%22%24key%22&limitToLast=5&auth=$token"
            val conn = (URL(u).openConnection() as HttpURLConnection).apply {
                connectTimeout = 10_000
                readTimeout = 10_000
            }
            if (conn.responseCode !in 200..299) continue
            val raw = conn.inputStream.bufferedReader().readText().trim()
            if (raw.isEmpty() || raw == "null") continue

            val obj = JSONObject(raw)
            val keys = obj.keys()
            while (keys.hasNext()) {
                val k = keys.next()
                val m = obj.optJSONObject(k) ?: continue
                val ts = m.optLong("ts", 0L)
                if (ts > maxTs) maxTs = ts
                if (lastTs > 0L && ts > lastTs) {
                    val senderId = m.optString("senderId", "")
                    if (senderId != "daejangnim") {
                        pending.add(Triple(ch, chTitle, m))
                    }
                }
            }
        }

        if (maxTs > lastTs) {
            prefs.edit().putLong("last_ts", maxTs).apply()
        }

        if (lastTs == 0L || isAppForeground || pending.isEmpty()) return

        pending.sortBy { it.third.optLong("ts", 0L) }
        for ((ch, chTitle, m) in pending.takeLast(3)) {
            val senderName = resolveSenderName(
                m.optString("senderId", ""),
                m.optString("senderName", "")
            )
            val text = m.optString("text", "").ifBlank { "새 사진/파일이 도착했습니다." }
            showMsgNotification(ch, "[$chTitle] $senderName", text)
        }
    }

    private fun resolveSenderName(senderId: String, senderName: String): String {
        val mapped = when (senderId) {
            "daejangnim" -> "대장님"
            "maeng" -> "맹대리"
            "daeng" -> "댕주임"
            "staff4" -> "밍사원"
            "staff5" -> "알인턴"
            "staff6" -> "쪼사원"
            "staff7" -> "든주임"
            "gu" -> "잼이사"
            "jigo" -> "지고문"
            "keugo" -> "클고문"
            "system" -> "시스템"
            else -> ""
        }
        if (mapped.isNotBlank()) return mapped
        return senderName.ifBlank { senderId.ifBlank { "비서실" } }
    }

    private fun showMsgNotification(channel: String, title: String, text: String) {
        val intent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra("channel", channel)
        }
        val pi = PendingIntent.getActivity(
            this,
            notifSeq,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val ringer = ringerMode()
        val channelId = messageChannelForCurrentMode(ringer)
        val builder = NotificationCompat.Builder(this, channelId)
            .setSmallIcon(R.drawable.ic_stat_office)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setAutoCancel(true)
            .setPriority(
                if (channelId == CH_MESSAGES_SILENT) NotificationCompat.PRIORITY_LOW
                else NotificationCompat.PRIORITY_HIGH
            )
            .setContentIntent(pi)

        if (ringer == AudioManager.RINGER_MODE_SILENT) {
            builder.setSilent(true)
        }

        val nm = getSystemService(NOTIFICATION_SERVICE) as NotificationManager
        nm.notify(notifSeq++, builder.build())
    }
}
