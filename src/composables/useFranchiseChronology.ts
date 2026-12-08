import { ref, watch, type Ref } from 'vue'
import { getFranchises } from '@/api/releases'
import type { Franchise, Release } from '@/api/types'
import { pluralize } from '@/utils/plural'

export interface Chronology {
  id: string
  /** «Истории монстров · 14 частей · 2009–2024» */
  subtitle: string
  /** части в порядке просмотра */
  releases: Release[]
}

function toChronology (f: Franchise): Chronology {
  const releases = [...f.franchise_releases]
    .sort((a, b) => a.sort_order - b.sort_order)
    .map(item => item.release)
  const years = f.first_year && f.last_year && f.first_year !== f.last_year
    ? `${f.first_year}–${f.last_year}`
    : String(f.first_year ?? f.last_year ?? '')
  const parts = `${releases.length} ${pluralize(releases.length, ['часть', 'части', 'частей'])}`
  return { id: f.id, subtitle: [f.name, parts, years].filter(Boolean).join(' · '), releases }
}

/** Франшизы тайтла; франшиза из одного тайтла переходов не даёт и не попадает в список */
export function useFranchiseChronology (releaseId: () => number | null | undefined, onLoaded?: () => void): Ref<Chronology[]> {
  const list = ref<Chronology[]>([])
  watch(releaseId, async id => {
    list.value = []
    if (id == null) return
    try {
      const franchises = await getFranchises(id)
      if (id !== releaseId()) return
      list.value = franchises.filter(f => f.franchise_releases.length > 1).map(toChronology)
      onLoaded?.()
    } catch {
      // без хронологии страница тайтла остаётся полной
    }
  }, { immediate: true })
  return list
}
