<template>
  <div class="home">
    <div v-if="loading && !latest.length" class="tv-state">
      <v-progress-circular indeterminate size="48" />
    </div>

    <div v-else-if="error && !latest.length" class="tv-state">
      <div>Не удалось загрузить: {{ error }}</div>
      <button class="ui-btn tv-btn tv-btn--primary" type="button" data-tv-autofocus @click="load">Повторить</button>
    </div>

    <template v-else>
      <!-- о карточке под фокусом: название, описание, сколько посмотрено -->
      <header class="info">
        <img v-if="art" class="art" :src="art" alt="">
        <div class="info-text">
          <h1 class="info-title font-display clamp-2">{{ shown?.name.main }}</h1>
          <div class="info-meta">
            <span v-if="shownStatus" class="info-status">{{ shownStatus }}</span>
            <span>{{ shownMeta }}</span>
          </div>
          <p v-if="shown?.description" class="info-desc clamp-3">{{ shown.description }}</p>
        </div>
      </header>

      <div class="rows">
        <tv-row v-if="continueList.length" title="Продолжить просмотр">
          <tv-card
            v-for="(r, i) in continueList"
            :key="r.id"
            :release="r"
            :to="resumeTo(r)"
            :note="resumeNote(r)"
            :data-tv-autofocus="i === 0 || undefined"
            @focus="show(r)"
          />
        </tv-row>
        <tv-row title="Новые серии">
          <tv-card v-for="(r, i) in fresh" :key="r.id" :release="r" :data-tv-autofocus="(!continueList.length && i === 0) || undefined" @focus="show(r)" />
        </tv-row>
        <tv-row v-if="today.length" title="Сегодня выходят">
          <tv-card
            v-for="entry in today"
            :key="entry.release.id"
            :release="entry.release"
            :note="todayNote(entry)"
            :note-warm="!entry.published_release_episode"
            @focus="show(entry.release)"
          />
        </tv-row>
        <tv-row v-if="favorites.length" title="Избранное">
          <tv-card v-for="r in favorites" :key="r.id" :release="r" @focus="show(r)" />
          <router-link class="ui-btn tv-btn all" :to="{ name: 'favorites' }">Всё избранное <v-icon icon="mdi-chevron-right" /></router-link>
        </tv-row>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onActivated, onDeactivated, onMounted, ref, watch } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import { getFavorites } from '@/api/account'
import { mediaUrl } from '@/api/http'
import { getLatest } from '@/api/releases'
import type { Release, ScheduleItem } from '@/api/types'
import { useAccountStore } from '@/stores/account'
import { useEpisodeIndexStore } from '@/stores/episodeIndex'
import { type HistoryEntry, useHistoryStore } from '@/stores/history'
import { useReleasesStore } from '@/stores/releases'
import { useScheduleStore, weekday } from '@/stores/schedule'
import TvCard from '../TvCard.vue'
import TvRow from '../TvRow.vue'

defineOptions({ name: 'TvHome' })

const STALE_MS = 10 * 60 * 1000
const RECENT = 12

const account = useAccountStore()
const index = useEpisodeIndexStore()
const schedule = useScheduleStore()
const history = useHistoryStore()
const releases = useReleasesStore()

const latest = ref<Release[]>([])
/** что смотрели на этом устройстве, свежее сверху: карточки релизов из истории */
const recent = ref<Release[]>([])
const favorites = ref<Release[]>([])
const loading = ref(false)
const error = ref('')
let loadedAt = 0

function inProgress (release: Release): boolean {
  const p = index.releaseProgress(release)
  return p.watched > 0 && (p.released == null || p.watched < p.released)
}

const entryOf = computed(() => new Map<number, HistoryEntry>(history.items.map(e => [e.release, e])))

// сначала история этого устройства, за ней начатые с других устройств (по синхронизированному прогрессу)
const continueList = computed(() => {
  const seen = new Set<number>()
  return [...recent.value, ...latest.value.filter(inProgress), ...favorites.value.filter(inProgress)].filter(r => {
    if (seen.has(r.id)) return false
    seen.add(r.id)
    return true
  })
})

// карточка из истории сразу включает серию с места, остальные ведут на страницу тайтла
function resumeTo (release: Release): RouteLocationRaw | undefined {
  const entry = entryOf.value.get(release.id)
  return entry ? { name: 'watch', params: { id: entry.release, ordinal: entry.ordinal } } : undefined
}

function resumeNote (release: Release): string | null {
  const entry = entryOf.value.get(release.id)
  return entry ? `Серия ${entry.ordinal}` : null
}

async function fetchRecent (): Promise<Release[]> {
  const ids = history.items.slice(0, RECENT).map(e => e.release)
  const list = await Promise.all(ids.map(id => releases.load(id).catch(() => null)))
  return list.filter((r): r is NonNullable<typeof r> => r != null)
}

async function loadRecent (): Promise<void> {
  recent.value = await fetchRecent()
}

const fresh = computed(() => {
  const started = new Set(continueList.value.map(r => r.id))
  return latest.value.filter(r => !started.has(r.id))
})

const today = computed(() => schedule.items.filter(entry => entry.release.publish_day?.value === weekday()))

function todayNote (entry: ScheduleItem): string {
  if (entry.published_release_episode) return `Вышла ${entry.published_release_episode.ordinal} серия`
  return entry.next_release_episode_number ? `${entry.next_release_episode_number} серия сегодня` : 'Сегодня'
}

// описание меняем с задержкой: пока листают ряд, не перерисовываем шапку на каждое нажатие
const focused = ref<Release | null>(null)
let showTimer: number | undefined
function show (release: Release): void {
  window.clearTimeout(showTimer)
  showTimer = window.setTimeout(() => { focused.value = release }, 120)
}

const shown = computed(() => focused.value ?? continueList.value[0] ?? latest.value[0] ?? null)
const art = computed(() => {
  const poster = shown.value?.poster
  return poster ? mediaUrl(poster.optimized?.src ?? poster.src ?? poster.preview) : ''
})
const shownMeta = computed(() => {
  const r = shown.value
  if (!r) return ''
  return [r.type?.description, r.year, r.season?.description, r.episodes_total ? `${r.episodes_total} сер.` : null]
    .filter(Boolean).join(' · ')
})
const shownStatus = computed(() => {
  const r = shown.value
  if (!r) return ''
  const p = index.releaseProgress(r)
  if (p.watched > 0) return p.released != null ? `Просмотрено ${p.watched} из ${p.released}` : `Просмотрено ${p.watched}`
  return r.latest_episode ? `Вышла ${r.latest_episode.ordinal} серия` : ''
})

async function load (): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    await account.whenReady()
    // история вместе с лентой: иначе автофокус успеет встать в «Новые серии», пока «Продолжить» ещё не появился
    const [page, favs, mine] = await Promise.all([
      getLatest(1, 30),
      account.isAuthorized ? getFavorites(1, 20).then(p => p.data).catch(() => [] as Release[]) : Promise.resolve([] as Release[]),
      fetchRecent(),
      schedule.load().catch(() => [] as ScheduleItem[])
    ])
    latest.value = page.data
    favorites.value = favs
    recent.value = mine
    loadedAt = Date.now()
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    loading.value = false
  }
}

// вошли или вышли — меняются «Продолжить» и «Избранное»
watch(() => account.isAuthorized, () => { void load() })

onMounted(load)
onActivated(() => {
  if (loadedAt && Date.now() - loadedAt > STALE_MS) void load()
  // вернулись из плеера: история поменялась
  else if (loadedAt) void loadRecent()
})
onDeactivated(() => window.clearTimeout(showTimer))
</script>

<style lang="scss" scoped>
@use '../u' as *;

.home {
  display: flex;
  flex-direction: column;
  height: 100vh;
}

.info {
  position: relative;
  flex: none;
  height: u(212);
  overflow: hidden;
}

.art {
  position: absolute;
  top: 0;
  right: 0;
  width: 58%;
  height: 100%;
  object-fit: cover;
  object-position: center 25%;
  opacity: 0.55;
  -webkit-mask-image: linear-gradient(90deg, transparent, #000 45%);
  mask-image: linear-gradient(90deg, transparent, #000 45%);
}

.info-text {
  position: relative;
  max-width: u(520);
  padding: u(32) 0 0 u(32);
}

.info-title {
  font-size: u(26);
  font-weight: 600;
  line-height: 1.15;
}

.info-meta {
  display: flex;
  gap: u(12);
  margin-top: u(10);
  color: var(--text-2);
  font-size: u(14);
}

.info-status {
  color: var(--accent);
  font-weight: 600;
}

.info-desc {
  margin-top: u(10);
  color: var(--text-2);
  font-size: u(13);
  line-height: 1.45;
}

.rows {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 0 u(40) u(24) u(32);
}

.rows::-webkit-scrollbar {
  display: none;
}

.all {
  flex: none;
  align-self: center;
  margin: 0 u(8);
}
</style>
