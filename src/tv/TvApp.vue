<template>
  <v-app class="tv-app">
    <tv-menu v-if="!fullscreen" />
    <main ref="mainEl" class="main" :class="{ 'main--menu': !fullscreen }">
      <router-view v-slot="{ Component, route: current }">
        <keep-alive :include="KEEP">
          <component :is="Component" :key="keepAliveKey(current)" />
        </keep-alive>
      </router-view>
    </main>

    <tv-update />

    <div v-if="askExit" class="exit" data-nav-modal role="dialog" aria-modal="true" aria-labelledby="tv-exit-title" @keydown.esc.stop="askExit = false">
      <div class="exit-box">
        <h2 id="tv-exit-title" class="exit-title font-display">Выйти из Animoon?</h2>
        <div class="exit-actions" data-nav="row">
          <button ref="stayBtn" class="ui-btn tv-btn tv-btn--primary" type="button" @click="askExit = false">Остаться</button>
          <button class="ui-btn tv-btn" type="button" @click="exit">Выйти</button>
        </div>
      </div>
    </div>
  </v-app>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { type RouteLocationNormalizedLoaded, useRoute, useRouter } from 'vue-router'
import { useAccountStore } from '@/stores/account'
import { useEpisodeIndexStore } from '@/stores/episodeIndex'
import { useProgressStore } from '@/stores/progress'
import { useUpdaterStore } from '@/stores/updater'
import { leaveApp, setTvExitHook } from '@/utils/tv'
import TvMenu from './TvMenu.vue'
import TvUpdate from './TvUpdate.vue'

const KEEP = ['TvHome', 'TvSearch', 'TvCatalog', 'TvSchedule', 'TvFavorites']
// разделы — одна копия в keep-alive, остальное по fullPath, чтобы пересоздавалось
const LISTS = new Set(['releases', 'search', 'catalog', 'schedule', 'favorites'])

const route = useRoute()
const account = useAccountStore()
// до монтирования страниц: избранное ждёт список id (account.whenReady)
const sessionReady = account.init()
const progress = useProgressStore()
const episodeIndex = useEpisodeIndexStore()
const updater = useUpdaterStore()

const fullscreen = computed(() => route.meta.fullscreenLayout === true)

function keepAliveKey (current: RouteLocationNormalizedLoaded): string {
  return LISTS.has(String(current.name)) ? String(current.name) : current.fullPath
}

// прокручивается main, общий для всех экранов: позицию каждого запоминаем сами, иначе новый экран
// откроется прокрученным туда, где был прошлый, и фокус встанет в середину
const router = useRouter()
const mainEl = ref<HTMLElement | null>(null)
const scrollPositions = new Map<string, number>()
router.beforeEach((_to, from) => {
  if (mainEl.value) scrollPositions.set(keepAliveKey(from), mainEl.value.scrollTop)
})
router.afterEach(async (to, _from, failure) => {
  if (failure) return
  await nextTick()
  if (mainEl.value) mainEl.value.scrollTop = scrollPositions.get(keepAliveKey(to)) ?? 0
})

const askExit = ref(false)
const stayBtn = ref<HTMLButtonElement | null>(null)
let focusBefore: HTMLElement | null = null

watch(askExit, async open => {
  if (open) {
    focusBefore = document.activeElement instanceof HTMLElement ? document.activeElement : null
    await nextTick()
    stayBtn.value?.focus()
  } else {
    focusBefore?.focus()
  }
})

function exit (): void {
  askExit.value = false
  leaveApp()
}

onMounted(async () => {
  setTvExitHook(() => { askExit.value = true })
  // обновление прямо с телевизора: без флешки
  updater.start()
  await sessionReady
  await progress.sync()
  void episodeIndex.resolveUnknown()
})

onBeforeUnmount(() => setTvExitHook(null))

window.addEventListener('beforeunload', () => { void progress.flush() })
window.addEventListener('focus', () => { void progress.sync(false) })
</script>

<style lang="scss" scoped>
@use './u' as *;

.main {
  position: fixed;
  inset: 0;
  overflow-x: hidden;
  overflow-y: auto;
  background: var(--bg);
}

.main--menu {
  left: u(72);
}

.main::-webkit-scrollbar {
  display: none;
}

.exit {
  position: fixed;
  inset: 0;
  z-index: 3000;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(5, 6, 9, 0.82);
}

.exit-box {
  min-width: u(360);
  padding: u(32) u(36);
  border-radius: u(16);
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--line-2);
  text-align: center;
}

.exit-title {
  margin-bottom: u(24);
  font-size: u(22);
  font-weight: 600;
}

.exit-actions {
  display: flex;
  justify-content: center;
  gap: u(12);
}
</style>
