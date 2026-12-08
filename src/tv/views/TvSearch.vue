<template>
  <div class="search">
    <!-- своя клавиатура: системная на ТВ закрывает пол-экрана и по-разному работает у разных производителей -->
    <section class="keyboard" aria-label="Клавиатура">
      <div class="query" :class="{ 'query--empty': !query }" aria-live="polite">
        <v-icon icon="mdi-magnify" class="query-icon" />
        <span class="query-text ell">{{ query || 'Название аниме' }}</span>
      </div>
      <div class="keys" data-nav="grid">
        <button
          v-for="(key, i) in layout"
          :key="`${mode}-${key}`"
          class="ui-btn key"
          type="button"
          :data-tv-autofocus="i === 0 || undefined"
          @click="type(key)"
        >
          {{ key }}
        </button>
        <button class="ui-btn key key--wide" type="button" @click="switchMode">{{ nextModeLabel }}</button>
        <button class="ui-btn key key--space" type="button" aria-label="Пробел" @click="type(' ')"><v-icon icon="mdi-keyboard-space" /></button>
        <button class="ui-btn key" type="button" aria-label="Стереть" @click="erase"><v-icon icon="mdi-backspace-outline" /></button>
        <button class="ui-btn key" type="button" aria-label="Очистить" @click="clear"><v-icon icon="mdi-close" /></button>
      </div>
    </section>

    <section class="results" aria-label="Результаты">
      <div v-if="loading && !results.length" class="tv-state"><v-progress-circular indeterminate size="40" /></div>
      <div v-else-if="error" class="tv-state">Не удалось найти: {{ error }}</div>
      <div v-else-if="query.trim().length < MIN_LENGTH" class="tv-state hint">Наберите хотя бы {{ MIN_LENGTH }} буквы названия</div>
      <div v-else-if="!results.length && !loading" class="tv-state">Ничего не нашлось</div>
      <div v-else class="tv-grid grid" data-nav="grid">
        <tv-card v-for="r in results" :key="r.id" :release="r" />
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onActivated, onDeactivated, ref, watch } from 'vue'
import { searchReleases } from '@/api/releases'
import type { Release } from '@/api/types'
import TvCard from '../TvCard.vue'

defineOptions({ name: 'TvSearch' })

const MIN_LENGTH = 2

type Mode = 'ru' | 'en' | 'num'
const LAYOUTS: Record<Mode, string[]> = {
  ru: [...'абвгдеёжзийклмнопрстуфхцчшщъыьэюя', '-', ':'],
  en: [...'abcdefghijklmnopqrstuvwxyz', '-', ':'],
  num: [...'1234567890', '.', ',', '!', '?', '-', ':', '\'', '&']
}
const NEXT: Record<Mode, Mode> = { ru: 'en', en: 'num', num: 'ru' }
const LABELS: Record<Mode, string> = { ru: 'АБВ', en: 'ABC', num: '123' }

const query = ref('')
const mode = ref<Mode>('ru')
const layout = computed(() => LAYOUTS[mode.value])
const nextModeLabel = computed(() => LABELS[NEXT[mode.value]])

function type (char: string): void {
  if (char === ' ' && (!query.value || query.value.endsWith(' '))) return
  query.value += char
}

function erase (): void {
  query.value = query.value.slice(0, -1)
}

function clear (): void {
  query.value = ''
}

function switchMode (): void {
  mode.value = NEXT[mode.value]
}

const results = ref<Release[]>([])
const loading = ref(false)
const error = ref('')
let timer: number | undefined
let seq = 0

watch(query, value => {
  window.clearTimeout(timer)
  const text = value.trim()
  if (text.length < MIN_LENGTH) {
    seq++
    results.value = []
    loading.value = false
    error.value = ''
    return
  }
  loading.value = true
  timer = window.setTimeout(() => { void run(text) }, 400)
})

async function run (text: string): Promise<void> {
  const mine = ++seq
  error.value = ''
  try {
    const list = await searchReleases(text)
    if (mine !== seq) return
    results.value = list
  } catch (e) {
    if (mine !== seq) return
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    if (mine === seq) loading.value = false
  }
}

// пульт с клавиатурой или аэромышь: буквы набираем сразу
function onKey (event: KeyboardEvent): void {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return
  if (event.key.length === 1 && /[\p{L}\p{N} \-:.,!?'&]/u.test(event.key)) {
    event.preventDefault()
    type(event.key.toLowerCase())
  }
}

onActivated(() => window.addEventListener('keydown', onKey))
onDeactivated(() => window.removeEventListener('keydown', onKey))
</script>

<style lang="scss" scoped>
@use '../u' as *;

.search {
  display: flex;
  gap: u(28);
  height: 100vh;
  padding: u(28) u(40) 0 u(32);
}

.keyboard {
  flex: none;
  width: u(330);
}

.query {
  display: flex;
  align-items: center;
  gap: u(10);
  height: u(48);
  padding: 0 u(14);
  margin-bottom: u(16);
  border-radius: u(12);
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--line-2);
  font-size: u(18);
  font-weight: 600;
}

.query--empty {
  color: var(--text-3);
  font-weight: 500;
}

.query-icon {
  font-size: u(22);
}

.query-text {
  min-width: 0;
}

.keys {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: u(6);
}

.key {
  height: u(40);
  border-radius: u(8);
  background: var(--surface-2);
  color: var(--text);
  font-size: u(17);
  font-weight: 600;

  .v-icon {
    font-size: u(20);
  }
}

.key--wide {
  grid-column: span 2;
  font-size: u(14);
}

.key--space {
  grid-column: span 3;
}

.key:focus {
  outline: none !important;
  background: var(--text);
  color: var(--bg);
}

.results {
  flex: 1;
  min-width: 0;
  overflow-y: auto;
  padding-bottom: u(24);
}

.results::-webkit-scrollbar {
  display: none;
}

.grid {
  --cols: 4;
  --card-w: 100%;
}

.hint {
  color: var(--text-3);
}
</style>
