<template>
  <section v-if="items.length" class="shelf" aria-label="Продолжить просмотр">
    <header class="head">
      <h2 class="font-display">Продолжить просмотр</h2>
    </header>

    <div class="strip">
      <div v-for="item in items" :key="item.release" class="item">
        <router-link class="card" :to="{ name: 'watch', params: { id: item.release, ordinal: item.ordinal } }">
          <div class="frame">
            <v-img :src="item.image" alt="" aspect-ratio="1.7778" cover>
              <template #placeholder><div class="placeholder" /></template>
            </v-img>
            <div class="shade" />
            <v-icon class="play" icon="mdi-play" size="28" />
            <div v-if="item.ratio != null" class="thin-progress bar"><i :style="{ width: `${item.ratio * 100}%` }" /></div>
          </div>
          <div class="name ell" :title="item.title">{{ item.title }}</div>
          <div class="meta ell">{{ item.meta }}</div>
        </router-link>
        <button class="ui-btn remove" type="button" :aria-label="`Убрать из продолжения: ${item.title}`" title="Убрать" @click="history.remove(item.release)">
          <v-icon icon="mdi-close" size="16" />
        </button>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { mediaUrl } from '@/api/http'
import { useHistoryStore } from '@/stores/history'
import { useProgressStore } from '@/stores/progress'

const history = useHistoryStore()
const progress = useProgressStore()

const items = computed(() => history.items.map(entry => {
  // время с другого устройства приходит синхронизацией прогресса, оно свежее записанного здесь
  const synced = progress.get(entry.episode)
  const time = synced && synced.updatedAt > entry.at ? synced.time : entry.time
  const left = entry.duration > 0 ? Math.max(0, Math.round((entry.duration - time) / 60)) : null
  const where = `Серия ${entry.ordinal}`
  return {
    release: entry.release,
    ordinal: entry.ordinal,
    title: entry.title,
    image: mediaUrl(entry.frame || entry.poster),
    ratio: entry.duration > 0 && time > 0 ? Math.min(1, time / entry.duration) : null,
    meta: time < 5 ? `${where} · с начала` : left != null ? `${where} · осталось ${Math.max(1, left)} мин` : where
  }
}))
</script>

<style scoped>
.shelf {
  --card-w: 240px;
}

.head {
  display: flex;
  align-items: baseline;
  gap: 12px;
  margin-bottom: 12px;
}

.head h2 {
  font-size: 16px;
  font-weight: 600;
  white-space: nowrap;
}

.strip {
  display: flex;
  gap: 16px;
  overflow-x: auto;
  scrollbar-width: none;
  padding: 4px 2px 8px;
  margin: -4px -2px -8px;
}

.strip::-webkit-scrollbar {
  display: none;
}

.item {
  position: relative;
  flex: none;
  width: var(--card-w);
}

.card {
  display: block;
  color: inherit;
  text-decoration: none;
}

.frame {
  position: relative;
  overflow: hidden;
  border-radius: 10px;
  background: var(--surface);
}

.placeholder {
  width: 100%;
  height: 100%;
  background: var(--surface-2);
}

.shade {
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, transparent 50%, rgba(0, 0, 0, 0.55));
}

.play {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 48px;
  height: 48px;
  margin: -24px 0 0 -24px;
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.45);
  color: #fff;
  opacity: 0;
  transition: opacity 0.15s;
}

.card:hover .play,
.card:focus-visible .play {
  opacity: 1;
}

.bar {
  position: absolute;
  right: 8px;
  bottom: 8px;
  left: 8px;
}

.name {
  margin-top: 8px;
  font-size: 14px;
  font-weight: 600;
}

.meta {
  margin-top: 2px;
  font-size: 12px;
  color: var(--text-3);
}

.remove {
  position: absolute;
  top: 6px;
  right: 6px;
  width: 26px;
  height: 26px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.55);
  color: #fff;
  opacity: 0;
  transition: opacity 0.15s;
}

.item:hover .remove,
.remove:focus-visible {
  opacity: 1;
}

/* на телефоне наведения нет: крестик виден всегда, карточки уже */
@media (hover: none) {
  .shelf {
    --card-w: 200px;
  }

  .remove {
    opacity: 1;
  }
}
</style>
