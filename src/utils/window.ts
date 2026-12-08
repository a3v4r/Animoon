import { getCurrentWindow } from '@tauri-apps/api/window'
import { openUrl } from '@tauri-apps/plugin-opener'

export const isTauri = '__TAURI_INTERNALS__' in window
export const isMobile = /Android|iPhone|iPad/i.test(navigator.userAgent)
// окно с рамкой, масштабом и автообновлением бывает только на десктопе
export const isDesktopApp = isTauri && !isMobile

const appWindow = isDesktopApp ? getCurrentWindow() : null

/** Мост из MainActivity.kt: системные отступы и полный экран плеера */
interface AndroidBridge {
  setFullscreen: (value: boolean) => void
  /** «верх,право,низ,лево» в CSS-пикселях */
  insets: () => string
  /** нет в сборках до светлых тем */
  setLightBars?: (light: boolean) => void
}
const android = (window as unknown as { AnimoonAndroid?: AndroidBridge }).AnimoonAndroid

// env(safe-area-inset-*) в WebView знает только про вырез и строку состояния, полоска жестов внизу не учтена
function applyInsets (): void {
  if (!android) return
  const [top, right, bottom, left] = android.insets().split(',').map(Number)
  const style = document.documentElement.style
  const side = (name: string, value: number | undefined) =>
    style.setProperty(`--safe-${name}`, `max(env(safe-area-inset-${name}, 0px), ${value ?? 0}px)`)
  side('top', top)
  side('right', right)
  side('bottom', bottom)
  side('left', left)
}
if (android) {
  applyInsets()
  // поворот и скрытие панелей в плеере меняют отступы
  window.addEventListener('resize', () => requestAnimationFrame(applyInsets))
}

async function setMobileFullscreen (value: boolean): Promise<void> {
  if (android) {
    android.setFullscreen(value)
    return
  }
  try {
    if (value && !document.fullscreenElement) await document.documentElement.requestFullscreen()
    else if (!value && document.fullscreenElement) await document.exitFullscreen()
  } catch {
  }
}

/** Значки строки состояния Android: тёмные на светлой теме, светлые на тёмной и в плеере */
export function setLightSystemBars (light: boolean): void {
  android?.setLightBars?.(light)
}

export const windowControls = {
  minimize: () => appWindow?.minimize(),
  toggleMaximize: () => appWindow?.toggleMaximize(),
  close: () => appWindow?.close(),
  isFullscreen: async () => (await appWindow?.isFullscreen()) ?? false,
  setFullscreen: (value: boolean) => (appWindow ? appWindow.setFullscreen(value) : setMobileFullscreen(value)),
  isMaximized: async () => (await appWindow?.isMaximized()) ?? false,
  onResized: (callback: () => void) => appWindow?.onResized(callback)
}

export function openExternal (url: string): void {
  if (isTauri) void openUrl(url)
  else window.open(url, '_blank', 'noopener')
}
