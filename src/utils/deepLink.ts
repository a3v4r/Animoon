import { isTauri } from '@/utils/window'

/**
 * Ссылки animoon://… Приложение открыли по ссылке — она приходит в getCurrent;
 * уже запущено — в onOpenUrl (на Windows и Linux её передаёт второй запуск через single-instance).
 */
export async function listenDeepLinks (handler: (url: string) => void): Promise<void> {
  if (!isTauri) return
  try {
    const { getCurrent, onOpenUrl } = await import('@tauri-apps/plugin-deep-link')
    const current = await getCurrent()
    current?.forEach(url => handler(url))
    await onOpenUrl(urls => urls.forEach(url => handler(url)))
  } catch (e) {
    console.warn('deep link', e)
  }
}
