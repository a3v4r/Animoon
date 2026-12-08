<template>
  <v-app>
    <theme-backdrop />
    <app-title-bar v-if="!hideChrome" :solid="barSolid" />
    <app-rail v-if="showRail" @reselect="scrollToTop" />
    <main
      ref="mainEl"
      class="main"
      :class="{ 'main--rail': showRail, 'main--bar': !hideChrome, 'main--under-bar': !hideChrome && !isHero }"
      @scroll.passive="onScroll"
    >
      <router-view v-slot="{ Component, route: current }">
        <keep-alive :include="['ReleasesView', 'CatalogView', 'ScheduleView', 'FavoritesView']">
          <component :is="Component" :key="keepAliveKey(current)" />
        </keep-alive>
      </router-view>
    </main>
    <update-banner :hide-plaque="hideChrome" />
    <invite-banner />
  </v-app>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watchEffect } from 'vue'
import { type RouteLocationNormalizedLoaded, useRoute, useRouter } from 'vue-router'
import AppRail from '@/components/shell/AppRail.vue'
import AppTitleBar from '@/components/shell/AppTitleBar.vue'
import ThemeBackdrop from '@/components/shell/ThemeBackdrop.vue'
import UpdateBanner from '@/components/shell/UpdateBanner.vue'
import InviteBanner from '@/components/together/InviteBanner.vue'
import { useAccountStore } from '@/stores/account'
import { useEpisodeIndexStore } from '@/stores/episodeIndex'
import { useNotificationsStore } from '@/stores/notifications'
import { useProgressStore } from '@/stores/progress'
import { useSettingsStore } from '@/stores/settings'
import { useUpdaterStore } from '@/stores/updater'
import { useWatchTogetherStore } from '@/stores/watchTogether'
import { listenDeepLinks } from '@/utils/deepLink'
import { palette } from '@/utils/themes'
import { setLightSystemBars } from '@/utils/window'

const route = useRoute()
const router = useRouter()
const account = useAccountStore()
// до монтирования страниц: избранное ждёт список id (account.whenReady), а onMounted страницы срабатывает раньше нашего
const sessionReady = account.init()
const progress = useProgressStore()
const notifications = useNotificationsStore()
const episodeIndex = useEpisodeIndexStore()

const hideChrome = computed(() => route.meta.fullscreenLayout === true)
const showRail = computed(() => route.meta.fullscreenLayout !== true)
const isHero = computed(() => route.meta.hero === true)

const scrolled = ref(false)
const barSolid = computed(() => !isHero.value || scrolled.value)
function onScroll (): void {
  scrolled.value = (mainEl.value?.scrollTop ?? 0) > 8
}

// списки по имени (одна копия в keep-alive), остальное по fullPath, чтобы пересоздавалось
const LISTS = new Set(['releases', 'catalog', 'schedule', 'favorites'])
function keepAliveKey (current: RouteLocationNormalizedLoaded): string {
  return LISTS.has(String(current.name)) ? String(current.name) : current.fullPath
}

// скроллится main, а не окно, поэтому позицию списков запоминаем сами
const mainEl = ref<HTMLElement | null>(null)
const scrollPositions = new Map<string, number>()
router.beforeEach((_to, from) => {
  if (mainEl.value) scrollPositions.set(keepAliveKey(from), mainEl.value.scrollTop)
})
router.afterEach(async (to, _from, failure) => {
  if (failure) return
  await nextTick()
  if (mainEl.value) mainEl.value.scrollTop = scrollPositions.get(keepAliveKey(to)) ?? 0
  onScroll()
})

function scrollToTop (): void {
  const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  mainEl.value?.scrollTo({ top: 0, behavior: smooth ? 'smooth' : 'auto' })
}

const updater = useUpdaterStore()
const together = useWatchTogetherStore()

// плеер тёмный в любой теме, поэтому значки строки состояния светлые там всегда
const { settings } = useSettingsStore()
watchEffect(() => setLightSystemBars(Boolean(palette(settings.theme).light) && !hideChrome.value))

onMounted(async () => {
  updater.start()
  together.start()
  void listenDeepLinks(url => together.openLink(url))
  await sessionReady
  notifications.start()
  await progress.sync()
  void episodeIndex.resolveUnknown()
})

window.addEventListener('beforeunload', () => { void progress.flush() })
window.addEventListener('focus', () => { void progress.sync(false) })
</script>

<style scoped>
.main {
  position: fixed;
  inset: 0;
  overflow-x: hidden;
  overflow-y: auto;
  /* фон даёт v-app, сквозь main виден живой фон темы (ThemeBackdrop) */
  background: transparent;
}

.main--rail {
  left: var(--rail-width);
  bottom: var(--nav-height);
}

.main--under-bar {
  padding-top: var(--bar-height);
}

.main--bar::-webkit-scrollbar-track {
  margin-top: var(--bar-height);
}
</style>
