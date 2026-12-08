import { getVersion } from '@tauri-apps/api/app'
import { relaunch } from '@tauri-apps/plugin-process'
import { check, type Update } from '@tauri-apps/plugin-updater'
import { saveWindowState } from '@tauri-apps/plugin-window-state'
import { defineStore } from 'pinia'
import { computed, ref, shallowRef, watch } from 'vue'
import router from '@/router'
import { useProgressStore } from '@/stores/progress'
import { isDesktopApp, isTauri } from '@/utils/window'

const FIRST_CHECK_MS = 10_000
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000
const RETRY_MS = 30 * 60 * 1000
// Соединение с release-assets.githubusercontent.com иногда виснет без ошибки: ждём событий не дольше этого
const STALL_MS = 20_000
export const DOWNLOAD_ATTEMPTS = 3
// Зависшую попытку отменить нельзя, этот таймаут хотя бы завершит её в фоне
const DOWNLOAD_TIMEOUT_MS = 10 * 60 * 1000
// latest.json весит пару килобайт, без таймаута зависшая проверка крутится бесконечно
const CHECK_TIMEOUT_MS = 30_000

export type UpdaterStatus =
  'idle' | 'checking' | 'none' | 'available' | 'downloading' | 'ready' | 'installing' | 'error' | 'unsupported'

class StalledError extends Error {}

/**
 * Android: плагин updater Tauri там не работает. Проверку, скачивание APK и запуск установщика
 * делает MainActivity.Bridge, ответы приходят событиями в window.__animoonUpdate
 */
interface AndroidUpdater {
  checkUpdate: () => void
  downloadUpdate: (version: string) => void
  canInstall: () => boolean
  installUpdate: () => 'ok' | 'permission' | 'missing' | 'blocked'
}
type AndroidEvent =
  { event: 'checked', version: string } |
  { event: 'started', total: number } |
  { event: 'progress' | 'downloaded', received: number } |
  { event: 'error', kind: string, message: string }

const bridge = (window as unknown as { AnimoonAndroid?: Partial<AndroidUpdater> }).AnimoonAndroid
// в сборках без обновлялки у моста нет этих методов
const androidBridge = isTauri && bridge?.downloadUpdate ? bridge as AndroidUpdater : null
let androidListener: ((event: AndroidEvent) => void) | null = null
if (androidBridge) {
  (window as unknown as { __animoonUpdate: (event: AndroidEvent) => void }).__animoonUpdate = event => androidListener?.(event)
}

/** «2.0.13» новее «2.0.9» */
function isNewer (version: string, current: string): boolean {
  const a = version.split('.').map(Number)
  const b = current.split('.').map(Number)
  for (let i = 0; i < 3; i++) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0)
  }
  return false
}

function androidCheck (updater: AndroidUpdater): Promise<string> {
  return new Promise((resolve, reject) => {
    const done = (finish: () => void): void => {
      window.clearTimeout(timer)
      androidListener = null
      finish()
    }
    const timer = window.setTimeout(() => done(() => reject(new StalledError('check stalled'))), CHECK_TIMEOUT_MS + 10_000)
    androidListener = event => {
      if (event.event === 'checked') done(() => resolve(event.version))
      else if (event.event === 'error') done(() => reject(new Error(event.message)))
    }
    updater.checkUpdate()
  })
}

function message (e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

function isNetworkError (e: unknown): boolean {
  return e instanceof StalledError ||
    /error sending request|dns|timed out|timeout|connect|network|resolve host|reset|end of stream|incomplete/
      .test(message(e).toLowerCase())
}

function describe (e: unknown): string {
  const raw = message(e)
  console.warn('[updater]', raw)
  const text = raw.toLowerCase()
  if (e instanceof StalledError) return 'GitHub не отвечает'
  if (text.includes('valid release json')) return 'сервер обновлений не ответил'
  if (isNetworkError(e)) return 'нет соединения с GitHub'
  if (text.includes('signature')) return 'подпись обновления не прошла проверку'
  if (text.includes('http 404')) return 'в релизе нет файла для Android'
  return 'ошибка обновления'
}

export const useUpdaterStore = defineStore('updater', () => {
  const android = androidBridge !== null
  const supported = (isDesktopApp || android) && import.meta.env.PROD
  const progressStore = useProgressStore()

  const status = ref<UpdaterStatus>(supported ? 'idle' : 'unsupported')
  const update = shallowRef<Update | null>(null)
  const checkError = ref('')
  const installError = ref('')
  const received = ref(0)
  const total = ref<number | null>(null)
  const attempt = ref(0)
  const dismissed = ref('')
  const androidVersion = ref('')
  // Android 8+ один раз спрашивает, можно ли Animoon ставить приложения: ждём возврата из настроек
  const needsPermission = ref(false)
  let timer: number | undefined

  const version = computed(() => update.value?.version ?? androidVersion.value)
  const progress = computed(() => (total.value ? Math.min(1, received.value / total.value) : null))
  const busy = computed(() => ['downloading', 'ready', 'installing'].includes(status.value))
  const showBanner = computed(() => busy.value || (status.value === 'available' && version.value !== dismissed.value))
  // В плеере не ставим: позиция серии сохраняется только при выходе из него
  const inPlayer = computed(() => router.currentRoute.value.meta.fullscreenLayout === true)

  async function checkNow (manual = true): Promise<void> {
    if (!supported || status.value === 'checking' || busy.value) return
    const previous = status.value
    if (previous !== 'available') status.value = 'checking'
    checkError.value = ''
    try {
      if (androidBridge) {
        const [latest, current] = await Promise.all([androidCheck(androidBridge), getVersion()])
        if (busy.value) return
        androidVersion.value = isNewer(latest, current) ? latest : ''
        status.value = androidVersion.value ? 'available' : 'none'
        return
      }
      const found = await check({ timeout: CHECK_TIMEOUT_MS })
      // Пока шла проверка, могли начать установку: новый результат не нужен
      if (busy.value) {
        if (found && found !== update.value) void found.close().catch(() => {})
        return
      }
      if (update.value && update.value !== found) void update.value.close().catch(() => {})
      update.value = found
      status.value = found ? 'available' : 'none'
    } catch (e) {
      checkError.value = describe(e)
      if (busy.value) return
      if (update.value || androidVersion.value) status.value = 'available'
      else status.value = manual ? 'error' : previous
    }
  }

  /** Брошенная попытка может докачаться позже, её события и результат не учитываем */
  function downloadOnce (found: Update): Promise<void> {
    received.value = 0
    total.value = null
    return new Promise((resolve, reject) => {
      let settled = false
      let stallTimer: number | undefined
      const settle = (finish: () => void): void => {
        if (settled) return
        settled = true
        window.clearTimeout(stallTimer)
        finish()
      }
      const arm = (): void => {
        window.clearTimeout(stallTimer)
        stallTimer = window.setTimeout(() => settle(() => reject(new StalledError('download stalled'))), STALL_MS)
      }
      arm()
      found.download(event => {
        if (settled) return
        arm()
        if (event.event === 'Started') total.value = event.data.contentLength ?? null
        else if (event.event === 'Progress') received.value += event.data.chunkLength
      }, { timeout: DOWNLOAD_TIMEOUT_MS }).then(
        () => settle(resolve),
        (e: unknown) => settle(() => reject(e))
      )
    })
  }

  /** Как downloadOnce, но качает MainActivity: прогресс приходит событиями из Kotlin */
  function androidDownloadOnce (updater: AndroidUpdater): Promise<void> {
    received.value = 0
    total.value = null
    return new Promise((resolve, reject) => {
      let stallTimer: number | undefined
      const done = (finish: () => void): void => {
        window.clearTimeout(stallTimer)
        androidListener = null
        finish()
      }
      // у Kotlin свой таймаут чтения, этот — на случай, если событие не дошло совсем
      const arm = (): void => {
        window.clearTimeout(stallTimer)
        stallTimer = window.setTimeout(() => done(() => reject(new StalledError('download stalled'))), STALL_MS + 10_000)
      }
      arm()
      androidListener = event => {
        arm()
        if (event.event === 'started') total.value = event.total > 0 ? event.total : null
        else if (event.event === 'progress') received.value = event.received
        else if (event.event === 'downloaded') {
          received.value = event.received
          done(resolve)
        } else if (event.event === 'error') done(() => reject(new Error(event.message)))
      }
      updater.downloadUpdate(androidVersion.value)
    })
  }

  async function install (): Promise<void> {
    const found = update.value
    if ((!found && !androidVersion.value) || status.value !== 'available') return
    status.value = 'downloading'
    received.value = 0
    total.value = null
    installError.value = ''
    try {
      for (attempt.value = 1; ; attempt.value++) {
        try {
          if (found) await downloadOnce(found)
          else if (androidBridge) await androidDownloadOnce(androidBridge)
          break
        } catch (e) {
          if (attempt.value >= DOWNLOAD_ATTEMPTS || !isNetworkError(e)) throw e
          console.warn('[updater] попытка', attempt.value, message(e))
          received.value = 0
          total.value = null
          await new Promise(resolve => window.setTimeout(resolve, 2000))
        }
      }
      status.value = 'ready'
      if (!inPlayer.value) await finish()
    } catch (e) {
      installError.value = describe(e)
      status.value = 'available'
    }
  }

  /** Установщик Android открывается поверх приложения; заменив APK, система сама закроет процесс */
  async function finishAndroid (updater: AndroidUpdater): Promise<void> {
    status.value = 'installing'
    installError.value = ''
    await progressStore.flush(true).catch(() => {})
    // отказались в установщике — кнопка «Установить» остаётся
    status.value = 'ready'
    if (inPlayer.value) return
    const result = updater.installUpdate()
    needsPermission.value = result === 'permission'
    if (result === 'missing') {
      installError.value = 'файл обновления пропал, скачайте его заново'
      status.value = 'available'
    } else if (result === 'blocked') {
      installError.value = 'на этом устройстве система не даёт ставить приложения изнутри, установите APK вручную'
    }
  }

  async function finish (): Promise<void> {
    if (androidBridge) {
      if (status.value === 'ready' && !inPlayer.value) await finishAndroid(androidBridge)
      return
    }
    const found = update.value
    if (!found || status.value !== 'ready' || inPlayer.value) return
    status.value = 'installing'
    try {
      // Процесс завершится без обычного выхода, поэтому сохраняем всё заранее
      await Promise.allSettled([progressStore.flush(true), saveWindowState()])
      // Отправка могла занять до 15 с, за это время могли открыть серию
      if (inPlayer.value) {
        status.value = 'ready'
        return
      }
      await found.install()
      await relaunch()
    } catch (e) {
      installError.value = describe(e)
      status.value = 'ready'
    }
  }

  // flush 'post': плеер уже размонтирован и сохранил последнюю позицию
  watch(inPlayer, value => {
    if (!value && status.value === 'ready') void finish()
  }, { flush: 'post' })

  // вернулись из настроек с разрешением на установку — сразу открываем установщик
  if (androidBridge) {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible' || !needsPermission.value || status.value !== 'ready') return
      if (androidBridge.canInstall()) void finish()
    })
  }

  function dismiss (): void {
    dismissed.value = version.value
  }

  function start (): void {
    if (!supported || timer !== undefined) return
    timer = window.setTimeout(async function tick () {
      await checkNow(false)
      timer = window.setTimeout(tick, checkError.value ? RETRY_MS : CHECK_EVERY_MS)
    }, FIRST_CHECK_MS)
  }

  return {
    supported, android, needsPermission, status, version, checkError, installError, received, total, attempt, progress, busy, showBanner, inPlayer,
    checkNow, install, finish, dismiss, start
  }
})
