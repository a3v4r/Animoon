import { ref } from 'vue'
import type { Quality } from '@/stores/player'

/**
 * «Авто» качество. AniLiberty отдаёт три отдельных плейлиста (480/720/1080) без общего мастер-плейлиста,
 * поэтому встроенный ABR hls.js между ними не переключается: выбираем сами и перезагружаем поток с того же места.
 * Старт — по прошлой оценке скорости; вниз — при подтормаживаниях; вверх — когда скорость позволяет, не чаще раза в минуту.
 */

const ORDER: Quality[] = ['480', '720', '1080']
// битрейт сегментов на CDN (бит/с), замерено по размерам: 1,16 / 2,05 / 4,94 МБ на ~10,8 с
const NOMINAL: Record<Quality, number> = { 480: 900_000, 720: 1_550_000, 1080: 3_700_000 }
const BANDWIDTH_KEY = 'player.bandwidth'
const START_HEADROOM = 1.4
const UP_HEADROOM = 1.6
const DOWN_HEADROOM = 1.05
const STALL_DOWN_MS = 2500
const STALL_WINDOW_MS = 60_000
const UP_COOLDOWN_MS = 60_000
const SWITCH_GRACE_MS = 6000

function readBandwidth (): number | null {
  const value = Number(localStorage.getItem(BANDWIDTH_KEY))
  return Number.isFinite(value) && value > 0 ? value : null
}

export function useAutoQuality () {
  const level = ref<Quality | null>(null)
  let available: Quality[] = []
  /** во сколько раз реальный битрейт этой серии выше табличного */
  let scale = 1
  let bandwidth = readBandwidth()
  let stalls: number[] = []
  let stallStart = 0
  let stallTimer: number | undefined
  let lastSwitch = 0
  let lastSeek = 0
  let savedAt = 0

  const need = (quality: Quality): number => NOMINAL[quality] * scale

  function sorted (qualities: Quality[]): Quality[] {
    return ORDER.filter(q => qualities.includes(q))
  }

  /** Качество для старта серии */
  function start (qualities: Quality[]): Quality {
    available = sorted(qualities)
    stalls = []
    lastSwitch = Date.now()
    let pick: Quality | undefined = available.includes('720') ? '720' : available[available.length - 1]
    if (bandwidth != null) pick = [...available].reverse().find(q => need(q) * START_HEADROOM < bandwidth!) ?? available[0]
    level.value = pick ?? null
    return pick ?? '1080'
  }

  function switchTo (quality: Quality): void {
    if (quality === level.value) return
    level.value = quality
    lastSwitch = Date.now()
    stalls = []
  }

  function step (direction: 1 | -1): void {
    const index = level.value ? available.indexOf(level.value) : -1
    const next = available[index + direction]
    if (next) switchTo(next)
  }

  /** Загружен сегмент: уточняем реальный битрейт серии и скорость сети (бит/с) */
  function fragmentLoaded (bytes: number, duration: number, loadMs: number): void {
    if (!level.value || bytes <= 0) return
    if (duration > 0) scale = scale * 0.7 + ((bytes * 8) / duration / NOMINAL[level.value]) * 0.3
    if (loadMs <= 0) return
    const sample = (bytes * 8) / (loadMs / 1000)
    // вниз оценка идёт быстрее, чем вверх: лучше лишний раз понизить, чем тормозить
    bandwidth = bandwidth == null ? sample : bandwidth * (sample < bandwidth ? 0.4 : 0.75) + sample * (sample < bandwidth ? 0.6 : 0.25)
    if (Date.now() - savedAt > 10_000) {
      savedAt = Date.now()
      localStorage.setItem(BANDWIDTH_KEY, String(Math.round(bandwidth)))
    }
  }

  function seeked (): void {
    lastSeek = Date.now()
  }

  /** Подгрузка во время воспроизведения (не после перемотки и не сразу после переключения) */
  function stallStarted (): void {
    const now = Date.now()
    if (now - lastSeek < SWITCH_GRACE_MS || now - lastSwitch < SWITCH_GRACE_MS) return
    stallStart = now
    window.clearTimeout(stallTimer)
    // долгая подгрузка — сразу ступень вниз
    stallTimer = window.setTimeout(() => step(-1), STALL_DOWN_MS)
  }

  function stallEnded (): void {
    window.clearTimeout(stallTimer)
    if (!stallStart) return
    stallStart = 0
    const now = Date.now()
    stalls = [...stalls.filter(at => now - at < STALL_WINDOW_MS), now]
    // короткие, но частые подтормаживания — тоже вниз
    if (stalls.length >= 2) step(-1)
  }

  /** Раз в несколько секунд: заранее вниз, если скорость упала, или вверх, если позволяет */
  function check (bufferAhead: number, playing: boolean): void {
    if (!playing || !level.value || bandwidth == null) return
    const now = Date.now()
    if (now - lastSwitch < SWITCH_GRACE_MS) return
    if (bufferAhead < 8 && bandwidth < need(level.value) * DOWN_HEADROOM) {
      step(-1)
      return
    }
    const index = available.indexOf(level.value)
    const up = available[index + 1]
    const calm = !stalls.some(at => now - at < STALL_WINDOW_MS)
    if (up && calm && bufferAhead > 20 && now - lastSwitch > UP_COOLDOWN_MS && bandwidth > need(up) * UP_HEADROOM) step(1)
  }

  function dispose (): void {
    window.clearTimeout(stallTimer)
  }

  return { level, start, fragmentLoaded, seeked, stallStarted, stallEnded, check, dispose }
}
