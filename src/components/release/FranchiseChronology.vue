<template>
  <div v-if="franchises.length" ref="root" class="chronology">
    <release-shelf
      v-for="franchise in franchises"
      :key="franchise.id"
      title="Хронология"
      :subtitle="franchise.subtitle"
      :releases="franchise.releases"
    >
      <template #item="{ release, index }">
        <div class="part" :class="{ 'part--current': release.id === releaseId }">
          <span class="order">{{ index + 1 }}</span>
          <release-card :release="release" no-today />
          <span v-if="release.id === releaseId" class="here">Вы здесь</span>
        </div>
      </template>
    </release-shelf>
  </div>
</template>

<script setup lang="ts">
import { nextTick, ref } from 'vue'
import ReleaseShelf from '@/components/home/ReleaseShelf.vue'
import ReleaseCard from '@/components/ReleaseCard.vue'
import { useFranchiseChronology } from '@/composables/useFranchiseChronology'

const props = defineProps<{ releaseId: number }>()

const root = ref<HTMLElement | null>(null)
const franchises = useFranchiseChronology(() => props.releaseId, () => void nextTick(centerCurrent))

// текущая часть — в середину ленты, иначе в длинной франшизе её не видно
function centerCurrent (): void {
  for (const el of root.value?.querySelectorAll<HTMLElement>('.part--current') ?? []) {
    const item = el.parentElement
    const strip = item?.parentElement
    if (!item || !strip) continue
    strip.scrollLeft = item.offsetLeft - (strip.clientWidth - item.offsetWidth) / 2
  }
}
</script>

<style scoped>
.chronology {
  display: flex;
  flex-direction: column;
  gap: 24px;
  padding: 8px var(--page-x) 24px;
}

.chronology :deep(.shelf) {
  --card-w: 140px;
}

/* длинное название франшизы на телефоне не вылезает за экран */
.chronology :deep(.head .sub) {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.part {
  position: relative;
}

/* снизу постера прогресс просмотра, справа сверху плашки серий */
.order {
  position: absolute;
  left: 6px;
  top: 6px;
  z-index: 1;
  min-width: 24px;
  height: 24px;
  padding: 0 6px;
  border-radius: 6px;
  display: grid;
  place-items: center;
  background: rgba(8, 9, 12, 0.72);
  color: #f5f6f8;
  font-size: 12px;
  font-weight: 700;
  pointer-events: none;
}

.part--current .order {
  background: var(--accent);
  color: var(--accent-ink);
}

.part--current :deep(.poster) {
  box-shadow: 0 0 0 2px var(--accent);
}

.here {
  display: block;
  margin-top: 2px;
  color: var(--accent);
  font-size: 12px;
  font-weight: 600;
}
</style>
