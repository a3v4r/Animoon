import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type { Episode, Release } from '@/api/types'
import { readJson, writeJson } from '@/utils/storage'

const KEY = 'history.recent'
const LIMIT = 30

/** Где остановились в тайтле: серия и время. Хранится на устройстве, по одной записи на релиз */
export interface HistoryEntry {
  release: number
  title: string
  /** путь к постеру и кадру серии, как в API (через mediaUrl) */
  poster: string
  frame: string
  /** номер серии для адреса плеера */
  ordinal: string
  /** id серии: по нему свежее время из синхронизированного прогресса */
  episode: string
  time: number
  duration: number
  /** досмотрели последнюю вышедшую серию: продолжать нечего, пока не выйдет новая */
  done: boolean
  at: number
}

export const useHistoryStore = defineStore('history', () => {
  const entries = ref<HistoryEntry[]>(readJson(KEY, []))

  /** Что продолжить: свежие сверху, досмотренные до конца не показываем */
  const items = computed(() => entries.value.filter(e => !e.done))

  function persist (): void {
    writeJson(KEY, entries.value)
  }

  /**
   * Плеер сохранил позицию. Досмотренная серия превращается в следующую с нуля, как «Продолжить» в онлайн-кинотеатрах;
   * следующей нет — запись остаётся, но скрыта
   */
  function record (release: Release, episode: Episode, time: number, duration: number, watched: boolean, next?: Episode): void {
    const target = watched && next ? next : episode
    const frame = target.preview ?? episode.preview
    const entry: HistoryEntry = {
      release: release.id,
      title: release.name.main,
      poster: release.poster.optimized?.preview ?? release.poster.preview,
      frame: frame?.optimized?.preview ?? frame?.preview ?? '',
      ordinal: String(target.ordinal),
      episode: target.id,
      time: target === episode ? Math.floor(time) : 0,
      duration: Math.floor((target === episode ? duration : target.duration) || 0),
      done: watched && !next,
      at: Date.now()
    }
    const rest = entries.value.filter(e => e.release !== release.id)
    entries.value = [entry, ...rest].slice(0, LIMIT)
    persist()
  }

  function remove (release: number): void {
    entries.value = entries.value.filter(e => e.release !== release)
    persist()
  }

  return { entries, items, record, remove }
})
