/**
 * Старые WebView на телевизорах (Android TV / Яндекс ТВ на Android 9–11, Chrome 87–98) — недостающие методы,
 * которыми пользуются Vuetify и наш код. Подключается первым в main.ts, на новых движках ничего не делает.
 */

function define (target: object, name: string, value: unknown): void {
  if (!(name in target)) Object.defineProperty(target, name, { value, writable: true, configurable: true })
}

// Chrome 93
define(Object, 'hasOwn', (object: object, key: PropertyKey) => Object.prototype.hasOwnProperty.call(object, key))

// Chrome 92
function at<T> (this: ArrayLike<T>, index: number): T | undefined {
  const i = Math.trunc(index) || 0
  const k = i < 0 ? this.length + i : i
  return k >= 0 && k < this.length ? this[k] : undefined
}
define(Array.prototype, 'at', at)
define(String.prototype, 'at', at)

// Chrome 97
define(Array.prototype, 'findLast', function <T> (this: T[], predicate: (value: T, index: number, array: T[]) => unknown, thisArg?: unknown) {
  for (let i = this.length - 1; i >= 0; i--) if (predicate.call(thisArg, this[i]!, i, this)) return this[i]
  return undefined
})
define(Array.prototype, 'findLastIndex', function <T> (this: T[], predicate: (value: T, index: number, array: T[]) => unknown, thisArg?: unknown) {
  for (let i = this.length - 1; i >= 0; i--) if (predicate.call(thisArg, this[i]!, i, this)) return i
  return -1
})

// Chrome 110
define(Array.prototype, 'toSorted', function <T> (this: T[], compare?: (a: T, b: T) => number) {
  return [...this].sort(compare)
})
define(Array.prototype, 'toReversed', function <T> (this: T[]) {
  return [...this].reverse()
})

// Chrome 98
if (typeof globalThis.structuredClone !== 'function') {
  define(globalThis, 'structuredClone', (value: unknown) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value))))
}

// Chrome 103: таймаут запросов в api/http.ts
if (typeof AbortSignal !== 'undefined' && !('timeout' in AbortSignal)) {
  define(AbortSignal, 'timeout', (ms: number) => {
    const controller = new AbortController()
    setTimeout(() => controller.abort(), ms)
    return controller.signal
  })
}

/** Убрать обёртки @layer из текста CSS (сами правила остаются на месте) */
function unwrapLayers (css: string): string {
  let text = css.replace(/@layer[^{};]*;/g, '')
  let start = text.search(/@layer[^{};]*\{/)
  while (start !== -1) {
    const open = text.indexOf('{', start)
    let depth = 1
    let i = open + 1
    for (; i < text.length && depth > 0; i++) {
      if (text[i] === '{') depth++
      else if (text[i] === '}') depth--
    }
    text = text.slice(0, start) + text.slice(open + 1, i - 1) + text.slice(i)
    start = text.search(/@layer[^{};]*\{/)
  }
  return text
}

// Chrome 99: @layer. Стили темы (цвета, .bg-*, .text-*) Vuetify пишет во время работы в свой <style> внутри
// @layer — старый движок выбрасывает их целиком. Сборка такие слои развернуть не может, разворачиваем на лету.
if (typeof window !== 'undefined' && !('CSSLayerBlockRule' in window)) {
  const fix = (node: Node): void => {
    if (node instanceof HTMLStyleElement && node.textContent?.includes('@layer')) node.textContent = unwrapLayers(node.textContent)
  }
  new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'characterData') fix(record.target.parentNode as Node)
      else {
        fix(record.target)
        record.addedNodes.forEach(fix)
      }
    }
  }).observe(document.documentElement, { childList: true, subtree: true, characterData: true })
}
