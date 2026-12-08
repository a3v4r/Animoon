<template>
  <router-link class="tv-card" :to="to ?? { name: 'release', params: { id: release.id } }" :aria-label="release.name.main">
    <div class="poster">
      <img v-if="poster" class="img" :src="poster" alt="" loading="lazy" decoding="async">
      <span v-if="badge" class="badge badge--sm" :class="badgeWarm ? 'badge--warm' : 'badge--accent'">{{ badge }}</span>
      <div v-if="progress.watched > 0" class="progress">
        <span class="progress-text">{{ progressText }}</span>
        <div v-if="ratio != null && ratio < 1" class="thin-progress"><i :style="{ width: `${ratio * 100}%` }" /></div>
      </div>
    </div>
    <div class="name clamp-2">{{ release.name.main }}</div>
  </router-link>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import { mediaUrl } from '@/api/http'
import type { Release } from '@/api/types'
import { useEpisodeIndexStore } from '@/stores/episodeIndex'

const props = defineProps<{
  release: Release & { episodes?: unknown[] }
  /** Плашка поверх постера (из расписания: «Серия 5 сегодня») */
  note?: string | null
  noteWarm?: boolean
  /** куда ведёт карточка, по умолчанию — страница тайтла */
  to?: RouteLocationRaw
}>()

const index = useEpisodeIndexStore()

const poster = computed(() => mediaUrl(props.release.poster.optimized?.preview ?? props.release.poster.preview))
const progress = computed(() => index.releaseProgress(props.release))
const ratio = computed(() => (progress.value.released ? Math.min(1, progress.value.watched / progress.value.released) : null))
const isNew = computed(() => {
  const { watched, released } = progress.value
  return released != null && watched > 0 && released - watched === 1
})

const badge = computed(() => props.note ?? (isNew.value ? 'Новая серия' : null))
const badgeWarm = computed(() => props.note != null && props.noteWarm)

const progressText = computed(() => {
  const { watched, released, total } = progress.value
  if (released != null && watched >= released) return total && released === total ? 'Просмотрено' : 'Все вышедшие'
  return released != null ? `${watched} из ${released}` : `Просмотрено ${watched}`
})
</script>

<style lang="scss" scoped>
@use './u' as *;

.tv-card {
  display: block;
  flex: none;
  width: var(--card-w, #{u(132)});
  color: inherit;
  text-decoration: none;
}

.poster {
  position: relative;
  overflow: hidden;
  aspect-ratio: 2 / 3;
  border-radius: u(10);
  background: var(--surface-2);
  transition: transform 0.12s ease;
}

.img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.badge {
  position: absolute;
  top: u(6);
  right: u(6);
  height: u(20);
  padding: 0 u(6);
  font-size: u(11);
}

.progress {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  padding: u(16) u(8) u(8);
  background: linear-gradient(0deg, rgba(6, 7, 10, 0.92), rgba(6, 7, 10, 0));
}

/* поверх затемнённой обложки: светлый текст в любой теме */
.progress {
  color: #f5f6f8;
}

.progress .thin-progress {
  background: rgba(255, 255, 255, 0.2);
}

.progress-text {
  display: block;
  margin-bottom: u(4);
  font-size: u(11);
  font-weight: 600;
  white-space: nowrap;
}

.name {
  margin-top: u(8);
  min-height: u(36);
  color: var(--text-2);
  font-size: u(13);
  font-weight: 600;
  line-height: u(18);
}

.tv-card:focus {
  outline: none !important;
}

.tv-card:focus .poster {
  transform: scale(1.06);
  box-shadow: 0 0 0 u(3) var(--text), 0 u(10) u(24) rgba(0, 0, 0, 0.5);
}

.tv-card:focus .name {
  color: var(--text);
}
</style>
