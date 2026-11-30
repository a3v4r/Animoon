import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import vuetify from 'vite-plugin-vuetify'

const host = process.env.TAURI_DEV_HOST
const android = process.env.TAURI_ENV_PLATFORM === 'android' || process.env.ANIMOON_OLD_WEBVIEW === '1'

/**
 * color-mix() есть только с Chrome 111. Vuetify чаще всего смешивает цвет темы (тройку r,g,b) с прозрачным —
 * это обычный rgba(). Остальные формы оставляем: без них только оттенки теней и рамок.
 */
const COLOR_MIX = /color-mix\(in srgb, rgb\(var\((--[\w-]+)\)\) (?:calc\(var\((--[\w-]+)\) \* ([\d.]+)%\)|([\d.]+)%), transparent\)/g
const lowerColorMix = {
  postcssPlugin: 'animoon-lower-color-mix',
  Declaration (decl: { value: string }) {
    if (!decl.value.includes('color-mix(')) return
    decl.value = decl.value.replace(COLOR_MIX, (_m: string, color: string, factor?: string, scaled?: string, plain?: string) =>
      factor ? `rgba(var(${color}), calc(var(${factor}) * ${Number(scaled) / 100}))` : `rgba(var(${color}), ${Number(plain) / 100})`)
  }
}

/**
 * Старые WebView на ТВ (Chrome < 99) не знают @layer и выбрасывают такие блоки целиком — Vuetify 4 остаётся
 * без стилей. Для Android разворачиваем слои: правила остаются в том же порядке, перевешивают по специфичности.
 */

const flattenLayers = {
  postcssPlugin: 'animoon-flatten-layers',
  AtRule: {
    layer (rule: { nodes?: unknown[], replaceWith: (nodes: unknown) => void, remove: () => void }) {
      if (rule.nodes && rule.nodes.length) rule.replaceWith(rule.nodes)
      else rule.remove()
    }
  }
}

export default defineConfig({
  plugins: [vue(), vuetify({ autoImport: true })],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url))
    }
  },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    // не localhost: Node на Windows резолвит его в ::1, а Tauri ждёт IPv4
    host: host || '127.0.0.1',
    hmr: host ? { protocol: 'ws', host, port: 1421 } : undefined,
    watch: { ignored: ['**/src-tauri/**'] }
  },
  envPrefix: ['VITE_', 'TAURI_ENV_*'],
  css: android ? { postcss: { plugins: [flattenLayers, lowerColorMix] } } : undefined,
  build: {
    // Android: и телевизоры со старым WebView (Android TV 11 — Chrome 90)
    target: process.env.TAURI_ENV_PLATFORM === 'windows' ? 'chrome105' : android ? ['chrome87', 'safari15'] : 'safari15',
    minify: !process.env.TAURI_ENV_DEBUG,
    sourcemap: !!process.env.TAURI_ENV_DEBUG
  }
})
