<template>
  <!-- фон приглушён прозрачностью целиком: он не должен спорить с обложками и текстом -->
  <canvas
    v-show="effect"
    ref="canvasEl"
    class="backdrop"
    :class="{ 'backdrop--preview': preview }"
    :style="{ opacity: dim }"
    aria-hidden="true"
  />
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useSettingsStore } from '@/stores/settings'
import { palette, type ThemeEffect, type ThemeId } from '@/utils/themes'
import { isTv } from '@/utils/tv'

/**
 * Живой фон темы под содержимым: звёзды, закат, лепестки, светлячки, море, облака, солнечные лучи.
 * Отклик в духе rymd (Hakim El Hattab): движение мыши толкает «небо» в обратную сторону (палец на телефоне —
 * тянет за собой), прокрутка уносит его вместе со страницей; толчок плавно затухает. Дальние частицы
 * сдвигаются меньше ближних.
 * Не рисуем в плеере, в скрытом окне и при «уменьшить движение» (там — один неподвижный кадр).
 * preview — миниатюра темы theme в своём блоке (плитки в настройках): та же сцена, только уменьшенная.
 */
const props = defineProps<{ theme?: ThemeId, preview?: boolean }>()
const { settings } = useSettingsStore()
const themeId = computed(() => props.theme ?? settings.theme)
/** превью рисует сцену больше блока и уменьшает её — как экран в миниатюре */
const zoom = props.preview ? 1.5 : 1
const route = useRoute()
const canvasEl = ref<HTMLCanvasElement | null>(null)

// 30 кадров/с на быстром мониторе выглядят рывками: на ПК рисуем с частотой экрана (кадр ≈ 0,3 мс),
// на телефоне не чаще 60 ради батареи, на слабых приставках ТВ — 30
const FRAME_MS = isTv ? 1000 / 30 : props.preview || window.matchMedia('(pointer: coarse)').matches ? 1000 / 61 : 0
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')

const effect = computed<ThemeEffect | null>(() => palette(themeId.value).effect ?? null)
const inPlayer = computed(() => !props.preview && route.meta.fullscreenLayout === true)
const dim = computed(() => {
  const p = palette(themeId.value)
  // в маленькой плитке приглушённый фон теряется
  if (props.preview) return 1
  // звёзды мелкие и тёмного неба почти не занимают — их можно ярче
  return p.light ? 0.7 : p.effect === 'stars' ? 0.75 : 0.55
})

interface Particle {
  x: number
  y: number
  size: number
  vx: number
  vy: number
  phase: number
  speed: number
  rot: number
  spin: number
  /** 0…1: дальние меньше и слабее сдвигаются толчком */
  depth: number
  color: string
}

interface Cloud { x: number, y: number, size: number, speed: number, depth: number, puffs: [number, number, number][] }
/** стайка птиц («День») или косяк рыб («Океан»): у каждой смещение от вожака и фаза */
interface Flock { x: number, y: number, vx: number, birds: [number, number, number][] }

let ctx: CanvasRenderingContext2D | null = null
let width = 0
let height = 0
let particles: Particle[] = []
let extras: Particle[] = []
let clouds: Cloud[] = []
let flock: Flock | null = null
let nextEvent = 3
let frame = 0
let last = 0
let time = 0

/** Скорость «неба», px/с: tx — куда толкнули (затухает), x — сглаженная, ею и двигаем */
const sky = { x: 0, y: 0, tx: 0, ty: 0 }
const SKY_MAX = 600
/** полёт вперёд у звёзд: на сколько глубины (дальняя звезда — 1) приближаются за секунду */
const STAR_SPEED = 0.035
/** ближе этой глубины звезда пролетела мимо — рождается заново вдали */
const STAR_NEAR = 0.12
const PAD = 40
const pointer = { x: 0, y: 0, known: false }
const lastScroll = new WeakMap<Element, number>()

const rand = (min: number, max: number) => min + Math.random() * (max - min)
const clampSky = (v: number) => Math.max(-SKY_MAX, Math.min(SKY_MAX, v))

/** Плотность от площади: на телефоне меньше частиц, чем на большом мониторе */
function count (perPixels: number, max: number): number {
  // в плитке-превью гуще: иначе в миниатюре по паре частиц
  const area = width * height * (props.preview ? 8 : 1)
  return Math.max(4, Math.min(max, Math.round(area / perPixels)))
}

function particle (over: Partial<Particle>): Particle {
  return {
    x: rand(0, width), y: rand(0, height), size: 1, vx: 0, vy: 0, phase: rand(0, Math.PI * 2), speed: rand(0.6, 1.6),
    rot: 0, spin: 0, depth: rand(0.3, 1), color: '', ...over
  }
}

function hexRgb (hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16)
  return [n >> 16, (n >> 8) & 255, n & 255]
}

function accentRgb (): string {
  return hexRgb(palette(themeId.value).accent).join(', ')
}

/** смесь акцента с цветом: оттенки лепестков и пятен */
function tint (mix: number, to: [number, number, number]): string {
  const a = hexRgb(palette(themeId.value).accent)
  return a.map((v, i) => Math.round(v + (to[i]! - v) * mix)).join(', ')
}

function seed (): void {
  const kind = effect.value
  particles = []
  extras = []
  clouds = []
  flock = null
  nextEvent = time + 2
  sky.x = sky.y = sky.tx = sky.ty = 0
  if (kind === 'stars') {
    particles = Array.from({ length: count(4500, 320) }, () => star(rand(STAR_NEAR, 1)))
  } else if (kind === 'dusk') {
    particles = Array.from({ length: count(7000, 220) }, () => star(rand(STAR_NEAR, 1)))
  } else if (kind === 'petals') {
    particles = Array.from({ length: count(15000, 90) }, () => petal(rand(-20, height)))
  } else if (kind === 'fireflies') {
    particles = Array.from({ length: count(22000, 64) }, () => particle({
      size: rand(12, 26), vx: rand(-20, 20), vy: rand(-20, 20), speed: rand(0.7, 1.6)
    }))
    // пыльца: мелкие точки медленно поднимаются
    extras = Array.from({ length: count(14000, 90) }, () => particle({ size: rand(0.6, 1.6), vy: -rand(6, 18) }))
  } else if (kind === 'clouds') {
    clouds = Array.from({ length: Math.max(3, Math.round(width / 330)) }, () => cloud(rand(-200, width)))
    extras = Array.from({ length: count(45000, 26) }, () => bokeh(rand(0, height)))
  } else if (kind === 'ocean') {
    particles = Array.from({ length: count(20000, 70) }, () => bubble(rand(0, height)))
    // планктон: мелкие светлые точки висят в толще воды
    extras = Array.from({ length: count(11000, 110) }, () => particle({ size: rand(0.6, 1.8), vx: rand(-4, 4), vy: rand(-3, 3) }))
  } else if (kind === 'sunbeams') {
    // пылинки в солнечных лучах
    particles = Array.from({ length: count(8000, 180) }, () => particle({ size: rand(0.7, 2.2), vx: rand(-6, 6), vy: rand(-4, 6) }))
    extras = Array.from({ length: count(60000, 18) }, () => bokeh(rand(0, height)))
  }
}

function petal (y: number): Particle {
  const depth = rand(0.35, 1)
  return particle({
    x: rand(-60, width), y, depth, size: 4 + depth * 8, vy: 18 + depth * 34, speed: rand(0.8, 1.8),
    rot: rand(0, Math.PI * 2), spin: rand(-2, 2), color: tint(rand(0, 0.55), [255, 236, 244])
  })
}

function cloud (x: number): Cloud {
  const size = rand(38, 90)
  const puffs = Array.from({ length: 6 }, (_, i): [number, number, number] => [
    (i - 2.5) * size * 0.42 + rand(-8, 8), rand(-size * 0.25, size * 0.1) - Math.sin((i / 5) * Math.PI) * size * 0.25, size * rand(0.35, 0.6)
  ])
  return { x, y: rand(height * 0.03, height * 0.45), size, speed: rand(10, 26), depth: rand(0.4, 1), puffs }
}

function bokeh (y: number): Particle {
  return particle({ y, size: rand(14, 60), vy: -rand(6, 20), vx: rand(-6, 6), speed: rand(0.4, 1) })
}

function bubble (y: number): Particle {
  const size = rand(1.2, 5)
  return particle({ y, size, vy: -(18 + size * 9), speed: rand(0.8, 1.6), depth: rand(0.4, 1) })
}

function resize (): void {
  const canvas = canvasEl.value
  if (!canvas) return
  // мягкие эффекты не требуют полного разрешения
  const kind = effect.value
  let scale = kind === 'clouds' ? 0.5 : Math.min(window.devicePixelRatio || 1, 1.5)
  if (props.preview) {
    const box = canvas.getBoundingClientRect()
    scale = (window.devicePixelRatio || 1) / zoom
    width = box.width * zoom
    height = box.height * zoom
  } else {
    width = window.innerWidth
    height = window.innerHeight
  }
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  ctx = canvas.getContext('2d')
  ctx?.setTransform(scale, 0, 0, scale, 0, 0)
  seed()
}

/** сдвиг частицы толчком неба; k — насколько эффект поддаётся толчку */
function drift (p: Particle, k: number, dt: number): void {
  p.x += sky.x * p.depth * k * dt
  p.y += sky.y * p.depth * k * dt
}

function wrap (p: Particle, pad: number): void {
  if (p.y < -pad) p.y += height + pad * 2
  else if (p.y > height + pad) p.y -= height + pad * 2
  if (p.x < -pad) p.x += width + pad * 2
  else if (p.x > width + pad) p.x -= width + pad * 2
}

function outside (p: Particle, pad: number): boolean {
  return p.x < -pad || p.x > width + pad || p.y < -pad || p.y > height + pad
}

/** скорость неба, px/с */
function skySpeed (): number {
  return Math.abs(sky.x) + Math.abs(sky.y)
}

/** частица заново: при движении неба — у края, откуда оно едет, в покое — где угодно */
function respawnAtEdge (p: Particle): void {
  const speed = skySpeed()
  if (speed < 40) {
    p.x = rand(0, width)
    p.y = rand(0, height)
  } else if (Math.random() < Math.abs(sky.x) / speed) {
    p.x = sky.x > 0 ? -PAD : width + PAD
    p.y = rand(0, height)
  } else {
    p.x = rand(0, width)
    p.y = sky.y > 0 ? -PAD : height + PAD
  }
}

/**
 * Звезда в пространстве: x, y — смещение от центра экрана на глубине 1, depth — глубина (1 — далеко).
 * На экране она в центре + x / depth, поэтому разбросана по всему экрану равномерно
 */
function star (depth: number): Particle {
  return particle({
    x: rand(-width / 2 - PAD, width / 2 + PAD) * depth,
    y: rand(-height / 2 - PAD, height / 2 + PAD) * depth,
    depth, speed: rand(0.6, 2), color: '255, 255, 255'
  })
}

/**
 * Входит ли звезда с края: сдвиг тянет внутрь со скоростью inward, разлёт от центра — наружу с outward.
 * Чем медленнее она входит, тем дольше задерживается у края, поэтому и входит реже — плотность у краёв как в центре
 */
function enters (inward: number, outward: number): boolean {
  return inward > outward && Math.random() < (inward - outward) / (inward + outward)
}

/**
 * Звезду унесло за край сдвигом камеры — она заходит с противоположного края, иначе там, откуда едет небо,
 * звёзд становится меньше. Только если там сдвиг пересиливает разлёт от центра, иначе звезда бы застряла у края
 */
function reenterStar (p: Particle, sx: number, sy: number, speed: number): boolean {
  const cx = width / 2
  const cy = height / 2
  const depth = rand(0.4, 1)
  const pan = 0.25 + 0.75 * (1 - depth)
  const outX = sx < -PAD ? -1 : sx > width + PAD ? 1 : 0
  const outY = sy < -PAD ? -1 : sy > height + PAD ? 1 : 0
  if (outX !== 0 && Math.sign(sky.x) === outX) {
    const nx = outX > 0 ? -PAD : width + PAD
    if (!enters(Math.abs(sky.x) * pan, Math.abs(nx - cx) * speed / depth)) return false
    Object.assign(p, star(depth), { x: (nx - cx) * depth })
    return true
  }
  if (outY !== 0 && Math.sign(sky.y) === outY) {
    const ny = outY > 0 ? -PAD : height + PAD
    if (!enters(Math.abs(sky.y) * pan, Math.abs(ny - cy) * speed / depth)) return false
    Object.assign(p, star(depth), { y: (ny - cy) * depth })
    return true
  }
  return false
}

/**
 * Звёзды: полёт вперёд, как в rymd — звёзды рождаются вдали по всему небу и летят навстречу, вырастая;
 * толчок мыши сдвигает «камеру», ближние звёзды уходят в сторону быстрее дальних
 */
function drawStars (c: CanvasRenderingContext2D, dt: number, speed = STAR_SPEED, horizon = false): void {
  const cx = width / 2
  const cy = height / 2
  c.lineCap = 'round'
  for (const p of particles) {
    p.depth -= speed * dt
    const near = 1 - p.depth
    // сдвиг камеры: дальние звёзды едут на четверть скорости неба, ближние — почти с ней
    const pan = (0.25 + 0.75 * near) * p.depth * dt
    p.x += sky.x * pan
    p.y += sky.y * pan
    const sx = cx + p.x / p.depth
    const sy = cy + p.y / p.depth
    if (p.depth < STAR_NEAR || sx < -PAD || sx > width + PAD || sy < -PAD || sy > height + PAD) {
      if (p.depth < STAR_NEAR || !reenterStar(p, sx, sy, speed)) Object.assign(p, star(rand(0.85, 1)))
      continue
    }
    // хвост — путь полёта за ~60 мс, не длиннее 6 px; от мыши звёзды плывут точками
    let tx = -(sx - cx) * speed / p.depth * 0.06
    let ty = -(sy - cy) * speed / p.depth * 0.06
    const tail = Math.hypot(tx, ty)
    if (tail > 6) {
      tx *= 6 / tail
      ty *= 6 / tail
    } else if (tail < 0.7) {
      tx = 0.5
      ty = 0.5
    }
    const tw = 0.5 + 0.5 * Math.sin(time * p.speed + p.phase)
    // новая звезда вдали проступает постепенно, а не вспыхивает
    const appear = Math.min(1, (1.02 - p.depth) * 7)
    // в сумерках у горизонта звёзд ещё не видно
    const fade = horizon ? Math.min(1, Math.max(0, (height * 0.92 - sy) / (height * 0.5))) : 1
    if (fade <= 0) continue
    c.strokeStyle = `rgba(${p.color}, ${(0.45 + 0.55 * tw) * (0.55 + 0.45 * near) * appear * fade})`
    // в превью сцена уменьшена, а звёзды должны остаться той же толщины, что на экране
    c.lineWidth = (0.5 + 1.8 * near) * zoom
    c.beginPath()
    c.moveTo(sx, sy)
    c.lineTo(sx + tx, sy + ty)
    c.stroke()
  }
}

/** Сумерки: закатное зарево у горизонта и проступающие звёзды — как в «Ночи», только спокойнее */
function drawDusk (c: CanvasRenderingContext2D, dt: number): void {
  const top = height * 0.3
  const glow = c.createLinearGradient(0, height, 0, top)
  glow.addColorStop(0, 'rgba(255, 140, 110, 0.24)')
  glow.addColorStop(0.45, 'rgba(190, 110, 255, 0.12)')
  glow.addColorStop(1, 'rgba(190, 110, 255, 0)')
  c.fillStyle = glow
  c.fillRect(0, top, width, height - top)
  // зарево у горизонта медленно дышит
  const r = width * (0.55 + 0.04 * Math.sin(time * 0.4))
  const sun = c.createRadialGradient(width * 0.5, height * 1.08, 0, width * 0.5, height * 1.08, r)
  sun.addColorStop(0, 'rgba(255, 170, 120, 0.26)')
  sun.addColorStop(1, 'rgba(255, 170, 120, 0)')
  c.fillStyle = sun
  c.fillRect(0, 0, width, height)
  drawStars(c, dt, STAR_SPEED * 0.4, true)
}

/** Лепестки: ветер порывами, толчок подхватывает их и раскручивает */
function drawPetals (c: CanvasRenderingContext2D, dt: number): void {
  const wind = 16 + 55 * Math.max(0, Math.sin(time * 0.32)) ** 3 + 10 * Math.sin(time * 1.3)
  const swirl = Math.min(6, skySpeed() / 150)
  for (const p of particles) {
    drift(p, 0.5, dt)
    p.x += (wind * p.depth + Math.sin(time * p.speed + p.phase) * 28) * dt
    p.y += p.vy * dt
    p.rot += (p.spin + wind * 0.012 + Math.sign(p.spin || 1) * swirl) * dt
    if (outside(p, 60)) {
      if (skySpeed() > 150) {
        Object.assign(p, petal(0))
        respawnAtEdge(p)
      } else {
        // с порывом новые залетают слева, в затишье — сверху
        Object.assign(p, wind > 40 && Math.random() < 0.6 ? petal(rand(-20, height * 0.7)) : petal(-20))
        if (wind > 40) p.x = -30
      }
    }
    // переворот лепестка: сжимаем по ширине
    const flip = Math.cos(time * p.speed * 2.6 + p.phase)
    const s = p.size
    c.save()
    c.translate(p.x, p.y)
    c.rotate(p.rot)
    c.scale(Math.max(0.12, Math.abs(flip)), 1)
    c.fillStyle = `rgba(${p.color}, ${(0.3 + 0.35 * Math.abs(flip)) * (0.55 + 0.45 * p.depth)})`
    // лепесток сакуры: капля с вырезом на кончике
    c.beginPath()
    c.moveTo(0, s)
    c.bezierCurveTo(s * 0.95, s * 0.2, s * 0.65, -s * 0.85, s * 0.18, -s)
    c.lineTo(0, -s * 0.72)
    c.lineTo(-s * 0.18, -s)
    c.bezierCurveTo(-s * 0.65, -s * 0.85, -s * 0.95, s * 0.2, 0, s)
    c.fill()
    c.restore()
  }
}

/** Светлячки и пыльца: блуждают сами, толчок уносит их, ближние дальше */
function drawFireflies (c: CanvasRenderingContext2D, dt: number): void {
  const accent = accentRgb()
  for (const p of extras) {
    drift(p, 0.6, dt)
    p.y += p.vy * dt
    p.x += Math.sin(time * p.speed + p.phase) * 6 * dt
    wrap(p, 4)
    c.fillStyle = `rgba(${accent}, ${0.12 + 0.25 * p.depth})`
    c.fillRect(p.x, p.y, p.size, p.size)
  }
  c.globalCompositeOperation = 'lighter'
  for (const p of particles) {
    // блуждание: скорость слегка меняется каждый кадр
    p.vx += rand(-36, 36) * dt
    p.vy += rand(-36, 36) * dt
    const v = Math.hypot(p.vx, p.vy)
    if (v > 24) {
      p.vx *= 24 / v
      p.vy *= 24 / v
    }
    drift(p, 0.45, dt)
    p.x += p.vx * dt
    p.y += p.vy * dt
    wrap(p, p.size)
    const glow = Math.max(0, Math.sin(time * p.speed * 1.4 + p.phase)) ** 2
    if (glow < 0.04) continue
    const g = c.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size)
    g.addColorStop(0, `rgba(${accent}, ${0.9 * glow})`)
    g.addColorStop(0.18, `rgba(${accent}, ${0.35 * glow})`)
    g.addColorStop(1, `rgba(${accent}, 0)`)
    c.fillStyle = g
    c.fillRect(p.x - p.size, p.y - p.size, p.size * 2, p.size * 2)
  }
  c.globalCompositeOperation = 'source-over'
}

/** мягкие пятна света (боке): поднимаются, толчок их сносит */
function drawBokeh (c: CanvasRenderingContext2D, dt: number, colors: string[]): void {
  extras.forEach((p, i) => {
    drift(p, 0.35, dt)
    p.x += (p.vx + Math.sin(time * p.speed + p.phase) * 8) * dt
    p.y += p.vy * dt
    wrap(p, p.size)
    const a = 0.045 + 0.055 * (0.5 + 0.5 * Math.sin(time * p.speed * 1.3 + p.phase))
    c.fillStyle = `rgba(${colors[i % colors.length]}, ${a})`
    c.beginPath()
    c.arc(p.x, p.y, p.size, 0, Math.PI * 2)
    c.fill()
  })
}

/** День: небо, солнце, облака (их толчок двигает слабо — они далеко), боке и птицы */
function drawClouds (c: CanvasRenderingContext2D, dt: number): void {
  // небо и солнце: на светлом фоне без них белые облака не видны
  const skyFill = c.createLinearGradient(0, 0, 0, height * 0.75)
  skyFill.addColorStop(0, 'rgba(110, 180, 230, 0.22)')
  skyFill.addColorStop(1, 'rgba(110, 180, 230, 0)')
  c.fillStyle = skyFill
  c.fillRect(0, 0, width, height)
  const pulse = 0.9 + 0.1 * Math.sin(time * 0.8)
  const sun = c.createRadialGradient(width * 0.85, height * 0.08, 0, width * 0.85, height * 0.08, 320 * pulse)
  sun.addColorStop(0, 'rgba(255, 214, 120, 0.4)')
  sun.addColorStop(1, 'rgba(255, 214, 120, 0)')
  c.fillStyle = sun
  c.fillRect(0, 0, width, height)

  drawBokeh(c, dt, [accentRgb(), '255, 200, 110', '110, 170, 230'])

  for (const cl of clouds) {
    cl.x += (cl.speed + sky.x * 0.2) * cl.depth * dt
    cl.y += sky.y * 0.08 * cl.depth * dt
    if (cl.x - cl.size * 2.5 > width) Object.assign(cl, cloud(-cl.size * 2.5))
    else if (cl.x + cl.size * 2.5 < 0) Object.assign(cl, cloud(width + cl.size * 2.5))
    // тень снизу, потом белые клубы
    c.fillStyle = 'rgba(90, 120, 160, 0.1)'
    for (const [dx, dy, r] of cl.puffs) {
      c.beginPath()
      c.arc(cl.x + dx, cl.y + dy + r * 0.22, r, 0, Math.PI * 2)
      c.fill()
    }
    c.fillStyle = `rgba(255, 255, 255, ${0.55 + 0.35 * cl.depth})`
    for (const [dx, dy, r] of cl.puffs) {
      c.beginPath()
      c.arc(cl.x + dx, cl.y + dy, r, 0, Math.PI * 2)
      c.fill()
    }
  }

  // время от времени пролетает стайка птиц
  if (!flock && time > nextEvent) {
    const n = Math.round(rand(3, 7))
    flock = {
      x: -80, y: rand(height * 0.08, height * 0.4), vx: rand(70, 110),
      birds: Array.from({ length: n }, (_, i) => [-i * rand(18, 30), (i % 2 ? 1 : -1) * Math.ceil(i / 2) * rand(10, 18), rand(0, Math.PI * 2)])
    }
  }
  if (flock) {
    flock.x += flock.vx * dt
    if (flock.x > width + 200) {
      flock = null
      nextEvent = time + rand(6, 14)
      return
    }
    c.strokeStyle = 'rgba(40, 52, 70, 0.55)'
    c.lineWidth = 1.6
    c.lineCap = 'round'
    for (const [dx, dy, ph] of flock.birds) {
      const x = flock.x + dx
      const y = flock.y + dy + Math.sin(time * 1.5 + ph) * 4
      const wing = Math.sin(time * 9 + ph) * 5
      c.beginPath()
      c.moveTo(x - 8, y - wing)
      c.quadraticCurveTo(x - 4, y - wing * 0.3 - 1, x, y)
      c.quadraticCurveTo(x + 4, y - wing * 0.3 - 1, x + 8, y - wing)
      c.stroke()
    }
  }
}

const BEAMS = [
  { angle: 0.6, width: 0.05, alpha: 0.16 },
  { angle: 0.76, width: 0.032, alpha: 0.12 },
  { angle: 0.92, width: 0.06, alpha: 0.11 },
  { angle: 1.1, width: 0.028, alpha: 0.09 }
]

/** Латте: косые солнечные лучи из угла и пылинки, которые в лучах заметнее; толчок качает лучи и сносит пыль */
function drawSunbeams (c: CanvasRenderingContext2D, dt: number): void {
  drawBokeh(c, dt, [accentRgb(), '210, 150, 90', '235, 195, 140'])
  const ox = -width * 0.08
  const oy = -height * 0.25
  const len = Math.hypot(width, height) * 1.4
  const sway = 0.03 * Math.sin(time * 0.17) + Math.max(-0.06, Math.min(0.06, sky.x * 0.00008))
  const beams = BEAMS.map((b, i) => ({
    angle: b.angle + sway + 0.015 * Math.sin(time * 0.23 + i * 1.7),
    width: b.width * (1 + 0.15 * Math.sin(time * 0.31 + i)),
    alpha: b.alpha * (0.8 + 0.2 * Math.sin(time * 0.5 + i * 2))
  }))
  for (const b of beams) {
    const g = c.createLinearGradient(ox, oy, ox + Math.cos(b.angle) * len * 0.7, oy + Math.sin(b.angle) * len * 0.7)
    g.addColorStop(0, `rgba(255, 190, 100, ${b.alpha})`)
    g.addColorStop(1, 'rgba(255, 190, 100, 0)')
    c.fillStyle = g
    c.beginPath()
    c.moveTo(ox, oy)
    c.lineTo(ox + Math.cos(b.angle - b.width) * len, oy + Math.sin(b.angle - b.width) * len)
    c.lineTo(ox + Math.cos(b.angle + b.width) * len, oy + Math.sin(b.angle + b.width) * len)
    c.closePath()
    c.fill()
  }
  for (const p of particles) {
    p.vx = Math.max(-10, Math.min(10, p.vx + rand(-10, 10) * dt))
    p.vy = Math.max(-6, Math.min(10, p.vy + rand(-10, 10) * dt))
    drift(p, 0.6, dt)
    p.x += p.vx * dt
    p.y += p.vy * dt
    wrap(p, 4)
    // в луче пылинка светится
    const a = Math.atan2(p.y - oy, p.x - ox)
    let lit = 0
    for (const b of beams) lit = Math.max(lit, 1 - Math.abs(a - b.angle) / b.width)
    const alpha = (0.1 + 0.6 * lit) * (0.6 + 0.4 * Math.sin(time * p.speed * 2 + p.phase))
    c.fillStyle = `rgba(175, 110, 45, ${alpha})`
    c.beginPath()
    c.arc(p.x, p.y, p.size, 0, Math.PI * 2)
    c.fill()
  }
}

/** накопленный сдвиг лучей в воде от толчка */
let rayShift = 0

/** Океан: свет с поверхности, колышущиеся лучи, пузырьки, планктон и изредка косяк рыб */
function drawOcean (c: CanvasRenderingContext2D, dt: number): void {
  const surface = c.createLinearGradient(0, 0, 0, height * 0.6)
  surface.addColorStop(0, 'rgba(70, 160, 255, 0.16)')
  surface.addColorStop(1, 'rgba(70, 160, 255, 0)')
  c.fillStyle = surface
  c.fillRect(0, 0, width, height)

  rayShift += sky.x * 0.15 * dt
  c.globalCompositeOperation = 'lighter'
  const rays = 5
  const span = width * 1.3
  const deep = height * 0.75
  for (let i = 0; i < rays; i++) {
    const base = ((i + 0.5) / rays) * span + rayShift * (0.6 + i * 0.1) + Math.sin(time * 0.21 + i * 1.9) * width * 0.04
    const x0 = (((base % span) + span) % span) - width * 0.15
    const w = width * (0.02 + 0.02 * (0.5 + 0.5 * Math.sin(time * 0.37 + i * 2.3)))
    const slant = width * 0.1
    const a = 0.05 + 0.05 * (0.5 + 0.5 * Math.sin(time * 0.6 + i * 1.3))
    const g = c.createLinearGradient(0, 0, 0, deep)
    g.addColorStop(0, `rgba(120, 200, 255, ${a})`)
    g.addColorStop(1, 'rgba(120, 200, 255, 0)')
    c.fillStyle = g
    c.beginPath()
    c.moveTo(x0 - w, 0)
    c.lineTo(x0 + w, 0)
    c.lineTo(x0 + slant + w * 2.5, deep)
    c.lineTo(x0 + slant - w * 2.5, deep)
    c.closePath()
    c.fill()
  }
  c.globalCompositeOperation = 'source-over'

  for (const p of extras) {
    drift(p, 0.6, dt)
    p.x += p.vx * dt
    p.y += p.vy * dt
    wrap(p, 4)
    c.fillStyle = `rgba(150, 210, 255, ${(0.1 + 0.25 * p.depth) * (0.6 + 0.4 * Math.sin(time * p.speed + p.phase))})`
    c.fillRect(p.x, p.y, p.size, p.size)
  }

  // пузырьки: поднимаются, покачиваясь; толчок их сносит
  c.lineWidth = 1
  for (const p of particles) {
    drift(p, 0.5, dt)
    p.y += p.vy * dt
    p.x += Math.sin(time * p.speed * 2 + p.phase) * 14 * dt
    if (p.y < -10 || p.x < -PAD || p.x > width + PAD || p.y > height + 80) Object.assign(p, bubble(height + rand(5, 60)))
    const r = p.size
    c.strokeStyle = `rgba(170, 225, 255, ${0.2 + 0.3 * p.depth})`
    c.beginPath()
    c.arc(p.x, p.y, r, 0, Math.PI * 2)
    c.stroke()
    c.fillStyle = `rgba(255, 255, 255, ${0.25 + 0.35 * p.depth})`
    c.beginPath()
    c.arc(p.x - r * 0.35, p.y - r * 0.35, r * 0.3, 0, Math.PI * 2)
    c.fill()
  }

  // косяк рыб проплывает раз в несколько секунд
  if (!flock && time > nextEvent) {
    const dir = Math.random() < 0.5 ? 1 : -1
    flock = {
      x: dir > 0 ? -160 : width + 160, y: rand(height * 0.3, height * 0.8), vx: dir * rand(55, 95),
      birds: Array.from({ length: Math.round(rand(7, 14)) }, (): [number, number, number] => [-dir * rand(0, 120), rand(-40, 40), rand(0, Math.PI * 2)])
    }
  }
  if (flock) {
    const dir = Math.sign(flock.vx)
    flock.x += (flock.vx + sky.x * 0.3) * dt
    flock.y += sky.y * 0.15 * dt
    if ((dir > 0 && flock.x > width + 200) || (dir < 0 && flock.x < -200)) {
      flock = null
      nextEvent = time + rand(8, 16)
      return
    }
    c.fillStyle = 'rgba(160, 210, 255, 0.32)'
    for (const [dx, dy, ph] of flock.birds) {
      const x = flock.x + dx
      const y = flock.y + dy + Math.sin(time * 2 + ph) * 3
      const wag = Math.sin(time * 12 + ph) * 2.2
      c.beginPath()
      c.ellipse(x, y, 7, 2.6, 0, 0, Math.PI * 2)
      c.moveTo(x - dir * 6, y)
      c.lineTo(x - dir * 12, y - 3.2 + wag)
      c.lineTo(x - dir * 12, y + 3.2 + wag)
      c.closePath()
      c.fill()
    }
  }
}

/** высота плавного перехода под шапкой, px */
const COVER_FADE = 120

/** под шапкой тайтла фон не рисуем: стираем холст до её низа, ниже он плавно проявляется */
function eraseUnderCover (c: CanvasRenderingContext2D): void {
  const cover = document.querySelector('[data-backdrop-cover]')
  if (!cover) return
  const bottom = cover.getBoundingClientRect().bottom
  if (bottom <= -COVER_FADE) return
  c.globalCompositeOperation = 'destination-out'
  c.fillStyle = '#000'
  if (bottom > 0) c.fillRect(0, 0, width, bottom)
  const g = c.createLinearGradient(0, bottom, 0, bottom + COVER_FADE)
  g.addColorStop(0, 'rgba(0, 0, 0, 1)')
  g.addColorStop(1, 'rgba(0, 0, 0, 0)')
  c.fillStyle = g
  c.fillRect(0, Math.max(0, bottom), width, bottom + COVER_FADE - Math.max(0, bottom))
  c.globalCompositeOperation = 'source-over'
}

function updateSky (dt: number): void {
  // толчок затухает за пару секунд: медленное движение мыши копится в плавный поворот, без рывков
  const fade = Math.exp(-dt * 1.4)
  sky.tx *= fade
  sky.ty *= fade
  // небо разгоняется и тормозит плавно, без рывков от быстрого взмаха мышью
  const follow = 1 - Math.exp(-dt * 2.5)
  sky.x += (sky.tx - sky.x) * follow
  sky.y += (sky.ty - sky.y) * follow
}

function draw (dt: number): void {
  const c = ctx
  if (!c) return
  updateSky(dt)
  c.clearRect(0, 0, width, height)
  switch (effect.value) {
    case 'stars': drawStars(c, dt); break
    case 'dusk': drawDusk(c, dt); break
    case 'petals': drawPetals(c, dt); break
    case 'fireflies': drawFireflies(c, dt); break
    case 'clouds': drawClouds(c, dt); break
    case 'ocean': drawOcean(c, dt); break
    case 'sunbeams': drawSunbeams(c, dt); break
  }
  if (!props.preview) eraseUnderCover(c)
}

function tick (now: number): void {
  frame = requestAnimationFrame(tick)
  // 1 мс запаса: иначе из-за дрожания времени кадра пропускаем каждый второй
  if (FRAME_MS && now - last < FRAME_MS - 1) return
  // после паузы не прыгаем: шаг не больше 0,1 с
  const dt = last ? Math.min(0.1, (now - last) / 1000) : 0
  last = now
  time += dt
  draw(dt)
}

function onPointerMove (e: PointerEvent): void {
  // отклик на мышь и прокрутку — по настройке; без неё фон просто живёт сам
  if (pointer.known && frame && settings.themeMotion) {
    // мышь «поворачивает голову» — небо едет навстречу; палец тянет небо за собой
    const k = e.pointerType === 'touch' ? 1.5 : -1.5
    sky.tx = clampSky(sky.tx + (e.clientX - pointer.x) * k * zoom)
    sky.ty = clampSky(sky.ty + (e.clientY - pointer.y) * k * zoom)
  }
  pointer.x = e.clientX
  pointer.y = e.clientY
  pointer.known = true
}

// мышь ушла и вернулась в другом месте — это не движение
function onPointerLeave (): void {
  pointer.known = false
}

// прокрутка любого блока: события scroll не всплывают, ловим на погружении
function onScroll (e: Event): void {
  const el = e.target instanceof Element ? e.target : document.scrollingElement
  if (!el) return
  const top = el.scrollTop
  const prev = lastScroll.get(el)
  lastScroll.set(el, top)
  if (prev === undefined || !frame || !settings.themeMotion) return
  // прокрутка уносит фон вместе со страницей
  sky.ty = clampSky(sky.ty - (top - prev) * 1.5)
}

const running = computed(() => effect.value !== null && !inPlayer.value)

function stop (): void {
  cancelAnimationFrame(frame)
  frame = 0
  last = 0
}

function update (): void {
  stop()
  if (!running.value) return
  if (reducedMotion.matches) {
    // без движения: один кадр с чуть сдвинутым временем, чтобы звёзды были разной яркости
    time = 3
    draw(0)
    return
  }
  if (document.visibilityState === 'visible') frame = requestAnimationFrame(tick)
}

function onResize (): void {
  resize()
  update()
}

watch(effect, onResize)
watch(running, update)

let observer: ResizeObserver | null = null

onMounted(() => {
  onResize()
  document.addEventListener('visibilitychange', update)
  reducedMotion.addEventListener('change', update)
  const canvas = canvasEl.value
  if (props.preview && canvas) {
    // превью откликается только на мышь над ним самим
    observer = new ResizeObserver(onResize)
    observer.observe(canvas)
    canvas.addEventListener('pointermove', onPointerMove, { passive: true })
    canvas.addEventListener('pointerleave', onPointerLeave)
    return
  }
  window.addEventListener('resize', onResize)
  window.addEventListener('pointermove', onPointerMove, { passive: true })
  document.documentElement.addEventListener('pointerleave', onPointerLeave)
  window.addEventListener('scroll', onScroll, { capture: true, passive: true })
})

onBeforeUnmount(() => {
  stop()
  observer?.disconnect()
  canvasEl.value?.removeEventListener('pointermove', onPointerMove)
  canvasEl.value?.removeEventListener('pointerleave', onPointerLeave)
  window.removeEventListener('resize', onResize)
  window.removeEventListener('pointermove', onPointerMove)
  document.documentElement.removeEventListener('pointerleave', onPointerLeave)
  window.removeEventListener('scroll', onScroll, { capture: true })
  document.removeEventListener('visibilitychange', update)
  reducedMotion.removeEventListener('change', update)
})
</script>

<style scoped>
.backdrop {
  position: fixed;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}

.backdrop--preview {
  position: absolute;
  pointer-events: auto;
}
</style>
