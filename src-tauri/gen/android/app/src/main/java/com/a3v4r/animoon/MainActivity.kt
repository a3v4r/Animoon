package com.a3v4r.animoon

import android.app.UiModeManager
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

// обновления берём только из релизов своего репозитория
private const val RELEASES = "https://github.com/a3v4r/Animoon/releases/"
private const val TIMEOUT_MS = 20_000

class MainActivity : TauriActivity() {
  private val updatesDir get() = File(cacheDir, "updates")
  private val updateApk get() = File(updatesDir, "animoon.apk")

  override fun onCreate(savedInstanceState: Bundle?) {
    // интерфейс всегда тёмный: светлые значки строки состояния и панели навигации
    enableEdgeToEdge(SystemBarStyle.dark(Color.TRANSPARENT), SystemBarStyle.dark(Color.TRANSPARENT))
    super.onCreate(savedInstanceState)
    // APK прошлого обновления уже установлен (или брошен): место в кэше не держим
    if (savedInstanceState == null) thread { updatesDir.deleteRecursively() }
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
    @Volatile private var worker: Thread? = null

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

    // светлая тема: тёмные значки строки состояния и панели навигации (src/utils/window.ts)
    @JavascriptInterface
    fun setLightBars(light: Boolean) {
      runOnUiThread {
        val controller = WindowCompat.getInsetsController(window, window.decorView)
        controller.isAppearanceLightStatusBars = light
        controller.isAppearanceLightNavigationBars = light
      }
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

    // ---- обновление (src/stores/updater.ts). Плагин updater Tauri на Android не работает:
    // качаем APK из релиза сами и отдаём системному установщику. Подпись проверит Android —
    // поверх установленного встанет только APK, подписанный тем же ключом.

    /** Версия из latest.json последнего релиза; ответ придёт в window.__animoonUpdate */
    @JavascriptInterface
    fun checkUpdate() {
      run("check") {
        val text = open(RELEASES + "latest/download/latest.json").inputStream.bufferedReader().use { it.readText() }
        report(JSONObject().put("event", "checked").put("version", JSONObject(text).getString("version")))
      }
    }

    @JavascriptInterface
    fun downloadUpdate(version: String) {
      if (!Regex("""\d+\.\d+\.\d+""").matches(version)) return report(error("download", "bad version"))
      run("download") {
        updatesDir.mkdirs()
        val part = File(updatesDir, "animoon.apk.part")
        updateApk.delete()
        val connection = open("${RELEASES}download/v$version/Animoon_${version}_android.apk")
        val total = connection.contentLengthLong
        report(JSONObject().put("event", "started").put("total", total))
        var received = 0L
        var reported = 0L
        connection.inputStream.use { input ->
          part.outputStream().use { output ->
            val buffer = ByteArray(64 * 1024)
            while (true) {
              val read = input.read(buffer)
              if (read < 0) break
              output.write(buffer, 0, read)
              received += read
              val now = SystemClock.uptimeMillis()
              if (now - reported > 250) {
                reported = now
                report(JSONObject().put("event", "progress").put("received", received))
              }
            }
          }
        }
        if (total > 0 && received != total) throw IOException("download incomplete")
        if (!part.renameTo(updateApk)) throw IOException("cannot save apk")
        // недокачанный или чужой файл установщику не отдаём
        val info = packageManager.getPackageArchiveInfo(updateApk.path, 0)
        if (info?.packageName != packageName) {
          updateApk.delete()
          throw IOException("not an Animoon apk")
        }
        report(JSONObject().put("event", "downloaded").put("received", received))
      }
    }

    /** Разрешено ли приложению ставить APK (Android 8+ спрашивает один раз) */
    @JavascriptInterface
    fun canInstall(): Boolean =
      Build.VERSION.SDK_INT < Build.VERSION_CODES.O || packageManager.canRequestPackageInstalls()

    /**
     * "ok" — открыт установщик, "permission" — открыты настройки разрешения, "missing" — файла нет,
     * "blocked" — открыть нечего: на части телевизоров нет ни экрана разрешения, ни установщика
     */
    @JavascriptInterface
    fun installUpdate(): String {
      val apk = updateApk
      if (!apk.exists()) return "missing"
      if (!canInstall()) {
        // на части телевизоров нет экрана «Установка неизвестных приложений» — тогда общие настройки безопасности
        val settings = listOf(
          Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:$packageName")),
          Intent(Settings.ACTION_SECURITY_SETTINGS)
        ).firstOrNull { it.resolveActivity(packageManager) != null } ?: return "blocked"
        return if (open(settings)) "permission" else "blocked"
      }
      val uri = FileProvider.getUriForFile(this@MainActivity, "$packageName.fileprovider", apk)
      val intent = Intent(Intent.ACTION_VIEW)
        .setDataAndType(uri, "application/vnd.android.package-archive")
        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
      if (intent.resolveActivity(packageManager) == null) return "blocked"
      return if (open(intent)) "ok" else "blocked"
    }

    /** Открыть экран системы; не нашёлся — false вместо падения приложения */
    private fun open(intent: Intent): Boolean = try {
      startActivity(intent)
      true
    } catch (e: ActivityNotFoundException) {
      false
    } catch (e: SecurityException) {
      false
    }

    private fun run(kind: String, task: () -> Unit) {
      if (worker?.isAlive == true) return report(error(kind, "busy"))
      worker = thread(name = "animoon-update") {
        try {
          task()
        } catch (e: Exception) {
          report(error(kind, e.message ?: e.javaClass.simpleName))
        }
      }
    }

    /** GitHub отвечает переадресацией на release-assets: HttpURLConnection идёт по ней сам (https → https) */
    private fun open(url: String): HttpURLConnection {
      val connection = URL(url).openConnection() as HttpURLConnection
      connection.connectTimeout = TIMEOUT_MS
      connection.readTimeout = TIMEOUT_MS
      connection.setRequestProperty("User-Agent", "Animoon")
      if (connection.responseCode != HttpURLConnection.HTTP_OK) throw IOException("HTTP ${connection.responseCode}")
      return connection
    }

    private fun error(kind: String, message: String): JSONObject =
      JSONObject().put("event", "error").put("kind", kind).put("message", message)

    private fun report(data: JSONObject) {
      val script = "window.__animoonUpdate && window.__animoonUpdate($data)"
      webView.post { webView.evaluateJavascript(script, null) }
    }
  }
}
