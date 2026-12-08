<template>
  <div class="tv-page">
    <h1 class="tv-title">Каталог</h1>

    <div v-if="refs" class="filters">
      <div class="tv-track chips" data-nav="row" aria-label="Сортировка">
        <button
          v-for="s in refs.sorting"
          :key="s.value"
          class="ui-btn tv-chip"
          :class="{ 'tv-chip--on': sorting === s.value }"
          type="button"
          :aria-pressed="sorting === s.value"
          @click="sorting = s.value"
        >
          {{ s.label }}
        </button>
      </div>
      <div class="tv-track chips" data-nav="row" aria-label="Жанр">
        <button class="ui-btn tv-chip" :class="{ 'tv-chip--on': genre == null }" type="button" :aria-pressed="genre == null" @click="genre = null">
          Все жанры
        </button>
        <button
          v-for="g in refs.genres"
          :key="g.id"
          class="ui-btn tv-chip"
          :class="{ 'tv-chip--on': genre === g.id }"
          type="button"
          :aria-pressed="genre === g.id"
          @click="genre = g.id"
        >
          {{ g.name }}
        </button>
      </div>
    </div>

    <div v-if="loading && !items.length" class="tv-state"><v-progress-circular indeterminate size="48" /></div>
    <div v-else-if="error && !items.length" class="tv-state">
      <div>Не удалось загрузить: {{ error }}</div>
      <button class="ui-btn tv-btn tv-btn--primary" type="button" @click="reload">Повторить</button>
    </div>
    <div v-else-if="!items.length" class="tv-state">Ничего не нашлось</div>
    <div v-else class="tv-grid" data-nav="grid" @focusin="onFocusIn">
      <tv-card v-for="(r, i) in items" :key="r.id" :release="r" :data-i="i" :data-tv-autofocus="i === 0 || undefined" />
    </div>
    <div v-if="loading && items.length" class="more"><v-progress-circular indeterminate size="28" /></div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { type CatalogReferences, getCatalog, getCatalogReferences } from '@/api/catalog'
import type { Release } from '@/api/types'
import TvCard from '../TvCard.vue'

defineOptions({ name: 'TvCatalog' })

const PAGE = 36
const COLUMNS = 6

const refs = ref<CatalogReferences | null>(null)
const sorting = ref('FRESH_AT_DESC')
const genre = ref<number | null>(null)

const items = ref<Release[]>([])
const loading = ref(false)
const error = ref('')
let page = 0
let totalPages = 1
let seq = 0

async function loadPage (): Promise<void> {
  if (loading.value || page >= totalPages) return
  const mine = seq
  loading.value = true
  error.value = ''
  try {
    const result = await getCatalog(page + 1, { sorting: sorting.value, genres: genre.value != null ? [genre.value] : undefined }, PAGE)
    if (mine !== seq) return
    page = result.meta.pagination.current_page
    totalPages = result.meta.pagination.total_pages
    items.value = [...items.value, ...result.data]
  } catch (e) {
    if (mine === seq) error.value = e instanceof Error ? e.message : String(e)
  } finally {
    if (mine === seq) loading.value = false
  }
}

function reload (): void {
  seq++
  loading.value = false
  page = 0
  totalPages = 1
  items.value = []
  void loadPage()
}

// дошли до двух последних строк — догружаем
function onFocusIn (event: FocusEvent): void {
  const i = Number((event.target as HTMLElement).dataset.i)
  if (Number.isFinite(i) && i >= items.value.length - COLUMNS * 2) void loadPage()
}

watch([sorting, genre], reload)

onMounted(async () => {
  void loadPage()
  try {
    refs.value = await getCatalogReferences()
  } catch {
    // без справочников — просто без фильтров
  }
})
</script>

<style lang="scss" scoped>
@use '../u' as *;

.filters {
  margin-bottom: u(12);
}

.chips {
  gap: u(8);
}

.more {
  display: flex;
  justify-content: center;
  padding: u(16);
}

.tv-grid {
  --card-w: 100%;
}
</style>
