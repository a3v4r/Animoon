<template>
  <div class="release">
    <div v-if="!release && !error" class="tv-state">
      <v-progress-circular indeterminate size="48" />
    </div>

    <div v-else-if="!release" class="tv-state">
      <div>Не удалось загрузить: {{ error }}</div>
      <button class="ui-btn tv-btn tv-btn--primary" type="button" data-tv-autofocus @click="load">Повторить</button>
    </div>

    <template v-else>
      <img v-if="art" class="art" :src="art" alt="">

      <section class="head">
        <h1 class="title font-display clamp-2">{{ release.name.main }}</h1>
        <div v-if="release.name.english" class="english ell">{{ release.name.english }}</div>
        <div class="meta">
          <span v-if="statusText" class="status">{{ statusText }}</span>
          <span>{{ meta }}</span>
          <span v-if="release.age_rating" class="age">{{ release.age_rating.label }}</span>
        </div>
        <div v-if="genres" class="genres ell">{{ genres }}</div>
        <p v-if="release.description" class="desc clamp-4">{{ release.description }}</p>

        <div v-if="blocked" class="blocked">{{ blocked }}</div>
        <div class="actions" data-nav="row">
          <router-link
            v-if="playEpisode && !blocked"
            class="ui-btn tv-btn tv-btn--primary"
            :to="{ name: 'watch', params: { id: release.id, ordinal: playEpisode.ordinal } }"
            data-tv-autofocus
          >
            <v-icon icon="mdi-play" /> {{ playLabel }}
          </router-link>
          <button
            v-if="account.isAuthorized"
            class="ui-btn tv-btn"
            type="button"
            :aria-pressed="isFavorite"
            :data-tv-autofocus="(!playEpisode || blocked) || undefined"
            @click="toggleFavorite"
          >
            <v-icon :icon="isFavorite ? 'mdi-heart' : 'mdi-heart-outline'" :color="isFavorite ? 'error' : undefined" />
            {{ isFavorite ? 'В избранном' : 'В избранное' }}
          </button>
        </div>
      </section>

      <section v-if="episodes.length && !blocked" class="episodes" data-nav-block>
        <h2 class="row-title">Серии <span class="row-sub">{{ episodesNote }}</span></h2>
        <div v-if="ranges.length > 1" class="tv-track ranges" data-nav="row">
          <button
            v-for="(range, i) in ranges"
            :key="range.label"
            class="ui-btn tv-chip"
            :class="{ 'tv-chip--on': i === rangeIndex }"
            type="button"
            @click="rangeIndex = i"
          >
            {{ range.label }}
          </button>
        </div>
        <div ref="trackEl" class="tv-track" data-nav="row">
          <router-link
            v-for="episode in visibleEpisodes"
            :key="episode.id"
            class="ep"
            :data-episode="episode.id"
            :to="{ name: 'watch', params: { id: release.id, ordinal: episode.ordinal } }"
          >
            <div class="ep-frame">
              <img v-if="frameOf(episode)" class="ep-img" :src="frameOf(episode)" alt="" loading="lazy" decoding="async">
              <span class="ep-num">{{ episode.ordinal }}</span>
              <v-icon v-if="progress.get(episode.id)?.watched" class="ep-done" icon="mdi-check-circle" />
              <div v-else-if="ratioOf(episode)" class="ep-bar thin-progress"><i :style="{ width: `${ratioOf(episode)! * 100}%` }" /></div>
            </div>
            <div class="ep-name ell">{{ episode.name || `${episode.ordinal} серия` }}</div>
          </router-link>
        </div>
      </section>

      <tv-row v-for="franchise in franchises" :key="franchise.id" class="chronology" title="Хронология" :subtitle="franchise.subtitle">
        <tv-card
          v-for="part in franchise.releases"
          :key="part.id"
          :release="part"
          :note="part.id === release.id ? 'Вы здесь' : null"
        />
      </tv-row>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { mediaUrl } from '@/api/http'
import type { Episode, ReleaseFull } from '@/api/types'
import { useFranchiseChronology } from '@/composables/useFranchiseChronology'
import { useAccountStore } from '@/stores/account'
import { useEpisodeIndexStore } from '@/stores/episodeIndex'
import { useProgressStore } from '@/stores/progress'
import { useReleasesStore } from '@/stores/releases'
import { hasMeaningfulProgress, nextEpisodeToWatch, sortEpisodes } from '@/utils/episodes'
import { pluralize } from '@/utils/plural'
import { setNavEntry } from '@/utils/tv'
import TvCard from '../TvCard.vue'
import TvRow from '../TvRow.vue'

const props = defineProps<{ id: string }>()

// длинные сериалы (сотни серий) делим на части: сотни карточек в одном ряду тяжелы для слабого ТВ
const RANGE = 50
const RANGE_FROM = 60

const account = useAccountStore()
const progress = useProgressStore()
const releases = useReleasesStore()
const index = useEpisodeIndexStore()

const release = ref<ReleaseFull | null>(releases.peek(props.id))
const error = ref('')
const trackEl = ref<HTMLElement | null>(null)
const franchises = useFranchiseChronology(() => release.value?.id)

const episodes = computed(() => sortEpisodes(release.value?.episodes ?? []))
const continueEpisode = computed(() => nextEpisodeToWatch(episodes.value, progress.get))
const allWatched = computed(() => episodes.value.length > 0 && !continueEpisode.value)
const playEpisode = computed<Episode | null>(() => (allWatched.value ? episodes.value[0] ?? null : continueEpisode.value))

const playLabel = computed(() => {
  const episode = playEpisode.value
  if (!episode) return 'Смотреть'
  if (allWatched.value) return 'Смотреть сначала'
  const started = episodes.value.some(e => hasMeaningfulProgress(progress.get(e.id)))
  if (!started) return 'Смотреть'
  return (progress.get(episode.id)?.time ?? 0) > 10 ? `Продолжить ${episode.ordinal} серию` : `Смотреть ${episode.ordinal} серию`
})

const art = computed(() => {
  const poster = release.value?.poster
  return poster ? mediaUrl(poster.optimized?.src ?? poster.src ?? poster.preview) : ''
})

const meta = computed(() => {
  const r = release.value
  if (!r) return ''
  return [r.type?.description, r.year, r.season?.description, r.is_ongoing ? 'онгоинг' : null].filter(Boolean).join(' · ')
})

const genres = computed(() => (release.value?.genres ?? []).map(g => g.name).join(', '))

const statusText = computed(() => {
  const r = release.value
  if (!r) return ''
  const p = index.releaseProgress(r)
  if (!p.watched) return ''
  return p.released != null ? `Просмотрено ${p.watched} из ${p.released}` : `Просмотрено ${p.watched}`
})

const episodesNote = computed(() => {
  const r = release.value
  const count = episodes.value.length
  const total = r?.episodes_total && r.episodes_total !== count ? r.episodes_total : null
  return total ? `вышло ${count} из ${total}` : `${count} ${pluralize(count, ['серия', 'серии', 'серий'])}`
})

const blocked = computed(() => {
  const r = release.value
  if (r?.is_blocked_by_copyrights) return 'Релиз недоступен по требованию правообладателя.'
  if (r?.is_blocked_by_geo) return 'Релиз недоступен в вашем регионе.'
  if (r && !episodes.value.length) return 'Серий пока нет.'
  return ''
})

const ranges = computed(() => {
  const list = episodes.value
  if (list.length < RANGE_FROM) return [{ label: '', from: 0, to: list.length }]
  const result: { label: string, from: number, to: number }[] = []
  for (let from = 0; from < list.length; from += RANGE) {
    const to = Math.min(list.length, from + RANGE)
    result.push({ label: `${list[from]!.ordinal}–${list[to - 1]!.ordinal}`, from, to })
  }
  return result
})
const rangeIndex = ref(0)
const visibleEpisodes = computed(() => {
  const range = ranges.value[rangeIndex.value] ?? ranges.value[0]!
  return episodes.value.slice(range.from, range.to)
})

function frameOf (episode: Episode): string {
  const preview = episode.preview
  return preview ? mediaUrl(preview.optimized?.preview ?? preview.preview) : ''
}

function ratioOf (episode: Episode): number | null {
  const entry = progress.get(episode.id)
  if (!entry || entry.time < 10 || !episode.duration) return null
  return Math.min(1, entry.time / episode.duration)
}

const isFavorite = computed(() => (release.value ? account.isFavorite(release.value.id) : false))
let favoriteBusy = false
async function toggleFavorite (): Promise<void> {
  if (!release.value || favoriteBusy) return
  favoriteBusy = true
  try {
    await account.toggleFavorite(release.value.id)
  } catch {
  } finally {
    favoriteBusy = false
  }
}

/** В ряд серий входим на ту, которую смотреть дальше */
async function markEntry (): Promise<void> {
  const episode = playEpisode.value
  if (!episode) return
  const at = episodes.value.indexOf(episode)
  const range = ranges.value.findIndex(r => at >= r.from && at < r.to)
  if (range !== -1) rangeIndex.value = range
  await nextTick()
  const el = trackEl.value?.querySelector<HTMLElement>(`[data-episode="${episode.id}"]`)
  if (el) setNavEntry(el)
}

async function load (): Promise<void> {
  error.value = ''
  try {
    release.value = await releases.load(props.id)
    void markEntry()
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
}

watch(rangeIndex, () => {
  if (trackEl.value) trackEl.value.scrollLeft = 0
})

onMounted(load)
</script>

<style lang="scss" scoped>
@use '../u' as *;

.release {
  position: relative;
  min-height: 100vh;
  padding: u(36) u(40) u(32) u(32);
  overflow: hidden;
}

.art {
  position: absolute;
  top: 0;
  right: 0;
  width: 55%;
  height: u(380);
  object-fit: cover;
  object-position: center 25%;
  opacity: 0.5;
  -webkit-mask-image: linear-gradient(90deg, transparent, #000 50%);
  mask-image: linear-gradient(90deg, transparent, #000 50%);
}

.head {
  position: relative;
  max-width: u(560);
}

.title {
  font-size: u(28);
  font-weight: 600;
  line-height: 1.15;
}

.english {
  margin-top: u(6);
  color: var(--text-3);
  font-size: u(14);
}

.meta {
  display: flex;
  flex-wrap: wrap;
  gap: u(12);
  margin-top: u(12);
  color: var(--text-2);
  font-size: u(14);
}

.status {
  color: var(--accent);
  font-weight: 600;
}

.age {
  padding: 0 u(6);
  border-radius: u(4);
  box-shadow: inset 0 0 0 1px var(--line-2);
}

.genres {
  margin-top: u(6);
  color: var(--text-3);
  font-size: u(13);
}

.desc {
  margin-top: u(12);
  color: var(--text-2);
  font-size: u(13);
  line-height: 1.5;
}

.clamp-4 {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 4;
  overflow: hidden;
}

.blocked {
  margin-top: u(16);
  color: var(--warm);
  font-size: u(14);
}

.actions {
  display: flex;
  gap: u(12);
  margin-top: u(20);
}

.episodes {
  position: relative;
  margin-top: u(28);
}

.chronology {
  margin-top: u(28);
}

.row-title {
  display: flex;
  align-items: baseline;
  gap: u(12);
  font-size: u(18);
  font-weight: 700;
}

.row-sub {
  color: var(--text-3);
  font-size: u(14);
  font-weight: 500;
}

.ranges {
  gap: u(8);
}

.ep {
  flex: none;
  width: u(176);
  color: inherit;
  text-decoration: none;
}

.ep-frame {
  position: relative;
  aspect-ratio: 16 / 9;
  overflow: hidden;
  border-radius: u(10);
  background: var(--surface-2);
  transition: transform 0.12s ease;
}

.ep-img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.ep-num {
  position: absolute;
  left: u(8);
  bottom: u(6);
  font-family: var(--font-display);
  font-size: u(22);
  font-weight: 600;
  text-shadow: 0 u(1) u(6) rgba(0, 0, 0, 0.8);
}

.ep-done {
  position: absolute;
  top: u(6);
  right: u(6);
  color: var(--accent);
  font-size: u(20);
}

.ep-bar {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: u(4);
  border-radius: 0;
}

.ep-name {
  margin-top: u(6);
  color: var(--text-2);
  font-size: u(13);
}

.ep:focus {
  outline: none !important;
}

.ep:focus .ep-frame {
  transform: scale(1.05);
  box-shadow: 0 0 0 u(3) var(--text);
}

.ep:focus .ep-name {
  color: var(--text);
}
</style>
