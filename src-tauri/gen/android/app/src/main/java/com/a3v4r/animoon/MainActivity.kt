package com.a3v4r.animoon

import android.app.UiModeManager
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    // интерфейс всегда тёмный: светлые значки строки состояния и панели навигации
    enableEdgeToEdge(SystemBarStyle.dark(Color.TRANSPARENT), SystemBarStyle.dark(Color.TRANSPARENT))
    super.onCreate(savedInstanceState)
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    // мост для src/utils/window.ts: Fullscreen API в WebView не работает, а нижний отступ он не видит
    webView.addJavascriptInterface(Bridge(webView), "AnimoonAndroid")
    // на ТВ фокус сразу у WebView: иначе первое нажатие пульта уходит Android на поиск фокуса,
    // и WebView сам ставит его в первое поле (поиск) мимо utils/tv.ts
    webView.post { webView.requestFocus() }
  }

  inner class Bridge(private val webView: WebView) {
    // телевизор: интерфейс под пульт (src/utils/tv.ts)
    @JavascriptInterface
    fun isTv(): Boolean {
      val uiMode = getSystemService(UiModeManager::class.java)?.currentModeType
      return uiMode == Configuration.UI_MODE_TYPE_TELEVISION || packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK)
    }

    // «Назад» на главном экране: свернуть, а не закрыть
    @JavascriptInterface
    fun toBackground() {
      runOnUiThread { moveTaskToBack(true) }
    }

    // env(safe-area-inset-bottom) в WebView нулевой даже над полоской жестов, отдаём отступы сами
    @JavascriptInterface
    fun insets(): String {
      val insets = ViewCompat.getRootWindowInsets(webView) ?: return "0,0,0,0"
      val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
      val density = resources.displayMetrics.density
      return listOf(bars.top, bars.right, bars.bottom, bars.left).joinToString(",") { (it / density).toString() }
    }

    @JavascriptInterface
    fun setFullscreen(value: Boolean) {
      runOnUiThread {
        val controller = WindowCompat.getInsetsController(window, window.decorView)
        if (value) {
          controller.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
          controller.hide(WindowInsetsCompat.Type.systemBars())
          requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        } else {
          controller.show(WindowInsetsCompat.Type.systemBars())
          requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        }
      }
    }
  }
}
