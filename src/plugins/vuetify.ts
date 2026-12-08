import '@mdi/font/css/materialdesignicons.css'
import 'vuetify/styles'

import { createVuetify, type ThemeDefinition } from 'vuetify'
import { ru } from 'vuetify/locale'
import { applyThemeVars, savedTheme, THEMES } from '@/utils/themes'

// цвета Vuetify повторяют CSS-переменные темы (src/utils/themes.ts, src/styles/main.scss)
const themes: Record<string, ThemeDefinition> = Object.fromEntries(THEMES.map(p => [p.id, {
  dark: !p.light,
  colors: {
    background: p.bg,
    surface: p.surface,
    'surface-variant': p.surface2,
    'on-background': p.light?.text ?? '#f5f6f8',
    'on-surface': p.light?.text ?? '#f5f6f8',
    primary: p.light?.text ?? '#f5f6f8',
    secondary: p.accent,
    'on-secondary': p.accentInk,
    warning: p.light?.warm ?? '#ffb547'
  }
}]))

const initial = savedTheme()
applyThemeVars(initial)

const vuetify = createVuetify({
  locale: { locale: 'ru', messages: { ru } },
  icons: { defaultSet: 'mdi' },
  theme: {
    defaultTheme: initial,
    themes
  },
  defaults: {
    VBtn: { rounded: 'lg' }
  }
})

/** Смена темы из настроек: переменные CSS и цвета компонентов Vuetify разом */
export function setTheme (id: string): void {
  applyThemeVars(id)
  void vuetify.theme.change(id)
}

export default vuetify
