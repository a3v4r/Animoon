<template>
  <div class="together-page">
    <page-header title="Вместе" :subtitle="subtitle" />

    <div class="body">
      <section class="panel" :class="{ 'panel--room': together.active }">
        <together-room />
      </section>

      <div class="side">
      <aside v-if="together.active" class="now">
        <h2 class="now-title">Сейчас смотрят</h2>
        <template v-if="watching">
          <router-link class="now-card" :to="watchRoute!">
            <img v-if="poster" :src="poster" alt="" class="now-poster">
            <span class="now-text">
              <b class="clamp-2">{{ watching.name }}</b>
              <span>Серия {{ together.roomState?.ordinal }} · {{ formatDuration(together.roomState?.time ?? 0) }}</span>
              <span class="now-state">{{ together.roomState?.paused ? 'На паузе' : 'Идёт просмотр' }}</span>
            </span>
          </router-link>
          <v-btn block class="mt-3" color="secondary" prepend-icon="mdi-play" :to="watchRoute!">Открыть плеер</v-btn>
        </template>
        <p v-else class="now-empty">
          {{ together.isLeader ? 'Откройте серию, и комната перейдёт на неё вместе с вами.' : `Ждём, пока ${together.leaderName} включит серию.` }}
        </p>
      </aside>

      <section class="panel friends-panel" aria-labelledby="friends-title">
        <h2 id="friends-title" class="now-title">Друзья<span v-if="together.requests.length" class="badge-count">{{ together.requests.length }}</span></h2>
        <friends-list />
      </section>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { mediaUrl } from '@/api/http'
import type { ReleaseFull } from '@/api/types'
import FriendsList from '@/components/together/FriendsList.vue'
import TogetherRoom from '@/components/together/TogetherRoom.vue'
import PageHeader from '@/components/ui/PageHeader.vue'
import { useReleasesStore } from '@/stores/releases'
import { useWatchTogetherStore } from '@/stores/watchTogether'
import { formatDuration } from '@/utils/time'

const together = useWatchTogetherStore()
const releases = useReleasesStore()
const release = ref<ReleaseFull | null>(null)

const subtitle = computed(() => (together.active ? `Комната ${together.room}` : 'Совместный просмотр по коду'))

watch(() => together.roomState?.release, async id => {
  release.value = null
  if (id != null) release.value = await releases.load(String(id)).catch(() => null)
}, { immediate: true })

const watching = computed(() => (release.value ? { name: release.value.name.main } : null))
const poster = computed(() => mediaUrl(release.value?.poster.optimized?.thumbnail ?? release.value?.poster.thumbnail))
const watchRoute = computed(() => {
  const state = together.roomState
  return state ? { name: 'watch', params: { id: String(state.release), ordinal: state.ordinal } } : null
})
</script>

<style scoped>
.together-page {
  padding-bottom: 32px;
}

.body {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 24px;
  padding: 24px var(--page-x) 0;
}

.panel {
  flex: 1 1 420px;
  max-width: 560px;
  padding: 20px;
  border-radius: 16px;
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--line);
}

/* в комнате панель фиксированной высоты, чтобы чат прокручивался внутри */
.panel--room {
  height: min(640px, calc(100vh - var(--bar-height) - var(--nav-height) - 140px));
  min-height: 420px;
}

.side {
  flex: 1 1 300px;
  max-width: 420px;
  display: flex;
  flex-direction: column;
  gap: 24px;
}

.friends-panel {
  flex: none;
  max-width: none;
}

.badge-count {
  display: inline-block;
  min-width: 18px;
  height: 18px;
  margin-left: 8px;
  padding: 0 5px;
  border-radius: 9px;
  background: var(--warm);
  color: var(--warm-ink);
  font-size: 11px;
  line-height: 18px;
  text-align: center;
  vertical-align: middle;
}

.now-title {
  margin: 0 0 10px;
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--text-3);
}

.now-card {
  display: flex;
  gap: 12px;
  padding: 10px;
  border-radius: 12px;
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--line);
  color: inherit;
  text-decoration: none;
}

.now-poster {
  width: 64px;
  height: 92px;
  flex: none;
  border-radius: 8px;
  object-fit: cover;
}

.now-text {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  font-size: 13px;
  color: var(--text-2);
}

.now-text b {
  font-size: 14px;
  color: var(--text);
}

.now-state {
  color: var(--accent);
}

.now-empty {
  margin: 0;
  font-size: 13px;
  line-height: 18px;
  color: var(--text-3);
}

@media (max-width: 760px) {
  .body {
    padding-top: 16px;
  }

  .panel {
    flex-basis: 100%;
    padding: 16px;
  }

  .side {
    flex-basis: 100%;
    max-width: none;
  }
}
</style>
