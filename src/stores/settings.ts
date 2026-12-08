import { defineStore } from 'pinia'
import { reactive, watch } from 'vue'
import { setTheme } from '@/plugins/vuetify'
import { readJson, writeJson } from '@/utils/storage'
import { palette, type ThemeId } from '@/utils/themes'

const KEY = 'settings'

export type UiScale = 'auto' | 1 | 1.25 | 1.5 | 1.75

export interface Settings {
  autoNext: boolean
  autoSkipOpening: boolean
  autoSkipEnding: boolean
  resume: boolean
  /** скорость, пока зажат экран (как на YouTube); 0 — выключено */
  holdRate: number
  /** id из src/utils/themes.ts */
  theme: ThemeId
  /** фон темы откликается на мышь, касания и прокрутку (components/shell/ThemeBackdrop.vue) */
  themeMotion: boolean
  notifications: boolean
  uiScale: UiScale
}

const defaults: Settings = {
  autoNext: true,
  autoSkipOpening: false,
  autoSkipEnding: false,
  resume: true,
  holdRate: 2,
  theme: 'night',
  // фон анимирован всегда, а отклик на мышь — по желанию: включается в настройках
  themeMotion: false,
  notifications: true,
  uiScale: 'auto'
}

export const useSettingsStore = defineStore('settings', () => {
  const settings = reactive<Settings>({ ...defaults, ...readJson<Partial<Settings>>(KEY, {}) })
  watch(settings, value => writeJson(KEY, value), { deep: true })
  // старые id тем («День», «Латте») — на их замену; после watch, чтобы замена сохранилась
  settings.theme = palette(settings.theme).id
  // начальную тему ставит plugins/vuetify.ts до mount, здесь только смена
  watch(() => settings.theme, setTheme)
  return { settings }
})
