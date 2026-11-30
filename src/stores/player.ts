import { defineStore } from 'pinia'
import { ref, watch } from 'vue'

export type Quality = '480' | '720' | '1080'
/** 'auto' — плеер сам выбирает качество по скорости сети */
export type QualityMode = Quality | 'auto'

const QUALITY_KEY = 'player.quality'
const VOLUME_KEY = 'player.volume'
const MUTED_KEY = 'player.muted'

function readQuality (): QualityMode {
  const saved = localStorage.getItem(QUALITY_KEY)
  return saved === '480' || saved === '720' || saved === '1080' || saved === 'auto' ? saved : 'auto'
}

function readVolume (): number {
  const saved = Number(localStorage.getItem(VOLUME_KEY))
  return Number.isFinite(saved) && saved > 0 && saved <= 1 ? saved : 1
}

// volume - последняя ненулевая громкость, к ней возвращает «Включить звук»
export const usePlayerStore = defineStore('player', () => {
  const quality = ref<QualityMode>(readQuality())
  const volume = ref(readVolume())
  const muted = ref(localStorage.getItem(MUTED_KEY) === '1')
  const fullscreen = ref(false)

  watch(quality, value => localStorage.setItem(QUALITY_KEY, value))
  watch(volume, value => localStorage.setItem(VOLUME_KEY, String(value)))
  watch(muted, value => localStorage.setItem(MUTED_KEY, value ? '1' : '0'))

  return { quality, volume, muted, fullscreen }
})
