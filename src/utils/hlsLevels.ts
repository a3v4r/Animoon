import type { Quality } from '@/stores/player'

/**
 * AniLiberty отдаёт три отдельных плейлиста (480/720/1080) без мастер-плейлиста. Собираем мастер сами
 * (blob:), тогда hls.js знает все качества: «Авто» — его собственный ABR, а ручной выбор переключает уровень
 * на границе сегмента без перезагрузки потока (раньше смена качества стоила ~10 с чёрного экрана на ТВ).
 * Сегменты у качеств почти совпадают по границам (то же число, длительности различаются на доли секунды).
 */

export const LEVEL_ORDER: Quality[] = ['480', '720', '1080']

// битрейт сегментов на CDN (бит/с), замерено по размерам: 1,16 / 2,05 / 4,94 МБ на ~10,8 с
const BANDWIDTH: Record<Quality, number> = { 480: 900_000, 720: 1_550_000, 1080: 3_700_000 }
const RESOLUTION: Record<Quality, string> = { 480: '854x480', 720: '1280x720', 1080: '1920x1080' }
const BANDWIDTH_KEY = 'player.bandwidth'

export interface MasterPlaylist {
  url: string
  /** качества в порядке уровней hls.js */
  levels: Quality[]
}

export function masterPlaylist (sources: Partial<Record<Quality, string>>): MasterPlaylist {
  const levels = LEVEL_ORDER.filter(q => sources[q])
  const lines = ['#EXTM3U', '#EXT-X-VERSION:3']
  for (const q of levels) {
    lines.push(`#EXT-X-STREAM-INF:BANDWIDTH=${BANDWIDTH[q]},RESOLUTION=${RESOLUTION[q]}`, new URL(sources[q]!, window.location.href).href)
  }
  const blob = new Blob([lines.join('\n') + '\n'], { type: 'application/vnd.apple.mpegurl' })
  return { url: URL.createObjectURL(blob), levels }
}

/** Оценка скорости с прошлого просмотра (бит/с): с неё «Авто» начинает следующую серию */
export function readBandwidth (): number | null {
  try {
    const value = Number(localStorage.getItem(BANDWIDTH_KEY))
    return Number.isFinite(value) && value > 0 ? value : null
  } catch {
    return null
  }
}

export function saveBandwidth (bps: number): void {
  if (!Number.isFinite(bps) || bps <= 0) return
  try {
    localStorage.setItem(BANDWIDTH_KEY, String(Math.round(bps)))
  } catch {
  }
}
