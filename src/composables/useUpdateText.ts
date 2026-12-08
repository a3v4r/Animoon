import { computed } from 'vue'
import { DOWNLOAD_ATTEMPTS, useUpdaterStore } from '@/stores/updater'

/** Заголовок и пояснение к обновлению: общие для баннера и ТВ */
export function useUpdateText () {
  const updater = useUpdaterStore()

  const title = computed(() => {
    switch (updater.status) {
      case 'downloading': return `Скачивается версия ${updater.version}`
      case 'ready': return `Версия ${updater.version} скачана`
      case 'installing': return `Устанавливается версия ${updater.version}`
      default: return `Доступна версия ${updater.version}`
    }
  })

  const sub = computed(() => {
    if (updater.installError) return `Не удалось обновиться: ${updater.installError}.`
    if (updater.android) {
      switch (updater.status) {
        case 'downloading': return downloadText()
        case 'ready':
          if (updater.needsPermission) return 'Разрешите Animoon устанавливать приложения и вернитесь сюда.'
          return updater.inPlayer ? 'Установщик Android откроется, когда вы выйдете из плеера.' : 'Откроется установщик Android.'
        case 'installing': return 'Сохраняем, где вы остановились…'
        default: return 'Скачается, затем Android попросит подтвердить установку.'
      }
    }
    switch (updater.status) {
      case 'downloading': return downloadText()
      case 'ready': return 'Установится, когда вы выйдете из плеера; приложение перезапустится.'
      case 'installing': return 'Приложение сейчас перезапустится.'
      default: return 'Приложение перезапустится после установки.'
    }
  })

  function mb (bytes: number): string {
    return (bytes / 1024 / 1024).toFixed(1).replace('.', ',')
  }

  /** Пока GitHub не начал отдавать файл, процентов нет: показываем, что ждём соединения */
  function downloadText (): string {
    if (updater.total && updater.progress != null) {
      return `${Math.round(updater.progress * 100)}% · ${mb(updater.received)} из ${mb(updater.total)} МБ`
    }
    if (updater.received) return `${mb(updater.received)} МБ`
    if (updater.attempt > 1) return `GitHub не ответил, пробую ещё раз (${updater.attempt} из ${DOWNLOAD_ATTEMPTS})…`
    return 'Соединение с GitHub…'
  }

  return { title, sub }
}
