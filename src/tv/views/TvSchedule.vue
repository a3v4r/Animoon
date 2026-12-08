<template>
  <div class="tv-page">
    <h1 class="tv-title">Расписание</h1>
    <div v-if="loading && !schedule.items.length" class="tv-state"><v-progress-circular indeterminate size="48" /></div>
    <div v-else-if="error && !schedule.items.length" class="tv-state">
      <div>Не удалось загрузить: {{ error }}</div>
      <button class="ui-btn tv-btn tv-btn--primary" type="button" data-tv-autofocus @click="load(true)">Повторить</button>
    </div>
    <template v-else>
      <tv-row v-for="day in days" :key="day.value" :title="day.title" :subtitle="day.subtitle">
        <tv-card
          v-for="entry in day.items"
          :key="entry.release.id"
          :release="entry.release"
          :note="noteOf(entry)"
          :note-warm="!entry.published_release_episode"
        />
      </tv-row>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onActivated, ref } from 'vue'
import type { ScheduleItem } from '@/api/types'
import { useAccountStore } from '@/stores/account'
import { useScheduleStore } from '@/stores/schedule'
import TvCard from '../TvCard.vue'
import TvRow from '../TvRow.vue'

defineOptions({ name: 'TvSchedule' })

const DAY_NAMES = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье']

const schedule = useScheduleStore()
const account = useAccountStore()
const loading = ref(false)
const error = ref('')

// с сегодняшнего дня, своё (избранное) в каждом дне первым
const days = computed(() => {
  const today = schedule.today
  return Array.from({ length: 7 }, (_, i) => {
    const value = ((today - 1 + i) % 7) + 1
    const list = schedule.items.filter(entry => entry.release.publish_day?.value === value)
    const items = [...list.filter(e => account.isFavorite(e.release.id)), ...list.filter(e => !account.isFavorite(e.release.id))]
    const name = DAY_NAMES[value - 1]!
    return {
      value,
      title: i === 0 ? 'Сегодня' : i === 1 ? 'Завтра' : name,
      subtitle: i < 2 ? name.toLowerCase() : undefined,
      items
    }
  }).filter(day => day.items.length)
})

function noteOf (entry: ScheduleItem): string | null {
  if (entry.published_release_episode) return `Вышла ${entry.published_release_episode.ordinal} серия`
  return entry.next_release_episode_number ? `${entry.next_release_episode_number} серия` : null
}

async function load (force = false): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    await schedule.load(force)
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    loading.value = false
  }
}

// onActivated срабатывает и при первом показе; свежий список store не перезапрашивает
onActivated(() => { void load() })
</script>
