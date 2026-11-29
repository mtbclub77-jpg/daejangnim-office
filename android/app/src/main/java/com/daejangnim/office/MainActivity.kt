package com.daejangnim.office

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlertDialog
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.webkit.*
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private var filePathCallback: ValueCallback<Array<Uri>>? = null

    private val baseUrl = "https://mtbclub77-jpg.github.io/daejangnim-office/"

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val cb = filePathCallback ?: return@registerForActivityResult
        filePathCallback = null
        if (result.resultCode != RESULT_OK || result.data == null) {
            cb.onReceiveValue(null)
            return@registerForActivityResult
        }
        val data = result.data!!
        val uris = mutableListOf<Uri>()
        data.clipData?.let { clip ->
            for (i in 0 until clip.itemCount) {
                clip.getItemAt(i).uri?.let { uris.add(it) }
            }
        }
        if (uris.isEmpty()) {
            data.data?.let { uris.add(it) }
        }
        cb.onReceiveValue(if (uris.isEmpty()) null else uris.toTypedArray())
    }

    private val notifPermLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        if (granted) startNotifyServiceIfReady()
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        webView = WebView(this).apply {
            setBackgroundColor(0xFF0A101C.toInt())
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.databaseEnabled = true
            settings.allowFileAccess = true
            settings.loadWithOverviewMode = true
            settings.useWideViewPort = true
            settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW

            addJavascriptInterface(OfficeBridge(), "AndroidBridge")

            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                    val url = request?.url?.toString() ?: return false
                    return if (url.startsWith("https://mtbclub77-jpg.github.io/daejangnim-office") && !url.endsWith(".apk", ignoreCase = true)) {
                        false
                    } else {
                        try {
                            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                        } catch (_: Exception) {}
                        true
                    }
                }
            }

            webChromeClient = object : WebChromeClient() {
                override fun onShowFileChooser(
                    webView: WebView?,
                    filePathCallback: ValueCallback<Array<Uri>>?,
                    fileChooserParams: FileChooserParams?
                ): Boolean {
                    this@MainActivity.filePathCallback?.onReceiveValue(null)
                    this@MainActivity.filePathCallback = filePathCallback

                    val intent = Intent(Intent.ACTION_GET_CONTENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = "*/*"
                        putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                        putExtra(
                            Intent.EXTRA_MIME_TYPES,
                            arrayOf("image/*", "application/pdf", "text/*", "application/zip")
                        )
                    }
                    return try {
                        fileChooserLauncher.launch(Intent.createChooser(intent, "사진·파일 선택"))
                        true
                    } catch (_: Exception) {
                        this@MainActivity.filePathCallback = null
                        false
                    }
                }

                override fun onJsAlert(view: WebView?, url: String?, message: String?, result: JsResult?): Boolean {
                    AlertDialog.Builder(this@MainActivity)
                        .setMessage(message ?: "")
                        .setPositiveButton("확인") { _, _ -> result?.confirm() }
                        .setOnCancelListener { result?.cancel() }
                        .show()
                    return true
                }

                override fun onJsConfirm(view: WebView?, url: String?, message: String?, result: JsResult?): Boolean {
                    AlertDialog.Builder(this@MainActivity)
                        .setMessage(message ?: "")
                        .setPositiveButton("확인") { _, _ -> result?.confirm() }
                        .setNegativeButton("취소") { _, _ -> result?.cancel() }
                        .setOnCancelListener { result?.cancel() }
                        .show()
                    return true
                }
            }
        }

        setContentView(webView)
        webView.clearCache(false)
        val ch = intent?.getStringExtra("channel")
        webView.loadUrl(if (!ch.isNullOrBlank()) "$baseUrl#chat:$ch" else baseUrl)

        requestNotificationPermission()
        askBatteryOptimizationOnce()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        val ch = intent.getStringExtra("channel")
        if (!ch.isNullOrBlank()) {
            webView.loadUrl("$baseUrl#chat:$ch")
        }
    }

    override fun onResume() {
        super.onResume()
        OfficeNotifyService.isAppForeground = true
        webView.onResume()
    }

    override fun onPause() {
        OfficeNotifyService.isAppForeground = false
        webView.onPause()
        super.onPause()
    }

    override fun onDestroy() {
        OfficeNotifyService.isAppForeground = false
        super.onDestroy()
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (webView.canGoBack()) {
            webView.goBack()
        } else {
            super.onBackPressed()
        }
    }

    private fun requestNotificationPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                this, Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) {
                notifPermLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
            } else {
                startNotifyServiceIfReady()
            }
        } else {
            startNotifyServiceIfReady()
        }
    }

    @SuppressLint("BatteryLife")
    private fun askBatteryOptimizationOnce() {
        val prefs = getSharedPreferences("office_prefs", MODE_PRIVATE)
        if (prefs.getBoolean("battery_asked", false)) return
        val pm = getSystemService(POWER_SERVICE) as PowerManager
        if (!pm.isIgnoringBatteryOptimizations(packageName)) {
            prefs.edit().putBoolean("battery_asked", true).apply()
            AlertDialog.Builder(this)
                .setTitle("실시간 알림 설정")
                .setMessage("앱을 닫아도 비서실 알림이 바로 오려면 배터리 사용량 제한을 '제한 없음'으로 허용해 주세요.")
                .setPositiveButton("설정하기") { _, _ ->
                    try {
                        startActivity(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                            data = Uri.parse("package:$packageName")
                        })
                    } catch (_: Exception) {}
                }
                .setNegativeButton("나중에", null)
                .show()
        }
    }

    private fun startNotifyServiceIfReady() {
        val prefs = getSharedPreferences("office_prefs", MODE_PRIVATE)
        if (!prefs.getString("refresh_token", "").isNullOrBlank()) {
            OfficeNotifyService.start(this)
        }
    }

    inner class OfficeBridge {
        @JavascriptInterface
        fun onAuth(refreshToken: String, apiKey: String, dbUrl: String) {
            if (refreshToken.isBlank() || apiKey.isBlank() || dbUrl.isBlank()) return
            getSharedPreferences("office_prefs", MODE_PRIVATE).edit()
                .putString("refresh_token", refreshToken)
                .putString("api_key", apiKey)
                .putString("db_url", dbUrl.trimEnd('/'))
                .apply()
            runOnUiThread { startNotifyServiceIfReady() }
        }

        @JavascriptInterface
        fun openExternal(url: String) {
            if (url.isBlank()) return
            runOnUiThread {
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                } catch (_: Exception) {}
            }
        }

        @JavascriptInterface
        fun onSignOut() {
            getSharedPreferences("office_prefs", MODE_PRIVATE).edit()
                .remove("refresh_token")
                .remove("id_token")
                .remove("token_exp")
                .apply()
            runOnUiThread {
                stopService(Intent(this@MainActivity, OfficeNotifyService::class.java))
            }
        }
    }
}
