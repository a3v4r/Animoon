import type { Router } from 'vue-router'

/**
 * Телевизор (Android TV, Яндекс ТВ): управление пультом. Стрелки переводят фокус на ближайший элемент
 * в эту сторону, OK — обычный Enter, «Назад» закрывает меню и панели, потом идёт назад по истории.
 * Плеер перехватывает клавиши сам через setTvKeyHook. В браузере ТВ-режим включается ?tv=1 (выключается ?tv=0).
 */

interface TvBridge {
  isTv?: () => boolean
  toBackground?: () => void
}
const android = (window as unknown as { AnimoonAndroid?: TvBridge }).AnimoonAndroid
const TV_KEY = 'ui.tv'

function detectTv (): boolean {
  try {
    if (android?.isTv?.()) return true
  } catch {
  }
  try {
    const query = new URLSearchParams(window.location.search).get('tv')
    if (query != null) localStorage.setItem(TV_KEY, query === '0' ? '0' : '1')
    return localStorage.getItem(TV_KEY) === '1'
  } catch {
    return false
  }
}

export const isTv = detectTv()

type Direction = 'left' | 'right' | 'up' | 'down'
const DIRECTIONS: Record<string, Direction> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }

/** Перехват клавиш экраном (плеер): true — обработано, навигацию не делаем */
type KeyHook = (event: KeyboardEvent) => boolean
/** Перехват «Назад»: true — экран закрыл что-то своё */
type BackHook = () => boolean

let keyHook: KeyHook | null = null
let backHook: BackHook | null = null

export function setTvKeyHook (hook: KeyHook | null): void {
  keyHook = hook
}

export function setTvBackHook (hook: BackHook | null): void {
  backHook = hook
}

/** Снять перехватчики экрана, если их ещё не заменил следующий экран (переход на другую серию) */
export function releaseTvHooks (key: KeyHook, back: BackHook): void {
  if (keyHook === key) keyHook = null
  if (backHook === back) backHook = null
}

const NATIVE = 'a[href], button, input, select, textarea'
const FOCUSABLE = `${NATIVE}, [tabindex]`

/** Скрытый чекбокс-переключатель (ToggleSwitch) виден и стоит там же, где его label */
function visual (el: HTMLElement): HTMLElement {
  return el.matches('input[type=checkbox], input[type=radio]') ? el.closest('label') ?? el : el
}

function rectOf (el: HTMLElement): DOMRect {
  return visual(el).getBoundingClientRect()
}

function isVisible (target: HTMLElement): boolean {
  if (target.closest('[inert], [aria-hidden="true"]')) return false
  const el = visual(target)
  const rect = el.getBoundingClientRect()
  if (rect.width < 2 || rect.height < 2) return false
  const check = (el as HTMLElement & { checkVisibility?: (options: object) => boolean }).checkVisibility
  if (check) return check.call(el, { checkOpacity: true, checkVisibilityCSS: true })
  const style = getComputedStyle(el)
  return style.visibility !== 'hidden' && style.opacity !== '0'
}

function focusables (scope: ParentNode): HTMLElement[] {
  return [...scope.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(el => {
    if ((el as HTMLButtonElement).disabled) return false
    // tabindex="-1" у своих элементов — «только программно» (заголовки, роуминг в GenreChips кроме кнопок)
    if (el.getAttribute('tabindex') === '-1' && !el.matches(NATIVE)) return false
    if (el.matches('input[type=hidden]')) return false
    // контейнер с роуминговым фокусом (v-list): ходим по его пунктам, а не по нему самому
    if (!el.matches(NATIVE) && el.querySelector(FOCUSABLE)) return false
    return isVisible(el)
  })
}

/** Открытое меню или диалог Vuetify: навигация только внутри него */
function overlayScope (): HTMLElement | null {
  const overlays = [...document.querySelectorAll<HTMLElement>('.v-overlay--active .v-overlay__content')]
  return overlays.at(-1) ?? null
}

function center (r: DOMRect): { x: number, y: number } {
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
}

/** Ближайший элемент в сторону dir: расстояние по направлению + штраф за сдвиг вбок (вверх-вниз), без сдвига (влево-вправо) */
function pick (from: DOMRect, items: HTMLElement[], dir: Direction): HTMLElement | null {
  const a = center(from)
  let best: HTMLElement | null = null
  let bestScore = Number.POSITIVE_INFINITY
  for (const el of items) {
    const r = rectOf(el)
    const b = center(r)
    let main: number
    let cross: number
    let offset: number
    if (dir === 'left' || dir === 'right') {
      if (dir === 'right' ? (b.x <= a.x + 1 || r.right <= from.right) : (b.x >= a.x - 1 || r.left >= from.left)) continue
      main = Math.max(0, dir === 'right' ? r.left - from.right : from.left - r.right)
      cross = Math.max(0, Math.max(from.top, r.top) - Math.min(from.bottom, r.bottom))
      // влево-вправо только в пределах той же «строки», иначе с героя прыгаем в шапку
      if (cross > 0) continue
      offset = Math.min(Math.abs(b.y - a.y), Math.abs(r.top - from.top))
    } else {
      if (dir === 'down' ? (b.y <= a.y + 1 || r.bottom <= from.bottom) : (b.y >= a.y - 1 || r.top >= from.top)) continue
      main = Math.max(0, dir === 'down' ? r.top - from.bottom : from.top - r.bottom)
      cross = Math.max(0, Math.max(from.left, r.left) - Math.min(from.right, r.right))
      // выравнивание по левому краю тоже считается: с широкого заголовка вниз — на первую кнопку
      offset = Math.min(Math.abs(b.x - a.x), Math.abs(r.left - from.left))
    }
    const score = main + cross * 3 + offset * 0.2
    if (score < bestScore) {
      bestScore = score
      best = el
    }
  }
  return best
}

// прокрутка сразу, без анимации: пока страница едет, координаты устаревают и следующее нажатие уходит не туда,
// а на слабых приставках плавная прокрутка ещё и дёргается
function focusEl (el: HTMLElement): void {
  el.focus({ preventScroll: true })
  visual(el).scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

/** Последний элемент контента под фокусом: из бокового меню вправо возвращаемся к нему */
let lastMain: HTMLElement | null = null

/** Боковое меню: влево из контента — на текущий раздел (или ближайший по высоте пункт) */
function focusRail (from: DOMRect): boolean {
  const items = [...document.querySelectorAll<HTMLElement>('.rail a[href], .rail button')].filter(el => isVisible(el))
  if (!items.length) return false
  const active = items.find(el => el.classList.contains('rail-item--active'))
  const y = center(from).y
  const nearest = items.reduce((best, el) => (Math.abs(center(rectOf(el)).y - y) < Math.abs(center(rectOf(best)).y - y) ? el : best))
  focusEl(active ?? nearest)
  return true
}

/** Куда ставить фокус, если его нет: ближе всего к запомненной точке или первый видимый в контенте */
const remembered = new Map<string, { x: number, y: number }>()
let currentPath = ''

/** Страницы прокручиваются внутри .main (App.vue), а не окном */
function scrollTop (): number {
  return document.querySelector('.main')?.scrollTop ?? 0
}

function focusInitial (scope: ParentNode = document): boolean {
  // в поле ввода сам фокус не ставим: на ТВ это сразу открывает экранную клавиатуру
  const all = focusables(scope).filter(el => !isTyping(el))
  const main = scope === document ? all.filter(el => el.closest('.main')) : all
  // пока контент страницы не загрузился, не уводим фокус в шапку
  const items = scope === document ? main : all
  if (!items.length) return false
  const point = scope === document ? remembered.get(currentPath) : undefined
  // экран может сам указать, с чего начать (data-tv-autofocus)
  let best: HTMLElement | undefined = point ? undefined : items.find(el => el.hasAttribute('data-tv-autofocus'))
  if (best) {
    focusEl(best)
    return true
  }
  if (point) {
    let bestDistance = Number.POSITIVE_INFINITY
    for (const el of items) {
      const c = center(rectOf(el))
      const distance = Math.hypot(c.x - point.x, c.y + scrollTop() - point.y)
      if (distance < bestDistance) {
        bestDistance = distance
        best = el
      }
    }
  } else {
    const inView = items.filter(el => {
      const r = rectOf(el)
      return r.bottom > 0 && r.top < window.innerHeight
    })
    best = [...(inView.length ? inView : items)].sort((x, y) => {
      const rx = rectOf(x)
      const ry = rectOf(y)
      return Math.abs(rx.top - ry.top) > 8 ? rx.top - ry.top : rx.left - ry.left
    })[0]
  }
  if (!best) return false
  focusEl(best)
  return true
}

/** Нечего выбрать в эту сторону: прокручиваем ближайший прокручиваемый блок (текст описания и т. п.) */
function scrollAround (from: Element | null, dir: Direction): void {
  const vertical = dir === 'up' || dir === 'down'
  let node: Element | null = from
  while (node && node !== document.documentElement) {
    const style = getComputedStyle(node)
    const overflow = vertical ? style.overflowY : style.overflowX
    const scrollable = vertical ? node.scrollHeight > node.clientHeight + 1 : node.scrollWidth > node.clientWidth + 1
    if (scrollable && /(auto|scroll)/.test(overflow)) break
    node = node.parentElement
  }
  const target = node && node !== document.documentElement ? node : document.querySelector('.main') ?? document.scrollingElement
  if (!target) return
  const step = (vertical ? target.clientHeight : target.clientWidth) * 0.4
  const sign = dir === 'down' || dir === 'right' ? 1 : -1
  target.scrollBy({ [vertical ? 'top' : 'left']: step * sign })
}

function move (dir: Direction): void {
  const overlay = overlayScope()
  const scope: ParentNode = overlay ?? document
  const active = document.activeElement instanceof HTMLElement ? document.activeElement : null
  if (!active || active === document.body || (overlay && !overlay.contains(active)) || !isVisible(active)) {
    if (!focusInitial(scope)) scrollAround(null, dir)
    return
  }
  // из бокового меню вправо — туда, где были в контенте
  if (!overlay && dir === 'right' && active.closest('.rail')) {
    if (lastMain?.isConnected && isVisible(lastMain)) focusEl(lastMain)
    else focusInitial()
    return
  }
  const items = focusables(scope).filter(el => el !== active && !el.contains(active) && !active.contains(el))
  // вверх-вниз: боковое меню — отдельная колонка, в неё и из неё только влево-вправо
  if (!overlay && (dir === 'up' || dir === 'down')) {
    const inRail = !!active.closest('.rail')
    for (let i = items.length - 1; i >= 0; i--) if (!!items[i]!.closest('.rail') !== inRail) items.splice(i, 1)
  }
  const next = pick(rectOf(active), items, dir)
  // в боковое меню входим всегда на текущий раздел, а не на пункт, случайно оказавшийся на той же высоте
  if (next && !overlay && next.closest('.rail') && active.closest('.main') && focusRail(rectOf(active))) return
  if (next) focusEl(next)
  else if (!overlay && dir === 'left' && active.closest('.main') && focusRail(rectOf(active))) return
  else scrollAround(active, dir)
}

/** Стрелка должна остаться в поле ввода: каретка не у края или многострочный текст */
function keepsInField (el: Element | null, dir: Direction): boolean {
  if (el instanceof HTMLTextAreaElement) return true
  if (el instanceof HTMLInputElement) {
    if (el.type === 'range') return dir === 'left' || dir === 'right'
    if (!isTyping(el) || dir === 'up' || dir === 'down') return false
    const start = el.selectionStart ?? 0
    const end = el.selectionEnd ?? 0
    return dir === 'left' ? start > 0 || end > 0 : end < el.value.length
  }
  // ползунок перемотки сам обрабатывает влево/вправо
  return el instanceof HTMLElement && el.getAttribute('role') === 'slider' && (dir === 'left' || dir === 'right')
}

function isTyping (el: Element | null): boolean {
  return el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !['range', 'checkbox', 'radio', 'button', 'submit'].includes(el.type))
}

let router: Router | null = null

function goBack (): void {
  if (backHook?.()) return
  if (overlayScope()) {
    const target = document.activeElement ?? document.body
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }))
    return
  }
  if (!router) return
  const route = router.currentRoute.value
  if (window.history.state?.back) router.back()
  // открыли по ссылке или после перезапуска: из плеера — к релизу, отовсюду — на главную, с главной — свернуть
  else if (route.name === 'watch') void router.push({ name: 'release', params: { id: route.params.id } })
  else if (route.name !== 'releases') void router.push({ name: 'releases' })
  else android?.toBackground?.()
}

function onKeydown (event: KeyboardEvent): void {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
  if (keyHook?.(event)) {
    event.preventDefault()
    event.stopPropagation()
    return
  }
  if (event.key === 'GoBack' || event.key === 'BrowserBack' || (event.key === 'Backspace' && !isTyping(event.target as Element))) {
    event.preventDefault()
    goBack()
    return
  }
  const dir = DIRECTIONS[event.key]
  if (!dir || keepsInField(document.activeElement, dir)) return
  event.preventDefault()
  // свои стрелки у списков Vuetify и плеера не нужны: фокус двигаем мы
  event.stopPropagation()
  move(dir)
}

/** Данные страницы приходят позже: ставим фокус, когда что-то появилось, если пользователь сам ещё не нажал */
function autoFocus (): void {
  let tries = 0
  const timer = window.setInterval(() => {
    tries++
    const free = !document.activeElement || document.activeElement === document.body
    if (!free || focusInitial() || tries > 40) window.clearInterval(timer)
  }, 150)
}

export async function startTv (appRouter: Router): Promise<void> {
  if (!isTv) return
  router = appRouter
  document.documentElement.classList.add('tv')
  window.addEventListener('keydown', onKeydown, true)
  document.addEventListener('focusin', event => {
    const target = event.target
    if (target instanceof HTMLElement && target.closest('.main')) lastMain = target
  })

  currentPath = appRouter.currentRoute.value.fullPath
  appRouter.beforeEach((_to, from) => {
    const active = document.activeElement
    if (active instanceof HTMLElement && active !== document.body) {
      const c = center(rectOf(active))
      remembered.set(from.fullPath, { x: c.x, y: c.y + scrollTop() })
    }
  })
  appRouter.afterEach(to => {
    currentPath = to.fullPath
    lastMain = null
    // в плеере без фокуса: стрелки перематывают, ↑/↓ открывают панель (WatchView.onTvKey)
    if (to.name === 'watch') return
    autoFocus()
  })
  if (appRouter.currentRoute.value.name !== 'watch') autoFocus()

  if (android) {
    try {
      const { onBackButtonPress } = await import('@tauri-apps/api/app')
      await onBackButtonPress(() => goBack())
    } catch (e) {
      console.warn('tv back', e)
    }
  }
}
