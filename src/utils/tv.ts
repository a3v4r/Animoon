import type { Router } from 'vue-router'

/**
 * Телевизор (Android TV, Яндекс ТВ): управление пультом. Экраны ТВ-интерфейса (src/tv) размечены группами:
 * data-nav="row" — ряд (←/→ по порядку), "list" — столбец (↑/↓ по порядку), "grid" — сетка (по геометрии внутри).
 * Из группы выходим к ближайшему элементу в ту сторону; в ряд и столбец входим на запомненный элемент.
 * Вне групп (плеер, вход) — ближайший элемент в эту сторону. OK — обычный Enter. «Назад» лесенкой:
 * панели и меню → из раздела в боковое меню → на главную → «Выйти?». Плеер перехватывает клавиши через
 * setTvKeyHook. В браузере ТВ-режим включается ?tv=1 (выключается ?tv=0).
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
/** ТВ-интерфейс спрашивает «Выйти?» сам; без него приложение просто сворачивается */
let exitHook: (() => void) | null = null

export function setTvExitHook (hook: (() => void) | null): void {
  exitHook = hook
}

/** Свернуть приложение (кнопка «Выйти» в вопросе о выходе) */
export function leaveApp (): void {
  android?.toBackground?.()
}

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

/** Открытое меню или диалог (Vuetify или свой с data-nav-modal): навигация только внутри него */
function overlayScope (): HTMLElement | null {
  const overlays = [...document.querySelectorAll<HTMLElement>('.v-overlay--active .v-overlay__content, [data-nav-modal]')]
  return overlays.at(-1) ?? null
}

type GroupKind = 'row' | 'list' | 'grid'

function groupOf (el: Element): HTMLElement | null {
  return el.parentElement?.closest<HTMLElement>('[data-nav]') ?? null
}

function kindOf (group: HTMLElement): GroupKind {
  const kind = group.dataset.nav
  return kind === 'row' || kind === 'list' ? kind : 'grid'
}

/** Последний элемент под фокусом в каждой группе: в ряд возвращаемся туда же */
const groupMemory = new WeakMap<HTMLElement, HTMLElement>()

/** Шаг внутри группы; null — дошли до края, выходим из группы */
function stepInGroup (group: HTMLElement, active: HTMLElement, dir: Direction): HTMLElement | null {
  const kind = kindOf(group)
  const items = focusables(group).filter(el => groupOf(el) === group)
  if (kind === 'grid') return pick(rectOf(active), items.filter(el => el !== active), dir)
  const along = kind === 'row' ? (dir === 'left' || dir === 'right') : (dir === 'up' || dir === 'down')
  if (!along) return null
  const index = items.indexOf(active)
  if (index === -1) return null
  return items[index + (dir === 'right' || dir === 'down' ? 1 : -1)] ?? null
}

/**
 * Экран сам задаёт, куда войти в ряд в первый раз (список серий — на серию, которую смотреть дальше),
 * и прокручивает ряд к ней, не трогая фокус
 */
export function setNavEntry (el: HTMLElement): void {
  const group = groupOf(el)
  if (!group) return
  groupMemory.set(group, el)
  const sx = scrollerOf(el, 'x')
  if (sx) {
    const r = el.getBoundingClientRect()
    const s = sx.getBoundingClientRect()
    sx.scrollLeft += shift(r.left, r.right, s.left, s.right, Math.min(s.width * 0.08, 120))
  }
}

/** Входим в ряд или столбец: на запомненный элемент, если он ещё на месте */
function entryOf (target: HTMLElement): HTMLElement {
  const group = groupOf(target)
  if (!group || kindOf(group) === 'grid') return target
  const remembered = groupMemory.get(group)
  return remembered?.isConnected && groupOf(remembered) === group && isVisible(remembered) ? remembered : target
}

function center (r: DOMRect): { x: number, y: number } {
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
}

/**
 * Ближайший элемент в сторону dir: расстояние по направлению + штраф за сдвиг вбок (вверх-вниз), без сдвига (влево-вправо).
 * loose: влево-вправо и со сдвигом по высоте (из клавиатуры поиска в результаты, которые начинаются ниже)
 */
function pick (from: DOMRect, items: HTMLElement[], dir: Direction, loose = false): HTMLElement | null {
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
      if (cross > 0 && !loose) continue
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

/** Ближайший предок, который прокручивается по этой оси */
function scrollerOf (el: Element, axis: 'x' | 'y'): HTMLElement | null {
  let node = el.parentElement
  while (node && node !== document.body && node !== document.documentElement) {
    const style = getComputedStyle(node)
    const overflow = axis === 'x' ? style.overflowX : style.overflowY
    const scrollable = axis === 'x' ? node.scrollWidth > node.clientWidth + 1 : node.scrollHeight > node.clientHeight + 1
    if (scrollable && /(auto|scroll)/.test(overflow)) return node
    node = node.parentElement
  }
  return null
}

/** Сдвинуть прокрутку так, чтобы [start, end] оказался внутри [min + pad, max - pad] */
function shift (start: number, end: number, min: number, max: number, pad: number): number {
  if (end - start > max - min - pad * 2) return start - min - pad
  if (start < min + pad) return start - min - pad
  if (end > max - pad) return end - max + pad
  return 0
}

/**
 * Показать элемент: ряд прокручивается так, чтобы был виден и сосед, страница — так, чтобы был виден
 * весь блок ряда с заголовком (data-nav-block). Сразу, без анимации: пока страница едет, координаты устаревают
 * и следующее нажатие уходит не туда, а на слабых приставках плавная прокрутка ещё и дёргается.
 */
function reveal (el: HTMLElement): void {
  const target = visual(el)
  const sx = scrollerOf(target, 'x')
  if (sx) {
    const r = target.getBoundingClientRect()
    const s = sx.getBoundingClientRect()
    const dx = shift(r.left, r.right, s.left, s.right, Math.min(s.width * 0.08, 120))
    if (dx) sx.scrollLeft += dx
  }
  const block = el.closest('[data-nav-block]') ?? target
  const sy = scrollerOf(block, 'y')
  if (sy) {
    const r = block.getBoundingClientRect()
    const s = sy.getBoundingClientRect()
    const dy = shift(r.top, r.bottom, s.top, s.bottom, Math.min(s.height * 0.05, 48))
    if (dy) sy.scrollTop += dy
  }
  if (!sx && !sy) target.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

function focusEl (el: HTMLElement): void {
  el.focus({ preventScroll: true })
  reveal(el)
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

/** Куда ставить фокус, если его нет: на тот же элемент (экран из keep-alive), ближе всего к запомненной точке или первый видимый в контенте */
const remembered = new Map<string, { x: number, y: number }>()
const rememberedEl = new Map<string, HTMLElement>()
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
  const same = scope === document ? rememberedEl.get(currentPath) : undefined
  if (same?.isConnected && items.includes(same)) {
    focusEl(same)
    return true
  }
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
  const inRail = !!active.closest('.rail')
  // из бокового меню вправо — туда, где были в контенте
  if (!overlay && dir === 'right' && inRail) {
    if (lastMain?.isConnected && isVisible(lastMain)) focusEl(lastMain)
    else focusInitial()
    return
  }
  const group = groupOf(active)
  if (group && (!overlay || overlay.contains(group))) {
    const step = stepInGroup(group, active, dir)
    if (step) {
      focusEl(step)
      return
    }
    // меню — столбец: у его краёв дальше некуда
    if (!overlay && inRail) return
  }
  const items = focusables(scope).filter(el =>
    el !== active && !el.contains(active) && !active.contains(el) && (!group || groupOf(el) !== group))
  // вверх-вниз: боковое меню — отдельная колонка, в неё и из неё только влево-вправо
  if (!overlay && (dir === 'up' || dir === 'down')) {
    for (let i = items.length - 1; i >= 0; i--) if (!!items[i]!.closest('.rail') !== inRail) items.splice(i, 1)
  }
  const from = rectOf(active)
  const next = pick(from, items, dir)
  // в боковое меню входим всегда на текущий раздел, а не на пункт, случайно оказавшийся на той же высоте
  if (next && !overlay && next.closest('.rail') && active.closest('.main') && focusRail(from)) return
  if (next) {
    focusEl(entryOf(next))
    return
  }
  if (!overlay && dir === 'left' && active.closest('.main') && focusRail(from)) return
  // вбок с другой высоты — только из сетки (клавиатура поиска → результаты) и только на видимое на экране:
  // из конца ряда иначе уехали бы в соседний ряд, в карточку, прокрученную за край
  const sideways = (dir === 'left' || dir === 'right') && (!group || kindOf(group) === 'grid')
  const onScreen = items.filter(el => {
    const r = rectOf(el)
    return r.left >= 0 && r.right <= window.innerWidth
  })
  const loose = sideways ? pick(from, onScreen, dir, true) : null
  if (loose) focusEl(entryOf(loose))
  // в группах ТВ-интерфейса дальше некуда — стоим на месте, а не сдвигаем страницу
  else if (!group) scrollAround(active, dir)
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

/** Разделы бокового меню: «Назад» в них не листает историю, а идёт лесенкой к выходу */
const SECTIONS = new Set(['releases', 'search', 'catalog', 'schedule', 'favorites', 'settings'])

function goBack (): void {
  if (backHook?.()) return
  const overlay = overlayScope()
  if (overlay) {
    const active = document.activeElement
    const target = active && overlay.contains(active) ? active : overlay
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }))
    return
  }
  if (!router) return
  const route = router.currentRoute.value
  if (SECTIONS.has(String(route.name))) {
    const active = document.activeElement
    const inRail = active instanceof HTMLElement && !!active.closest('.rail')
    // из контента — в меню на текущий раздел, из меню — на главную, с главной — «Выйти?»
    if (!inRail && focusRail(active instanceof HTMLElement ? rectOf(active) : new DOMRect())) return
    if (route.name !== 'releases') void router.push({ name: 'releases' })
    else if (exitHook) exitHook()
    else android?.toBackground?.()
    return
  }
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
  // раздел выбрали в меню — фокус переходит в контент, как только он появится (если пользователь не ушёл с пункта)
  const start = document.activeElement
  const fromRail = start instanceof HTMLElement && start.closest('.rail') ? start : null
  const timer = window.setInterval(() => {
    tries++
    const active = document.activeElement
    const free = !active || active === document.body || (fromRail != null && active === fromRail)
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
    if (!(target instanceof HTMLElement)) return
    if (target.closest('.main')) lastMain = target
    const group = groupOf(target)
    if (group) groupMemory.set(group, target)
  })

  currentPath = appRouter.currentRoute.value.fullPath
  appRouter.beforeEach((_to, from) => {
    // из меню переходим в раздел — возвращаться потом надо в контент, а не в меню
    const active = lastMain?.isConnected ? lastMain : document.activeElement
    if (active instanceof HTMLElement && active !== document.body) {
      const c = center(rectOf(active))
      remembered.set(from.fullPath, { x: c.x, y: c.y + scrollTop() })
      rememberedEl.set(from.fullPath, active)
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
