<template>
  <div class="tv-page">
    <h1 class="tv-title">Избранное <span v-if="items.length" class="count">{{ items.length }}</span></h1>

    <div v-if="!account.isAuthorized" class="tv-state">
      <div>Войдите в аккаунт AniLiberty — здесь появится ваше избранное и прогресс просмотра.</div>
      <router-link class="ui-btn tv-btn tv-btn--primary" :to="{ name: 'login' }" data-tv-autofocus>Войти по коду</router-link>
    </div>
    <div v-else-if="loading && !items.length" class="tv-state"><v-progress-circular indeterminate size="48" /></div>
    <div v-else-if="error && !items.length" class="tv-state">
      <div>Не удалось загрузить: {{ error }}</div>
      <button class="ui-btn tv-btn tv-btn--primary" type="button" data-tv-autofocus @click="load">Повторить</button>
    </div>
    <div v-else-if="!items.length" class="tv-state">
      <div>В избранном пусто. Добавить релиз можно на его странице.</div>
      <router-link class="ui-btn tv-btn tv-btn--primary" :to="{ name: 'catalog' }" data-tv-autofocus>Открыть каталог</router-link>
    </div>
    <div v-else class="tv-grid" data-nav="grid">
      <tv-card v-for="(r, i) in items" :key="r.id" :release="r" :data-tv-autofocus="i === 0 || undefined" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { onActivated, ref, watch } from 'vue'
import { getAllFavorites } from '@/api/account'
import type { ReleaseFull } from '@/api/types'
import { useAccountStore } from '@/stores/account'
import { useEpisodeIndexStore } from '@/stores/episodeIndex'
import TvCard from '../TvCard.vue'

defineOptions({ name: 'TvFavorites' })

const account = useAccountStore()
const index = useEpisodeIndexStore()

const items = ref<ReleaseFull[]>([])
const loading = ref(false)
const error = ref('')
let seq = 0

async function load (): Promise<void> {
  const mine = ++seq
  loading.value = true
  error.value = ''
  try {
    await account.whenReady()
    if (!account.isAuthorized) {
      items.value = []
      return
    }
    const list = await getAllFavorites(account.favoriteIds.size)
    if (mine !== seq) return
    items.value = list
    index.learnMany(list)
  } catch (e) {
    if (mine === seq) error.value = e instanceof Error ? e.message : String(e)
  } finally {
    if (mine === seq) loading.value = false
  }
}

/** Показан ровно этот набор: перезагружать незачем */
function showsIds (ids: Set<number>): boolean {
  return !loading.value && !error.value && items.value.length === ids.size && items.value.every(r => ids.has(r.id))
}

// добавили или убрали на странице релиза, вошли или вышли
watch(() => [account.favoriteIds, account.isAuthorized] as const, ([ids, authorized]) => {
  if (authorized && showsIds(ids)) return
  void load()
})

onActivated(() => {
  // пустой список тоже перепроверяем: при первом показе id избранного могли ещё не прийти
  if (!account.isAuthorized || !items.value.length || !showsIds(account.favoriteIds)) void load()
})
</script>

<style lang="scss" scoped>
@use '../u' as *;

.count {
  margin-left: u(8);
  color: var(--text-3);
  font-size: u(18);
}

.tv-grid {
  --card-w: 100%;
}
</style>
