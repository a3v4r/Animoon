import { readJson } from '@/utils/storage'

/** Темы: фон, поверхности, акцент; у светлых ещё текст и «чернила». «Ночь» повторяет src/styles/main.scss */
export interface Palette {
  id: ThemeId
  title: string
  bg: string
  surface: string
  surface2: string
  surface3: string
  accent: string
  /** текст на акцентной кнопке */
  accentInk: string
  /** подложка панелей поверх картинок, «r, g, b» */
  glass: string
  /** живой фон (components/shell/ThemeBackdrop.vue); у AMOLED и светлых нет */
  effect?: ThemeEffect
  /** светлая тема: свои цвета текста, линий и предупреждений, плеер остаётся тёмным */
  light?: { text: string, text2: string, text3: string, fg: string, warm: string, warmInk: string }
}

export type ThemeEffect = 'stars' | 'dusk' | 'petals' | 'fireflies' | 'ocean' | 'snow'

export type ThemeId = 'night' | 'amoled' | 'twilight' | 'sakura' | 'matcha' | 'ocean' | 'snow' | 'hanami'

// цвета текста тёмных тем (как в main.scss)
const DARK_TEXT = { text: '#f5f6f8', text2: '#b9bcc6', text3: '#8e929d', fg: '255, 255, 255', warm: '#ffb547', warmInk: '#2a1800' }

export const THEMES: Palette[] = [
  {
    id: 'night', title: 'Ночь',
    bg: '#0b0c10', surface: '#15171d', surface2: '#1e2129', surface3: '#262a33',
    accent: '#5ce1e6', accentInk: '#04272b', glass: '16, 18, 24', effect: 'stars'
  },
  {
    id: 'amoled', title: 'AMOLED',
    bg: '#000000', surface: '#0f1013', surface2: '#191a1f', surface3: '#23252b',
    accent: '#5ce1e6', accentInk: '#04272b', glass: '8, 8, 10'
  },
  {
    id: 'twilight', title: 'Сумерки',
    bg: '#0d0b14', surface: '#17141f', surface2: '#201c2b', surface3: '#2a2537',
    accent: '#b9a2ff', accentInk: '#1e1240', glass: '18, 15, 27', effect: 'dusk'
  },
  {
    id: 'sakura', title: 'Сакура',
    bg: '#110b0e', surface: '#1c1418', surface2: '#261c22', surface3: '#31242c',
    accent: '#ff93bd', accentInk: '#3b0a1f', glass: '24, 16, 20', effect: 'petals'
  },
  {
    id: 'matcha', title: 'Матча',
    bg: '#0a0f0c', surface: '#131a16', surface2: '#1b241f', surface3: '#242f28',
    accent: '#9ae08f', accentInk: '#0d2a0a', glass: '14, 20, 16', effect: 'fireflies'
  },
  {
    id: 'ocean', title: 'Океан',
    bg: '#07111a', surface: '#0e1a24', surface2: '#15232f', surface3: '#1d2e3c',
    accent: '#4cb8ff', accentInk: '#03213a', glass: '10, 18, 26', effect: 'ocean'
  },
  // светлые: --text-3 даёт контраст ≥ 4,5:1 на surface2
  {
    id: 'snow', title: 'Снег',
    bg: '#f4f7fb', surface: '#ffffff', surface2: '#e8eef6', surface3: '#dde5f0',
    accent: '#2563eb', accentInk: '#ffffff', glass: '255, 255, 255', effect: 'snow',
    light: { text: '#141a26', text2: '#465065', text3: '#5a6478', fg: '20, 26, 38', warm: '#a95a00', warmInk: '#fff7ec' }
  },
  {
    id: 'hanami', title: 'Ханами',
    bg: '#fbf4f6', surface: '#ffffff', surface2: '#f4e6eb', surface3: '#ecd9e0',
    accent: '#c2185b', accentInk: '#ffffff', glass: '255, 252, 253', effect: 'petals',
    light: { text: '#24141a', text2: '#5a3f49', text3: '#6e5560', fg: '36, 20, 26', warm: '#a95a00', warmInk: '#fff7ec' }
  }
]

/** светлые темы, которые заменили новыми: у кого они выбраны, получают замену */
const RENAMED: Record<string, ThemeId> = { day: 'snow', latte: 'hanami' }

export function palette (id: string | undefined): Palette {
  const real = id && RENAMED[id] ? RENAMED[id] : id
  return THEMES.find(t => t.id === real) ?? THEMES[0]!
}

function rgb (hex: string): string {
  const n = parseInt(hex.slice(1), 16)
  return `${n >> 16}, ${(n >> 8) & 255}, ${n & 255}`
}

/** Тема из сохранённых настроек: нужна до создания Vuetify и до mount, иначе мелькнёт «Ночь» */
export function savedTheme (): ThemeId {
  return palette(readJson<{ theme?: string }>('settings', {}).theme).id
}

export function applyThemeVars (id: string): void {
  const p = palette(id)
  const t = p.light ?? DARK_TEXT
  const root = document.documentElement
  const vars: Record<string, string> = {
    '--bg': p.bg,
    '--bg-rgb': rgb(p.bg),
    '--surface': p.surface,
    '--surface-2': p.surface2,
    '--surface-2-rgb': rgb(p.surface2),
    '--surface-3': p.surface3,
    '--surface-3-rgb': rgb(p.surface3),
    '--accent': p.accent,
    '--accent-rgb': rgb(p.accent),
    '--accent-ink': p.accentInk,
    '--accent-soft': `rgba(${rgb(p.accent)}, ${p.light ? 0.12 : 0.14})`,
    '--glass-rgb': p.glass,
    '--glass': `rgba(${p.glass}, ${p.light ? 0.82 : 0.72})`,
    '--text': t.text,
    '--text-2': t.text2,
    '--text-3': t.text3,
    '--fg-rgb': t.fg,
    // собраны из --fg-rgb в main.scss, но там значение уже вычислено для корня — задаём заново
    '--line': `rgba(${t.fg}, ${p.light ? 0.1 : 0.08})`,
    '--line-2': `rgba(${t.fg}, ${p.light ? 0.16 : 0.14})`,
    '--glass-line': `rgba(${t.fg}, 0.12)`,
    '--warm': t.warm,
    '--warm-ink': t.warmInk
  }
  for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value)
  root.toggleAttribute('data-light', Boolean(p.light))
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', p.bg)
}
