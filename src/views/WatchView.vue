<template>
  <div
    ref="rootEl"
    class="watch force-dark"
    :class="{ 'watch--idle': idle && !holdUi, 'watch--list': listOpen }"
    @focusin="wake"
    @mousemove="onMouseMove"
  >
    <video
      ref="videoEl"
      class="video"
      disablepictureinpicture
      @canplay="buffering = false"
      @click="onSurfaceClick"
      @contextmenu="onSurfaceMenu"
      @dblclick="onSurfaceDblclick"
      @pointercancel="endHold"
      @pointerdown="onSurfaceDown"
      @pointermove="onSurfaceMove"
      @pointerup="endHold"
      @durationchange="sync"
      @ended="onEnded"
      @loadedmetadata="sync"
      @pause="onPause"
      @play="onPlay"
      @playing="buffering = false"
      @progress="sync"
      @ratechange="onRateChange"
      @seeked="onSeeked"
      @timeupdate="onTimeUpdate"
      @volumechange="onVolumeChange"
      @waiting="buffering = true"
    />
    <div class="shade" />

    <header
      class="top chrome"
      v-bind="dragAttrs"
      @mouseenter="chromeHover = true"
      @mouseleave="chromeHover = false"
    >
      <button class="ui-btn glass-btn" title="К релизу" aria-label="К релизу" @click="leave">
        <v-icon icon="mdi-arrow-left" size="20" />
      </button>
      <button
        v-if="together.enabled"
        class="ui-btn glass-btn together-btn"
        :class="{ 'together-btn--on': together.active || sideOpen, 'together-btn--unread': together.unread > 0 }"
        title="Смотреть вместе"
        :aria-label="together.active ? `Смотреть вместе, зрителей: ${together.peers}` : 'Смотреть вместе'"
        :aria-expanded="sideOpen"
        @click="sideOpen = !sideOpen"
      >
        <v-icon :icon="together.active ? 'mdi-account-multiple' : 'mdi-account-multiple-outline'" size="20" />
        <span v-if="together.unread > 0" class="together-count">{{ together.unread }}</span>
        <span v-else-if="together.active" class="together-count">{{ together.peers }}</span>
      </button>
      <v-menu v-if="together.active" :theme="playerTheme" content-class="force-dark" v-model="reactMenu" location="bottom start" offset="8">
        <template #activator="{ props: menuProps }">
          <button v-bind="menuProps" class="ui-btn glass-btn" title="Реакция" aria-label="Отправить реакцию">
            <v-icon icon="mdi-emoticon-outline" size="20" />
          </button>
        </template>
        <div class="reaction-picker">
          <button v-for="emoji in REACTIONS" :key="emoji" class="ui-btn reaction-btn" :aria-label="`Реакция ${emoji}`" @click="together.react(emoji)">
            {{ emoji }}
          </button>
        </div>
      </v-menu>
      <div class="titles" v-bind="dragAttrs">
        <b class="ell" v-bind="dragAttrs">{{ release?.name.main }}</b>
        <span v-if="episode" class="ell" v-bind="dragAttrs">
          Серия {{ episode.ordinal }}<template v-if="episode.name"> · {{ episode.name }}</template>
        </span>
      </div>
      <div class="drag" v-bind="dragAttrs" />
      <window-controls v-if="!player.fullscreen" />
    </header>

    <transition name="fade" mode="out-in">
      <div v-if="remoteNote" key="note" class="remote-note" role="status">{{ remoteNote }}</div>
      <div v-else-if="waitText" key="wait" class="remote-note" role="status">
        <v-progress-circular indeterminate size="14" width="2" /> {{ waitText }}
      </div>
    </transition>

    <div class="reactions" aria-hidden="true">
      <span v-for="reaction in together.reactions" :key="reaction.id" class="reaction" :style="{ left: reactionLeft(reaction.id) }">
        <span class="reaction-emoji">{{ reaction.emoji }}</span>
        <span class="reaction-name">{{ reaction.name }}</span>
      </span>
    </div>

    <transition name="side">
      <aside
        v-if="sideOpen"
        class="together-side"
        aria-label="Смотреть вместе"
        @mouseenter="chromeHover = true"
        @mouseleave="chromeHover = false"
      >
        <div class="side-head">
          <b>Смотреть вместе</b>
          <button class="ui-btn side-close" title="Закрыть" aria-label="Закрыть" @click="sideOpen = false">
            <v-icon icon="mdi-close" size="20" />
          </button>
        </div>
        <together-room compact />
      </aside>
    </transition>

    <transition name="fade">
      <button v-if="chatToast && !sideOpen" class="ui-btn chat-toast" @click="sideOpen = true">
        <b>{{ chatToast.name }}</b> {{ chatToast.text }}
      </button>
    </transition>

    <div v-if="touch && !loading && !error" class="touch-row chrome">
      <button class="ui-btn touch-btn" aria-label="Назад на 10 секунд" @click="seek(state.time - 10)">
        <v-icon icon="mdi-rewind-10" size="30" />
      </button>
      <button class="ui-btn touch-btn touch-btn--main" :aria-label="state.paused ? 'Смотреть' : 'Пауза'" @click="togglePlay">
        <v-icon :icon="state.paused ? 'mdi-play' : 'mdi-pause'" size="44" />
      </button>
      <button class="ui-btn touch-btn" aria-label="Вперёд на 10 секунд" @click="seek(state.time + 10)">
        <v-icon icon="mdi-fast-forward-10" size="30" />
      </button>
    </div>
    <div v-if="tapSeek" :key="tapSeek.id" class="tap-seek" :class="`tap-seek--${tapSeek.side}`">
      <v-icon :icon="tapSeek.side === 'left' ? 'mdi-rewind' : 'mdi-fast-forward'" size="28" />
      {{ tapSeek.side === 'left' ? '−' : '+' }}{{ tapSeek.seconds }} с
    </div>
    <div v-if="holdRate" class="hold-rate" role="status">
      {{ holdRate }}× <v-icon icon="mdi-fast-forward" size="20" />
    </div>

    <button
      v-if="!touch && state.paused && !loading && !error"
      class="ui-btn big-play"
      title="Смотреть (пробел)"
      aria-label="Смотреть"
      @click="togglePlay"
    >
      <v-icon icon="mdi-play" size="48" />
    </button>

    <div v-if="loading || (buffering && !state.paused)" class="center"><v-progress-circular indeterminate size="48" /></div>
    <v-alert v-if="error" class="center error" type="error" variant="tonal">{{ error }}</v-alert>

    <div class="floating" @mouseenter="chromeHover = true" @mouseleave="chromeHover = false">
      <button v-if="showSkip" class="ui-btn skip" :class="{ 'skip--pinned': skipPinned }" @click="skipOpening">
        Пропустить опенинг <kbd>S</kbd>
      </button>
      <div v-else-if="showNext && next" class="next-card">
        <button class="ui-btn next-main" :aria-label="`Следующая серия: ${next.ordinal}`" @click="goTo(next)">
          <span class="next-thumb">
            <img v-if="thumbOf(next)" :src="thumbOf(next)" alt="">
            <v-icon icon="mdi-play" size="28" />
          </span>
          <span class="next-text">
            <span class="next-label">
              <template v-if="countdown != null">Следующая через {{ countdown }} с</template>
              <template v-else>Следующая · Серия {{ next.ordinal }} <kbd>N</kbd></template>
            </span>
            <span class="next-name clamp-2">{{ next.name || `Серия ${next.ordinal}` }}</span>
          </span>
        </button>
        <template v-if="countdown != null">
          <div class="countdown" :style="{ '--seconds': `${COUNTDOWN_SECONDS}s` }" />
          <button class="ui-btn cancel" @click="cancelCountdown">Отмена</button>
        </template>
      </div>
    </div>

    <div class="panel chrome" @mouseenter="chromeHover = true" @mouseleave="chromeHover = false">
      <seek-bar :buffered="state.buffered" :current="state.time" :duration="state.duration" :marks="marks" @seek="seek" />
      <div class="controls">
        <button class="ui-btn ctl ctl--play" :title="state.paused ? 'Смотреть (пробел)' : 'Пауза (пробел)'" :aria-label="state.paused ? 'Смотреть' : 'Пауза'" @click="togglePlay">
          <v-icon :icon="state.paused ? 'mdi-play' : 'mdi-pause'" size="26" />
        </button>
        <button class="ui-btn ctl" :disabled="!previous" title="Предыдущая серия" aria-label="Предыдущая серия" @click="goTo(previous)">
          <v-icon icon="mdi-skip-previous" size="24" />
        </button>
        <button class="ui-btn ctl" :disabled="!next" title="Следующая серия (N)" aria-label="Следующая серия" @click="goTo(next)">
          <v-icon icon="mdi-skip-next" size="24" />
        </button>
        <button class="ui-btn ctl ctl--desk" title="Назад на 10 с (J)" aria-label="Назад на 10 секунд" @click="seek(state.time - 10)">
          <v-icon icon="mdi-rewind-10" size="22" />
        </button>
        <button class="ui-btn ctl ctl--desk" title="Вперёд на 10 с (L)" aria-label="Вперёд на 10 секунд" @click="seek(state.time + 10)">
          <v-icon icon="mdi-fast-forward-10" size="22" />
        </button>
        <button class="ui-btn ctl ctl--desk" :title="isSilent ? 'Включить звук (M)' : 'Выключить звук (M)'" :aria-label="isSilent ? 'Включить звук' : 'Выключить звук'" @click="toggleMute">
          <v-icon :icon="volumeIcon" size="22" />
        </button>
        <!-- blur после мыши, иначе стрелки останутся у ползунка, а не у плеера -->
        <input
          aria-label="Громкость"
          :aria-valuetext="`${Math.round(displayedVolume * 100)}%`"
          class="volume"
          max="1"
          min="0"
          step="0.01"
          type="range"
          :style="{ '--level': `${displayedVolume * 100}%` }"
          :value="displayedVolume"
          @input="setVolume(Number(($event.target as HTMLInputElement).value))"
          @pointerup="($event.currentTarget as HTMLElement).blur()"
        >
        <span class="time">{{ formatDuration(state.time) }} <span>/ {{ formatDuration(state.duration) }}</span></span>

        <span class="mid ell">{{ midLine }}</span>

        <v-menu :theme="playerTheme" content-class="force-dark" v-model="rateMenu" location="top end" :close-on-content-click="true" offset="8">
          <template #activator="{ props: menuProps }">
            <button v-bind="menuProps" class="ui-btn text-ctl" title="Скорость" :aria-label="`Скорость ${state.rate}×`">
              <v-icon icon="mdi-speedometer" size="20" /> {{ state.rate === 1 ? '1×' : `${state.rate}×` }}
            </button>
          </template>
          <v-list class="glass-menu" density="compact">
            <v-list-item v-for="rate in RATES" :key="rate" :active="rate === state.rate" :title="`${rate}×`" @click="setRate(rate)" />
          </v-list>
        </v-menu>

        <v-menu :theme="playerTheme" content-class="force-dark" v-model="qualityMenu" location="top end" :close-on-content-click="true" offset="8">
          <template #activator="{ props: menuProps }">
            <button v-bind="menuProps" class="ui-btn text-ctl" title="Качество" :aria-label="`Качество ${isAuto ? 'авто, ' : ''}${activeQuality}p`">
              <v-icon icon="mdi-quality-high" size="20" /> {{ activeQuality }}p<span v-if="isAuto" class="auto-tag">A</span>
            </button>
          </template>
          <v-list class="glass-menu" density="compact">
            <v-list-item :active="isAuto" :title="isAuto ? `Авто · ${activeQuality}p` : 'Авто'" @click="player.quality = 'auto'" />
            <v-list-item v-for="q in qualities" :key="q" :active="!isAuto && q === activeQuality" :title="`${q}p`" @click="player.quality = q" />
          </v-list>
        </v-menu>

        <button
          ref="listBtn"
          class="ui-btn ctl"
          :class="{ 'ctl--on': listOpen }"
          title="Список серий"
          aria-label="Список серий"
          :aria-expanded="listOpen"
          @click="toggleList"
        >
          <v-icon icon="mdi-format-list-bulleted" size="22" />
        </button>
        <button class="ui-btn ctl" :title="player.fullscreen ? 'Выйти из полного экрана (F)' : 'Полный экран (F)'" :aria-label="player.fullscreen ? 'Выйти из полного экрана' : 'Полный экран'" @click="toggleFullscreen">
          <v-icon :icon="player.fullscreen ? 'mdi-fullscreen-exit' : 'mdi-fullscreen'" size="24" />
        </button>
      </div>
    </div>

    <transition name="slide">
      <episode-list
        v-if="listOpen"
        ref="episodeList"
        :current-id="episode?.id"
        :episodes="episodes"
        :focus-on-open="listOpenedByKeyboard"
        @close="closeList"
        @select="goTo"
      />
    </transition>
  </div>
</template>

<script setup lang="ts">
import Hls from 'hls.js'
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { mediaUrl } from '@/api/http'
import type { Episode, ReleaseFull } from '@/api/types'
import EpisodeList from '@/components/player/EpisodeList.vue'
import SeekBar, { type SeekMark } from '@/components/player/SeekBar.vue'
import WindowControls from '@/components/shell/WindowControls.vue'
import TogetherRoom from '@/components/together/TogetherRoom.vue'
import { useHistoryStore } from '@/stores/history'
import { type Quality, usePlayerStore } from '@/stores/player'
import { useProgressStore } from '@/stores/progress'
import { useReleasesStore } from '@/stores/releases'
import { useSettingsStore } from '@/stores/settings'
import { palette } from '@/utils/themes'
import { type PlayState, REACTIONS, type StateMessage, type SyncReason, useWatchTogetherStore } from '@/stores/watchTogether'
import { sortEpisodes } from '@/utils/episodes'
import { formatDuration } from '@/utils/time'
import { masterPlaylist, readBandwidth, saveBandwidth } from '@/utils/hlsLevels'
import { isTv, releaseTvHooks, setTvBackHook, setTvKeyHook } from '@/utils/tv'
import { windowControls } from '@/utils/window'

const RATES = [0.5, 0.75, 1, 1.25, 1.5, 2]
const COUNTDOWN_SECONDS = 8
// если после эндинга идёт дольше, там сцена или превью, и автопропуск только перематывает к ним
const AFTER_ENDING_SECONDS = 15
const RANGE_KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']
const DOUBLE_TAP_MS = 300
// палец: тап показывает и прячет панель, двойной тап у края перематывает
const touch = window.matchMedia('(pointer: coarse)').matches

const props = defineProps<{ id: string, ordinal: string }>()

const router = useRouter()
const player = usePlayerStore()
const releases = useReleasesStore()
const progress = useProgressStore()
const history = useHistoryStore()
const { settings } = useSettingsStore()
// плеер всегда тёмный: меню плеера в светлой теме берут цвета «Ночи»
const playerTheme = computed(() => (palette(settings.theme).light ? 'night' : undefined))

const videoEl = ref<HTMLVideoElement | null>(null)
const rootEl = ref<HTMLElement | null>(null)
const release = ref<ReleaseFull | null>(null)
const loading = ref(true)
const buffering = ref(false)
const error = ref('')
const idle = ref(false)

const listOpen = ref(false)
const listOpenedByKeyboard = ref(false)
const listBtn = ref<HTMLButtonElement | null>(null)
const episodeList = ref<{ containsFocus: () => boolean } | null>(null)

const rateMenu = ref(false)
const qualityMenu = ref(false)
const chromeHover = ref(false)
const sideOpen = ref(false)
// на телефоне тап по кнопке даёт mouseenter без mouseleave: наведение там не держит панель, иначе она не спрячется
const holdUi = computed(() => (chromeHover.value && !touch) || rateMenu.value || qualityMenu.value || listOpen.value || sideOpen.value || reactMenu.value)

// после автопропуска кнопка остаётся, если вернулись назад в опенинг
const autoSkipped = ref(false)
const endingSkipped = ref(false)
const skipPinned = ref(false)
const countdown = ref<number | null>(null)

const state = reactive({ time: 0, duration: 0, buffered: 0, paused: true, volume: 1, muted: false, rate: 1 })

let hls: Hls | null = null
let idleTimer: number | undefined
let skipTimer: number | undefined
let countdownTimer: number | undefined
let clickTimer: number | undefined
let lastSaved = 0
/** качество, с которым загружен текущий поток */
let loadedQuality: Quality | null = null

const episodes = computed(() => sortEpisodes(release.value?.episodes ?? []))
const index = computed(() => episodes.value.findIndex(e => String(e.ordinal) === props.ordinal))
const episode = computed<Episode | undefined>(() => episodes.value[index.value])
const previous = computed(() => (index.value > 0 ? episodes.value[index.value - 1] : undefined))
const next = computed(() => (index.value >= 0 ? episodes.value[index.value + 1] : undefined))

const sources = computed<Partial<Record<Quality, string>>>(() => {
  const e = episode.value
  if (!e) return {}
  const list: Partial<Record<Quality, string>> = {}
  if (e.hls_480) list['480'] = e.hls_480
  if (e.hls_720) list['720'] = e.hls_720
  if (e.hls_1080) list['1080'] = e.hls_1080
  return list
})
const qualities = computed(() => (Object.keys(sources.value) as Quality[]).sort((a, b) => Number(b) - Number(a)))
const isAuto = computed(() => player.quality === 'auto')
/** Что сейчас играет hls.js (в «Авто» выбирает он сам) */
const playingQuality = ref<Quality | null>(null)
/** Качества в порядке уровней hls.js для текущей серии */
let hlsLevels: Quality[] = []
let masterUrl = ''
let bandwidthSavedAt = 0
const activeQuality = computed<Quality>(() => {
  if (player.quality !== 'auto' && sources.value[player.quality]) return player.quality
  return playingQuality.value ?? (sources.value['720'] ? '720' : qualities.value[0] ?? '1080')
})

function range (r: { start: number | null, stop: number | null } | undefined) {
  return r?.start != null && r.stop != null && r.stop > r.start ? { start: r.start, stop: r.stop } : null
}
const opening = computed(() => range(episode.value?.opening))
const ending = computed(() => range(episode.value?.ending))
const marks = computed<SeekMark[]>(() => {
  const list: SeekMark[] = []
  if (opening.value) list.push({ kind: 'opening', ...opening.value })
  if (ending.value) list.push({ kind: 'ending', ...ending.value })
  return list
})

const inOpening = computed(() => opening.value != null && state.time >= opening.value.start && state.time < opening.value.stop - 1)
const inEnding = computed(() => ending.value != null && state.time >= ending.value.start && state.time < ending.value.stop - 1)
const nearEnd = computed(() => inEnding.value || (state.duration > 0 && state.duration - state.time < 90))
const showNext = computed(() => countdown.value != null || nearEnd.value)
const showSkip = computed(() => inOpening.value && (!settings.autoSkipOpening || autoSkipped.value))

const dragAttrs = computed(() => (player.fullscreen ? {} : { 'data-tauri-drag-region': '' }))

const midLine = computed(() => {
  if (!episode.value || !release.value) return ''
  const voices = release.value.members.filter(m => m.role.value === 'voicing').map(m => m.nickname)
  return [`Серия ${episode.value.ordinal} из ${episodes.value.length}`, voices.join(', ')].filter(Boolean).join(' · ')
})

const isSilent = computed(() => state.muted || state.volume === 0)
const displayedVolume = computed(() => (isSilent.value ? 0 : state.volume))
const volumeIcon = computed(() => {
  if (isSilent.value) return 'mdi-volume-off'
  return state.volume < 0.5 ? 'mdi-volume-medium' : 'mdi-volume-high'
})

function thumbOf (item: Episode | undefined): string {
  const preview = item?.preview
  return mediaUrl(preview?.optimized?.thumbnail ?? preview?.thumbnail ?? preview?.optimized?.preview)
}

function sync (): void {
  const v = videoEl.value
  if (!v) return
  state.time = v.currentTime
  state.duration = Number.isFinite(v.duration) ? v.duration : (episode.value?.duration ?? 0)
  state.paused = v.paused
  state.volume = v.volume
  state.muted = v.muted
  state.rate = v.playbackRate
  state.buffered = v.buffered.length ? v.buffered.end(v.buffered.length - 1) : 0
}

function load (startAt: number): void {
  const video = videoEl.value
  const url = sources.value[activeQuality.value]
  loadedQuality = activeQuality.value
  if (!video) return
  if (!url) {
    error.value = 'У этой серии нет видео.'
    loading.value = false
    return
  }
  error.value = ''
  loading.value = true
  destroyHls()

  video.volume = player.volume
  video.muted = player.muted
  if (Hls.isSupported()) {
    const master = masterPlaylist(sources.value)
    masterUrl = master.url
    hlsLevels = master.levels
    const manual = player.quality === 'auto' ? -1 : hlsLevels.indexOf(player.quality)
    const estimate = readBandwidth()
    const instance = new Hls({
      maxBufferLength: 60,
      // просмотренное не держим: на ТВ с малой памятью буфер за всю серию переполняет MSE, и видео встаёт
      maxMaxBufferLength: 120,
      backBufferLength: 30,
      startPosition: startAt,
      // с прошлой оценки скорости, без неё — с 720p
      startLevel: manual >= 0 ? manual : estimate == null ? Math.max(0, hlsLevels.indexOf('720')) : undefined,
      abrEwmaDefaultEstimate: estimate ?? 2_000_000
    })
    hls = instance
    instance.on(Hls.Events.MANIFEST_PARSED, () => {
      if (manual >= 0) instance.loadLevel = manual
      onReady(video)
    })
    instance.on(Hls.Events.LEVEL_SWITCHED, (_event, data) => {
      playingQuality.value = hlsLevels[data.level] ?? null
    })
    instance.on(Hls.Events.FRAG_LOADED, () => {
      if (Date.now() - bandwidthSavedAt < 10_000) return
      bandwidthSavedAt = Date.now()
      saveBandwidth(instance.bandwidthEstimate)
    })
    hls.on(Hls.Events.ERROR, (_event, data) => {
      if (!data.fatal) return
      if (data.type === Hls.ErrorTypes.NETWORK_ERROR) hls?.startLoad()
      else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) hls?.recoverMediaError()
      else {
        error.value = 'Не удалось воспроизвести видео.'
        loading.value = false
      }
    })
    instance.loadSource(masterUrl)
    instance.attachMedia(video)
  } else {
    video.src = url
    video.currentTime = startAt
    onReady(video)
  }
}

function onReady (video: HTMLVideoElement): void {
  loading.value = false
  // открыли серию вслед за собеседником: пауза и время как у него, без своего автостарта
  const remote = pendingRemote
  pendingRemote = null
  if (remote) applyRemote(remote)
  else void video.play().catch(() => sync())
}

// «Смотреть вместе»: свои действия рассылаем, чужие применяем; эхо от применённых не отправляем
const together = useWatchTogetherStore()
const remoteNote = ref('')
const TICK_MS = 5000
// при сверке терпим больше, чем при явном действии, иначе плеер дёргается от сетевой задержки
const DRIFT_TICK = 1.5
const DRIFT_ACTION = 0.5
let pendingRemote: StateMessage | null = together.takePending(Number(props.id), props.ordinal)
let remoteUntil = 0
let remoteSeek: number | null = null
let announced = pendingRemote != null
let noteTimer: number | undefined
let tickTimer: number | undefined

function snapshot (): PlayState | null {
  const v = videoEl.value
  if (!v || loading.value || !episode.value) return null
  return { release: Number(props.id), ordinal: props.ordinal, time: v.currentTime, paused: v.paused, rate: v.playbackRate }
}

function share (reason: SyncReason): void {
  if (!together.active || Date.now() < remoteUntil) return
  const current = snapshot()
  if (!current) return
  // первое действие в серии сообщает о самой серии: собеседники переключатся на неё
  together.broadcast(current, announced ? reason : 'episode')
  announced = true
}

// новое сообщение чата всплывает над видео, пока панель закрыта
const chatToast = ref<{ name: string, text: string } | null>(null)
let chatToastTimer: number | undefined
watch(() => together.lastChat, message => {
  if (!message || sideOpen.value) return
  chatToast.value = { name: message.name, text: message.text.length > 120 ? `${message.text.slice(0, 120)}…` : message.text }
  window.clearTimeout(chatToastTimer)
  chatToastTimer = window.setTimeout(() => { chatToast.value = null }, 6000)
})
watch(sideOpen, open => { if (open) chatToast.value = null })

// «Ждём всех»: у кого-то видео подгружается дольше секунды — лидер ставит паузу у всех и продолжает, когда все
// догрузились. Догрузку меряем по readyState: пауза её не означает, а сразу после паузы буфер ещё пуст
const BUFFER_DELAY_MS = 1200
const WAIT_LIMIT_MS = 30000
const HAVE_FUTURE_DATA = 3
let bufferTimer: number | undefined
let bufferPoll: number | undefined
let waitGiveUpTimer: number | undefined
const selfWaiting = ref(false)
let autoPaused = false
let gaveUp = false

watch(buffering, value => {
  window.clearTimeout(bufferTimer)
  if (!value || !together.active) return
  bufferTimer = window.setTimeout(() => {
    const v = videoEl.value
    if (!v || !buffering.value || v.readyState >= HAVE_FUTURE_DATA) return
    if (together.isLeader) selfWaiting.value = true
    else together.setBuffering(true)
    window.clearInterval(bufferPoll)
    bufferPoll = window.setInterval(() => {
      if ((videoEl.value?.readyState ?? 0) < HAVE_FUTURE_DATA) return
      window.clearInterval(bufferPoll)
      selfWaiting.value = false
      together.setBuffering(false)
    }, 500)
  }, BUFFER_DELAY_MS)
})

const waitText = computed(() => {
  if (!together.active) return ''
  if (together.waitingFor.length) return `Ждём: ${together.waitingFor.join(', ')}`
  return selfWaiting.value && together.peers > 1 ? 'Ждём, пока догрузится у вас' : ''
})

watch(() => together.active && together.isLeader && (together.waitingFor.length > 0 || selfWaiting.value), waiting => {
  const v = videoEl.value
  if (!v) return
  window.clearTimeout(waitGiveUpTimer)
  if (waiting && !gaveUp) {
    if (!v.paused) {
      autoPaused = true
      v.pause()
    }
    // не держим всех вечно из-за одного медленного интернета
    waitGiveUpTimer = window.setTimeout(() => {
      if (!autoPaused) return
      gaveUp = true
      autoPaused = false
      showNote(`${together.waitingFor.join(', ') || 'Кто-то'} отстаёт, продолжаем`)
      void v.play().catch(() => sync())
    }, WAIT_LIMIT_MS)
  } else if (!waiting) {
    gaveUp = false
    if (autoPaused) {
      autoPaused = false
      void v.play().catch(() => sync())
    }
  }
})

// реакции всплывают в правой части экрана, место выбираем по id, чтобы у всех совпадало
function reactionLeft (id: string): string {
  let hash = 0
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return `${58 + (hash % 32)}%`
}
const reactMenu = ref(false)

function showNote (text: string): void {
  remoteNote.value = text
  window.clearTimeout(noteTimer)
  noteTimer = window.setTimeout(() => { remoteNote.value = '' }, 2500)
}

function applyRemote (message: StateMessage): void {
  const v = videoEl.value
  if (!v || loading.value) {
    pendingRemote = message
    return
  }
  announced = true
  remoteUntil = Date.now() + 800
  if (v.playbackRate !== message.rate) v.playbackRate = message.rate
  const delay = message.paused ? 0 : Math.min(1.5, Math.max(0, (Date.now() - message.sentAt) / 1000)) * message.rate
  const target = message.time + delay
  if (Math.abs(v.currentTime - target) > (message.reason === 'tick' ? DRIFT_TICK : DRIFT_ACTION)) {
    remoteSeek = target
    seekTo(target)
  }
  if (message.paused && !v.paused) v.pause()
  else if (!message.paused && v.paused) void v.play().catch(() => sync())
  // «Аня: пауза» вместо глагола: у имени неизвестен род
  const who = together.members.find(m => m.client === message.from)?.name ?? together.leaderName
  switch (message.reason) {
    case 'play': showNote(`${who}: продолжаем`); break
    case 'pause': showNote(`${who}: пауза`); break
    case 'seek': showNote(`${who}: перемотка на ${formatDuration(message.time)}`); break
    case 'rate': showNote(`${who}: скорость ${message.rate}×`); break
    case 'episode': showNote(`${who}: серия ${message.ordinal}`); break
  }
  // паузу поставил участник с правом: сверка лидера, ушедшая раньше, могла снова запустить его плеер.
  // Лидер подтверждает итог, и все сходятся к нему
  if (together.isLeader && (message.reason === 'play' || message.reason === 'pause')) {
    window.setTimeout(() => {
      const current = snapshot()
      if (current) together.broadcast(current, 'tick')
    }, 600)
  }
}

function onPlay (): void {
  sync()
  share('play')
  // после паузы панель видна; с продолжением (своим или от комнаты) снова прячем её через 3 с
  wake()
}

function onRateChange (): void {
  sync()
  share('rate')
}

function onSeeked (): void {
  const v = videoEl.value
  // перемотка по команде собеседника может закончиться позже окна remoteUntil
  if (v && remoteSeek != null && Math.abs(v.currentTime - remoteSeek) < 1) {
    remoteSeek = null
    return
  }
  share('seek')
}

function startPosition (): number {
  if (pendingRemote) return pendingRemote.time
  const e = episode.value
  if (!e || !settings.resume) return 0
  const saved = progress.get(e.id)
  if (!saved || saved.watched || saved.time < 5) return 0
  return saved.time
}

function saveProgress (): void {
  const e = episode.value
  const v = videoEl.value
  if (!e || !v || v.currentTime < 1) return
  const duration = Number.isFinite(v.duration) ? v.duration : e.duration
  progress.save(e.id, v.currentTime, duration, ending.value?.start)
  // «Продолжить просмотр» на главной: где остановились, в том числе в комнате «Вместе»
  if (release.value) history.record(release.value, e, v.currentTime, duration ?? 0, progress.get(e.id)?.watched ?? false, next.value)
  lastSaved = Date.now()
}

function onTimeUpdate (): void {
  sync()
  // пропуски и автопереход делает лидер, остальные едут за ним
  if (settings.autoSkipOpening && together.isLeader && !autoSkipped.value && inOpening.value) {
    autoSkipped.value = true
    skipOpening()
  }
  if (settings.autoSkipEnding && together.isLeader && !endingSkipped.value && inEnding.value) {
    endingSkipped.value = true
    skipEnding()
  }
  if (Date.now() - lastSaved > 10000) saveProgress()
}

function onPause (): void {
  sync()
  share('pause')
  // пауза во время подгрузки: вместо спиннера нужна большая кнопка
  buffering.value = false
  saveProgress()
  void progress.flush()
  wake()
}

function onEnded (): void {
  saveProgress()
  void progress.flush()
  if (settings.autoNext && next.value && together.isLeader) startCountdown()
  wake()
}

function startCountdown (): void {
  cancelCountdown()
  countdown.value = COUNTDOWN_SECONDS
  countdownTimer = window.setInterval(() => {
    if (countdown.value == null) return
    countdown.value -= 1
    if (countdown.value <= 0) goTo(next.value)
  }, 1000)
}

function cancelCountdown (): void {
  window.clearInterval(countdownTimer)
  countdown.value = null
}

function togglePlay (): void {
  const v = videoEl.value
  if (!v || !canControl('pause')) return
  if (v.paused) void v.play()
  else v.pause()
}

const tapSeek = ref<{ id: number, side: 'left' | 'right', seconds: number } | null>(null)
let lastTap = { time: 0, side: '' }
let tapSeekTimer: number | undefined

function onMouseMove (): void {
  // после тапа браузер шлёт эмулированный mousemove, он не должен будить панель
  if (!touch) wake()
}

function onSurfaceTap (event: MouseEvent): void {
  const width = videoEl.value?.clientWidth ?? 1
  const x = event.offsetX / width
  const side = x < 0.35 ? 'left' : x > 0.65 ? 'right' : 'center'
  const now = Date.now()
  const double = now - lastTap.time < DOUBLE_TAP_MS && side === lastTap.side && side !== 'center'
  lastTap = { time: now, side }
  window.clearTimeout(clickTimer)
  if (double || (tapSeek.value && tapSeek.value.side === side)) {
    // серия тапов у одного края копит перемотку, как в мобильных плеерах
    if (!canControl()) return
    const step = side === 'left' ? -10 : 10
    seekTo(state.time + step)
    const seconds = tapSeek.value?.side === side ? tapSeek.value.seconds + 10 : 10
    tapSeek.value = { id: now, side, seconds }
    window.clearTimeout(tapSeekTimer)
    tapSeekTimer = window.setTimeout(() => { tapSeek.value = null }, 700)
    return
  }
  clickTimer = window.setTimeout(() => {
    if (listOpen.value) closeList()
    else if (idle.value || state.paused) wake()
    else hideChrome()
  }, side === 'center' ? 0 : DOUBLE_TAP_MS)
}

function hideChrome (): void {
  window.clearTimeout(idleTimer)
  idle.value = true
}

// удержание на видео ускоряет, пока не отпустят (как на YouTube); скорость — в настройках
const HOLD_MS = 450
const holdRate = ref(0)
let holdTimer: number | undefined
let holdFrom: { x: number, y: number } | null = null
let holdPrevRate = 1
// клик после удержания не должен ставить паузу или прятать панель
let holdSwallowClick = false

function onSurfaceDown (event: PointerEvent): void {
  holdSwallowClick = false
  if (event.button !== 0 || !event.isPrimary || !settings.holdRate) return
  // палец может съехать на панель: отпускание всё равно придёт сюда
  try {
    ;(event.currentTarget as Element).setPointerCapture(event.pointerId)
  } catch {}
  holdFrom = { x: event.clientX, y: event.clientY }
  window.clearTimeout(holdTimer)
  holdTimer = window.setTimeout(startHold, HOLD_MS)
}

function onSurfaceMove (event: PointerEvent): void {
  if (holdFrom && Math.hypot(event.clientX - holdFrom.x, event.clientY - holdFrom.y) > 12) {
    window.clearTimeout(holdTimer)
    holdFrom = null
  }
}

function startHold (): void {
  const v = videoEl.value
  holdFrom = null
  if (!v || v.paused || loading.value || v.playbackRate >= settings.holdRate) return
  // в комнате скорость общая: ускоряет лидер, и все вместе с ним
  holdSwallowClick = true
  if (!canControl()) return
  holdPrevRate = v.playbackRate
  holdRate.value = settings.holdRate
  v.playbackRate = settings.holdRate
}

function endHold (): void {
  window.clearTimeout(holdTimer)
  holdFrom = null
  const rate = holdRate.value
  if (!rate) return
  holdRate.value = 0
  // скорость могли сменить за время удержания (комната, меню) — тогда не трогаем
  const v = videoEl.value
  if (v && v.playbackRate === rate) v.playbackRate = holdPrevRate
}

// долгое нажатие на телефоне открывает меню видео — оно мешает удержанию
function onSurfaceMenu (event: Event): void {
  if (touch || holdRate.value) event.preventDefault()
}

// клик откладываем, чтобы двойной (полный экран) не ставил паузу
function onSurfaceClick (event: MouseEvent): void {
  if (holdSwallowClick) {
    holdSwallowClick = false
    return
  }
  if (touch) {
    onSurfaceTap(event)
    return
  }
  if (event.detail > 1) return
  window.clearTimeout(clickTimer)
  clickTimer = window.setTimeout(() => {
    if (listOpen.value) closeList()
    else togglePlay()
  }, 220)
}

function onSurfaceDblclick (): void {
  if (touch) return
  window.clearTimeout(clickTimer)
  void toggleFullscreen()
}

/** Не лидер комнаты только смотрит (паузу — если лидер разрешил): нажатия не применяем, а подсказываем, кто управляет */
function canControl (kind: 'all' | 'pause' = 'all'): boolean {
  if (together.isLeader || (kind === 'pause' && together.canPause)) return true
  showNote(together.leaderOnline ? `Управляет ${together.leaderName}` : 'Лидер отключился, ждём его')
  return false
}

function seek (time: number): void {
  if (canControl()) seekTo(time)
}

function seekTo (time: number): void {
  if (videoEl.value) videoEl.value.currentTime = Math.max(0, Math.min(time, state.duration || time))
}

// ноль = muted, прежняя громкость остаётся для toggleMute
function setVolume (value: number): void {
  const v = videoEl.value
  if (!v) return
  const level = Math.round(Math.min(1, Math.max(0, value)) * 100) / 100
  if (level <= 0) {
    v.muted = true
    return
  }
  v.volume = level
  v.muted = false
}

function toggleMute (): void {
  const v = videoEl.value
  if (!v) return
  if (v.muted || v.volume === 0) {
    if (v.volume === 0) v.volume = player.volume > 0 ? player.volume : 1
    v.muted = false
  } else {
    v.muted = true
  }
}

function onVolumeChange (): void {
  sync()
  const v = videoEl.value
  if (!v) return
  player.muted = v.muted
  if (v.volume > 0) player.volume = Math.round(v.volume * 100) / 100
}

function setRate (rate: number): void {
  if (videoEl.value && canControl()) videoEl.value.playbackRate = rate
}

function skipOpening (): void {
  if (opening.value) seek(opening.value.stop)
}

function skipEnding (): void {
  const e = ending.value
  if (!e) return
  if (next.value && state.duration - e.stop < AFTER_ENDING_SECONDS) goTo(next.value)
  else seek(e.stop)
}

function goTo (target: Episode | undefined): void {
  if (!target || !canControl()) return
  cancelCountdown()
  saveProgress()
  void router.replace({ name: 'watch', params: { id: props.id, ordinal: target.ordinal } })
}

async function toggleFullscreen (): Promise<void> {
  player.fullscreen = !player.fullscreen
  await windowControls.setFullscreen(player.fullscreen)
}

async function leave (): Promise<void> {
  if (player.fullscreen) await toggleFullscreen()
  void router.push({ name: 'release', params: { id: props.id } })
}

function toggleList (event: MouseEvent): void {
  if (listOpen.value) {
    closeList()
    return
  }
  // detail === 0: нажали с клавиатуры, а не мышью
  listOpenedByKeyboard.value = event.detail === 0
  listOpen.value = true
}

function closeList (): void {
  const hadFocus = episodeList.value?.containsFocus() ?? false
  listOpen.value = false
  if (hadFocus) void nextTick(() => listBtn.value?.focus())
}

function wake (): void {
  idle.value = false
  window.clearTimeout(idleTimer)
  idleTimer = window.setTimeout(() => {
    if (holdUi.value) {
      wake()
      return
    }
    idle.value = !(videoEl.value?.paused ?? true)
  }, 3000)
}

watch([rateMenu, qualityMenu], ([rate, quality]) => {
  if (!rate && !quality) wake()
})

// отметка «просмотрено» должна появиться сразу с началом эндинга, а не через 10 с
watch(inEnding, value => {
  if (value) saveProgress()
})

watch(inOpening, value => {
  window.clearTimeout(skipTimer)
  skipPinned.value = value
  if (value) skipTimer = window.setTimeout(() => { skipPinned.value = false }, 8000)
})

function onAnyKey (): void {
  wake()
}

function onKey (event: KeyboardEvent): void {
  const v = videoEl.value
  if (!v || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return
  const target = event.target instanceof HTMLElement ? event.target : null
  if (target) {
    if (target.isContentEditable || target.matches('input:not([type=range]), textarea, select')) return
    if (target.matches('input[type=range]') && RANGE_KEYS.includes(event.key)) return
  }
  // на кнопке, выбранной с клавиатуры, пробел должен нажимать её, а не ставить паузу
  const keyboardButton = !!target?.closest('button, a[href], [role=button]') && !!target?.matches(':focus-visible')

  switch (event.code) {
    case 'Space':
      if (keyboardButton) return
      event.preventDefault()
      togglePlay()
      break
    case 'KeyK':
      togglePlay()
      break
    case 'KeyF':
      void toggleFullscreen()
      break
    case 'Escape':
      // открытое меню закроет сам Vuetify
      if (rateMenu.value || qualityMenu.value) break
      if (countdown.value != null) cancelCountdown()
      else if (listOpen.value) closeList()
      else if (player.fullscreen) void toggleFullscreen()
      break
    case 'ArrowRight':
      event.preventDefault()
      seek(v.currentTime + 5)
      break
    case 'ArrowLeft':
      event.preventDefault()
      seek(v.currentTime - 5)
      break
    case 'KeyL':
      seek(v.currentTime + 10)
      break
    case 'KeyJ':
      seek(v.currentTime - 10)
      break
    case 'ArrowUp':
      event.preventDefault()
      setVolume(displayedVolume.value + 0.05)
      break
    case 'ArrowDown':
      event.preventDefault()
      setVolume(displayedVolume.value - 0.05)
      break
    case 'KeyM':
      toggleMute()
      break
    case 'KeyN':
      goTo(next.value)
      break
    case 'KeyS':
      if (inOpening.value) skipOpening()
      break
  }
}

/**
 * Пульт ТВ. Панель скрыта (или фокуса в ней нет): OK — пауза, ←/→ — 10 с, ↑/↓ — показать панель и встать
 * на «Пропустить опенинг» или паузу. Панель открыта и фокус в ней — стрелки ходят по кнопкам (utils/tv.ts).
 */
function onTvKey (event: KeyboardEvent): boolean {
  const v = videoEl.value
  if (!v) return false
  switch (event.key) {
    case 'MediaPlayPause':
      togglePlay()
      wake()
      return true
    case 'MediaPlay':
      if (v.paused) togglePlay()
      wake()
      return true
    case 'MediaPause':
    case 'MediaStop':
      if (!v.paused) togglePlay()
      wake()
      return true
    case 'MediaFastForward':
      seek(v.currentTime + 30)
      wake()
      return true
    case 'MediaRewind':
      seek(v.currentTime - 30)
      wake()
      return true
    case 'MediaTrackNext':
      goTo(next.value)
      return true
    case 'MediaTrackPrevious':
      goTo(previous.value)
      return true
  }
  const active = document.activeElement
  const focused = active instanceof HTMLElement && active !== document.body && !!rootEl.value?.contains(active)
  // «Пропустить опенинг» и «Следующая серия» видны и при скрытой панели
  if (focused && (!idle.value || active.closest('.floating'))) {
    wake()
    return false
  }
  switch (event.key) {
    case 'Enter':
    case ' ':
      togglePlay()
      wake()
      return true
    case 'ArrowLeft':
      seek(v.currentTime - 10)
      wake()
      return true
    case 'ArrowRight':
      seek(v.currentTime + 10)
      wake()
      return true
    case 'ArrowUp':
    case 'ArrowDown': {
      wake()
      void nextTick(() => {
        const target = rootEl.value?.querySelector<HTMLElement>('.floating button') ?? rootEl.value?.querySelector<HTMLElement>('.ctl--play')
        target?.focus()
      })
      return true
    }
  }
  return false
}

/** «Назад» на пульте: закрыть список и панели, спрятать панель управления, и только потом уйти из плеера */
function onTvBack (): boolean {
  if (countdown.value != null) {
    cancelCountdown()
    return true
  }
  if (listOpen.value) {
    closeList()
    return true
  }
  if (sideOpen.value) {
    sideOpen.value = false
    return true
  }
  if (!idle.value && document.activeElement !== document.body && rootEl.value?.contains(document.activeElement)) {
    ;(document.activeElement as HTMLElement).blur()
    hideChrome()
    return true
  }
  return false
}

function destroyHls (): void {
  hls?.destroy()
  hls = null
  if (masterUrl) URL.revokeObjectURL(masterUrl)
  masterUrl = ''
  hlsLevels = []
  playingQuality.value = null
}

// смена качества: в hls.js — уровень со следующего сегмента, без перезагрузки; без MSE — перезагрузка с места
watch(() => player.quality, value => {
  if (hls && hlsLevels.length) {
    hls.nextLevel = value === 'auto' ? -1 : hlsLevels.indexOf(value)
    return
  }
  if (loadedQuality && activeQuality.value !== loadedQuality) load(videoEl.value?.currentTime ?? 0)
})

let detachTogether: (() => void) | undefined

onMounted(async () => {
  window.addEventListener('keydown', onAnyKey, true)
  window.addEventListener('keydown', onKey)
  // ушли из окна с зажатым экраном — отпускания не будет
  window.addEventListener('blur', endHold)
  if (isTv) {
    setTvKeyHook(onTvKey)
    setTvBackHook(onTvBack)
  }
  wake()
  detachTogether = together.attach({
    current: () => ({ release: Number(props.id), ordinal: props.ordinal }),
    snapshot,
    apply: applyRemote
  })
  // открыли серию сами, а лидер в комнате другой: спрашиваем, где он, и переходим туда
  if (together.active && !together.isLeader && !pendingRemote) together.requestState()
  // ведущий раз в несколько секунд сообщает время, остальные подтягиваются, если разошлись
  tickTimer = window.setInterval(() => {
    if (together.active && together.isLeader && !state.paused) share('tick')
  }, TICK_MS)
  try {
    release.value = await releases.load(props.id)
    // в карточке из кэша может не быть новой серии, например при переходе из уведомления
    if (!episode.value) release.value = await releases.load(props.id, true)
    if (!episode.value) {
      error.value = 'Серия не найдена.'
      loading.value = false
      return
    }
    load(startPosition())
    together.setActivity({ release: Number(props.id), ordinal: props.ordinal, title: release.value.name.main })
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
    loading.value = false
  }
})

onBeforeUnmount(() => {
  saveProgress()
  void progress.flush()
  // при переходе на другую серию полный экран не снимаем
  if (player.fullscreen && router.currentRoute.value.name !== 'watch') void toggleFullscreen()
  window.removeEventListener('keydown', onAnyKey, true)
  window.removeEventListener('keydown', onKey)
  window.removeEventListener('blur', endHold)
  window.clearTimeout(holdTimer)
  if (isTv) releaseTvHooks(onTvKey, onTvBack)
  window.clearTimeout(idleTimer)
  window.clearTimeout(skipTimer)
  window.clearTimeout(clickTimer)
  window.clearTimeout(tapSeekTimer)
  window.clearTimeout(noteTimer)
  window.clearTimeout(chatToastTimer)
  window.clearTimeout(bufferTimer)
  window.clearTimeout(waitGiveUpTimer)
  window.clearInterval(bufferPoll)
  together.setBuffering(false)
  window.clearInterval(tickTimer)
  window.clearInterval(countdownTimer)
  detachTogether?.()
  // следующая серия сама сообщит о себе; ушли из плеера совсем — для друзей больше ничего не смотрим
  if (router.currentRoute.value.name !== 'watch') together.setActivity(null)
  destroyHls()
})
</script>

<style scoped>
.watch {
  position: relative;
  width: 100%;
  height: 100%;
  background: #000;
  overflow: hidden;
}

.video {
  width: 100%;
  height: 100%;
  display: block;
  background: #000;
  /* долгое нажатие — ускорение, а не выделение и меню iOS */
  -webkit-touch-callout: none;
  user-select: none;
}

.shade {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background:
    linear-gradient(180deg, rgba(0, 0, 0, 0.66) 0, rgba(0, 0, 0, 0) 160px),
    linear-gradient(0deg, rgba(0, 0, 0, 0.72) 0, rgba(0, 0, 0, 0) 300px);
  transition: opacity 0.3s;
}

.chrome {
  transition: opacity 0.3s;
}

.watch--idle {
  cursor: none;
}

.watch--idle .chrome,
.watch--idle .shade,
.watch--idle .skip:not(.skip--pinned) {
  opacity: 0;
  pointer-events: none;
}

.watch--idle .chrome:has(:focus-visible) {
  opacity: 1;
  pointer-events: auto;
}

.top {
  position: absolute;
  left: 0;
  right: 0;
  top: 0;
  height: var(--bar-height);
  display: flex;
  align-items: center;
  gap: 8px;
  padding-left: 16px;
}

.glass-btn {
  width: 36px;
  height: 36px;
  flex: none;
  display: grid;
  place-items: center;
  border-radius: 10px;
  background: var(--glass);
  border: 1px solid var(--glass-line);
  color: var(--text);
}

.glass-btn:hover {
  background: rgba(var(--surface-3-rgb), 0.85);
}

.together-btn {
  width: auto;
  min-width: 36px;
  display: flex;
  gap: 4px;
  padding: 0 8px;
  margin-right: 8px;
}

.together-btn--on {
  border-color: rgba(var(--accent-rgb), 0.55);
  color: var(--accent);
}

.together-count {
  font-size: 13px;
  font-weight: 700;
}

.reaction-picker {
  display: flex;
  gap: 2px;
  padding: 6px;
  border-radius: 14px;
  background: rgba(14, 16, 22, 0.94);
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.12), 0 12px 32px rgba(0, 0, 0, 0.5);
}

.reaction-btn {
  width: 40px;
  height: 40px;
  border-radius: 10px;
  font-size: 22px;
  line-height: 40px;
}

.reaction-btn:hover,
.reaction-btn:focus-visible {
  background: rgba(255, 255, 255, 0.1);
  outline: none;
}

.reactions {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
}

.reaction {
  position: absolute;
  bottom: 150px;
  display: flex;
  flex-direction: column;
  align-items: center;
  animation: reaction-rise 3s ease-out forwards;
}

.reaction-emoji {
  font-size: 40px;
  line-height: 1;
  filter: drop-shadow(0 2px 8px rgba(0, 0, 0, 0.5));
}

.reaction-name {
  margin-top: 2px;
  padding: 1px 6px;
  border-radius: 6px;
  background: rgba(0, 0, 0, 0.5);
  font-size: 11px;
  font-weight: 600;
}

@keyframes reaction-rise {
  0% { opacity: 0; transform: translateY(20px) scale(0.6); }
  12% { opacity: 1; transform: translateY(0) scale(1.1); }
  20% { transform: translateY(-10px) scale(1); }
  80% { opacity: 1; }
  100% { opacity: 0; transform: translateY(-220px) scale(1); }
}

@media (prefers-reduced-motion: reduce) {
  .reaction {
    animation: reaction-fade 3s linear forwards;
  }

  @keyframes reaction-fade {
    0%, 80% { opacity: 1; }
    100% { opacity: 0; }
  }
}

.together-btn--unread {
  border-color: rgba(255, 181, 71, 0.6);
  color: var(--warm);
}

.together-side {
  position: absolute;
  top: calc(var(--bar-height) + 8px);
  left: max(16px, var(--safe-left));
  bottom: 140px;
  z-index: 5;
  width: min(340px, calc(100% - 32px));
  display: flex;
  flex-direction: column;
  padding: 14px 16px 16px;
  border-radius: 16px;
  background: rgba(14, 16, 22, 0.86);
  backdrop-filter: blur(24px) saturate(1.4);
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.12), 0 16px 48px rgba(0, 0, 0, 0.5);
}

.side-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
  font-size: 15px;
}

.side-close {
  width: 32px;
  height: 32px;
  display: grid;
  place-items: center;
  border-radius: 8px;
  color: var(--text-2);
}

.side-close:hover {
  background: rgba(255, 255, 255, 0.08);
  color: var(--text);
}

.side-enter-active,
.side-leave-active {
  transition: opacity 0.2s, transform 0.2s;
}

.side-enter-from,
.side-leave-to {
  opacity: 0;
  transform: translateX(-16px);
}

.chat-toast {
  position: absolute;
  left: max(16px, var(--safe-left));
  bottom: 150px;
  z-index: 4;
  max-width: min(420px, calc(100% - 32px));
  padding: 10px 14px;
  border-radius: 12px;
  background: rgba(14, 16, 22, 0.82);
  backdrop-filter: blur(16px);
  box-shadow: inset 0 0 0 1px var(--glass-line);
  color: var(--text);
  font-size: 14px;
  line-height: 19px;
  text-align: left;
  overflow-wrap: anywhere;
}

.chat-toast b {
  margin-right: 4px;
  color: var(--accent);
}

@media (max-width: 760px), (max-height: 500px) {
  .together-side {
    top: calc(var(--safe-top) + 8px);
    left: max(8px, var(--safe-left));
    bottom: 110px;
    width: min(340px, calc(100% - 16px));
  }

  .chat-toast {
    left: max(8px, var(--safe-left));
    bottom: 120px;
  }
}

/* телефон боком: панель низкая, комната и чат встают в две колонки (TogetherRoom), ей нужна ширина */
@media (max-height: 500px) and (orientation: landscape) {
  .together-side {
    width: min(640px, calc(100% - 16px - var(--safe-left) - var(--safe-right)));
    padding: 10px 12px 12px;
  }

  .side-head {
    margin-bottom: 6px;
  }
}

.remote-note {
  display: flex;
  align-items: center;
  gap: 8px;
  position: absolute;
  left: 50%;
  top: calc(var(--bar-height) + 12px);
  transform: translateX(-50%);
  padding: 8px 14px;
  border-radius: 12px;
  background: rgba(14, 16, 22, 0.78);
  backdrop-filter: blur(16px);
  box-shadow: inset 0 0 0 1px var(--glass-line);
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
  pointer-events: none;
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.25s;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

.titles {
  display: flex;
  flex-direction: column;
  min-width: 0;
  margin-left: 8px;
}

.titles b {
  font-size: 15px;
  font-weight: 600;
}

.titles span {
  font-size: 13px;
  color: var(--text-2);
}

.drag {
  flex: 1;
  align-self: stretch;
}

.big-play {
  position: absolute;
  left: 50%;
  top: 46%;
  width: 88px;
  height: 88px;
  margin: -44px 0 0 -44px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: var(--glass);
  backdrop-filter: blur(20px);
  box-shadow: inset 0 0 0 1px var(--glass-line), 0 4px 24px rgba(0, 0, 0, 0.35);
  color: #fff;
  transition: transform 0.15s, background-color 0.15s;
}

.big-play:hover {
  transform: scale(1.06);
  background: rgba(var(--surface-3-rgb), 0.85);
}

.center {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
}

.error {
  max-width: 480px;
}

.floating {
  position: absolute;
  right: 24px;
  bottom: 140px;
  display: flex;
  justify-content: flex-end;
  transition: right 0.2s;
}

.watch--list .floating {
  right: calc(24px + 360px + 16px);
}

kbd {
  margin-left: 6px;
  padding: 0 4px;
  border: 1px solid rgba(255, 255, 255, 0.3);
  border-radius: 5px;
  font: inherit;
  font-size: 11px;
  line-height: 16px;
}

.skip {
  display: inline-flex;
  align-items: center;
  height: 44px;
  padding: 0 18px;
  border-radius: 12px;
  background: var(--accent);
  color: var(--accent-ink);
  font-size: 15px;
  font-weight: 600;
  transition: opacity 0.3s;
}

.skip kbd {
  border-color: rgba(4, 39, 43, 0.4);
}

.next-card {
  position: relative;
  width: 360px;
  overflow: hidden;
  border-radius: 16px;
  background: rgba(14, 16, 22, 0.56);
  backdrop-filter: blur(24px) saturate(1.4);
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.12);
}

.next-card:hover {
  box-shadow: inset 0 0 0 1px rgba(var(--accent-rgb), 0.6);
}

.next-main {
  width: 100%;
  display: flex;
  gap: 12px;
  padding: 12px;
  text-align: left;
}

.next-thumb {
  position: relative;
  width: 128px;
  height: 72px;
  flex: none;
  display: grid;
  place-items: center;
  overflow: hidden;
  border-radius: 8px;
  background: var(--surface-2);
}

.next-thumb img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.next-thumb::after {
  content: '';
  position: absolute;
  inset: 0;
  background: rgba(0, 0, 0, 0.25);
}

.next-thumb .v-icon {
  position: relative;
  z-index: 1;
}

.next-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.next-label {
  font-size: 12px;
  color: var(--text-3);
}

.next-name {
  margin-top: 4px;
  font-size: 14px;
  font-weight: 600;
  line-height: 20px;
}

.countdown {
  position: absolute;
  left: 0;
  bottom: 0;
  height: 3px;
  width: 100%;
  background: var(--accent);
  transform-origin: left;
  animation: countdown var(--seconds) linear forwards;
}

@keyframes countdown {
  from { transform: scaleX(1); }
  to { transform: scaleX(0); }
}

.cancel {
  position: absolute;
  right: 12px;
  bottom: 12px;
  height: 28px;
  padding: 0 10px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.12);
  color: var(--text);
  font-size: 13px;
  font-weight: 600;
}

.cancel:hover {
  background: rgba(255, 255, 255, 0.2);
}

.panel {
  position: absolute;
  left: 24px;
  right: 24px;
  bottom: 24px;
  padding: 20px 16px 12px;
  border-radius: 20px;
  background: rgba(14, 16, 22, 0.5);
  backdrop-filter: blur(28px) saturate(1.5);
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.12), 0 16px 48px rgba(0, 0, 0, 0.4);
}

.panel :deep(.seek) {
  margin: 0 8px 8px;
}

.controls {
  display: flex;
  align-items: center;
  gap: 4px;
  height: 40px;
}

.ctl {
  width: 40px;
  height: 40px;
  flex: none;
  display: grid;
  place-items: center;
  border-radius: 10px;
  color: var(--text);
}

.ctl:hover:not(:disabled),
.text-ctl:hover {
  background: rgba(255, 255, 255, 0.1);
}

.ctl:disabled {
  opacity: 0.35;
  cursor: default;
}

.ctl--on {
  background: var(--accent-soft);
  color: var(--accent);
}

.text-ctl {
  height: 40px;
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 0 12px;
  border-radius: 10px;
  color: var(--text);
  font-size: 14px;
  font-weight: 600;
  white-space: nowrap;
}

.text-ctl .v-icon {
  color: var(--text-2);
}

.auto-tag {
  margin-left: -4px;
  padding: 0 4px;
  border-radius: 4px;
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 10px;
  line-height: 16px;
}

.ctl:focus-visible,
.text-ctl:focus-visible,
.glass-btn:focus-visible,
.big-play:focus-visible,
.skip:focus-visible,
.next-main:focus-visible,
.cancel:focus-visible,
.volume:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.volume {
  width: 80px;
  height: 16px;
  flex: none;
  margin: 0 8px 0 4px;
  background: transparent;
  cursor: pointer;
  appearance: none;
}

.volume::-webkit-slider-runnable-track {
  height: 4px;
  border-radius: 2px;
  background: linear-gradient(90deg, var(--text) var(--level), rgba(255, 255, 255, 0.2) var(--level));
}

.volume::-webkit-slider-thumb {
  width: 12px;
  height: 12px;
  margin-top: -4px;
  border-radius: 50%;
  background: #fff;
  appearance: none;
}

.time {
  margin-left: 8px;
  flex: none;
  font-size: 14px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.time span {
  color: var(--text-3);
}

.mid {
  flex: 1;
  min-width: 0;
  padding: 0 12px;
  text-align: center;
  font-size: 13px;
  color: var(--text-3);
}

@media (max-width: 1100px) {
  .mid {
    visibility: hidden;
  }
}

.touch-row {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  display: flex;
  align-items: center;
  gap: 32px;
}

.touch-btn {
  width: 56px;
  height: 56px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: rgba(14, 16, 22, 0.45);
  color: #fff;
}

.touch-btn--main {
  width: 76px;
  height: 76px;
  background: var(--glass);
  box-shadow: inset 0 0 0 1px var(--glass-line);
}

.tap-seek {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 16px 20px;
  border-radius: 16px;
  background: rgba(14, 16, 22, 0.55);
  font-size: 14px;
  font-weight: 600;
  pointer-events: none;
}

.hold-rate {
  position: absolute;
  top: calc(var(--safe-top, 0px) + 72px);
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 6px 14px;
  border-radius: 999px;
  background: rgba(14, 16, 22, 0.55);
  font-size: 15px;
  font-weight: 600;
  pointer-events: none;
}

.tap-seek--left {
  left: 10%;
}

.tap-seek--right {
  right: 10%;
}

/* на телефоне громкость кнопками телефона, перемотка на ±10 в центре экрана */
@media (pointer: coarse) {
  .ctl--desk,
  .ctl--play,
  .volume,
  kbd {
    display: none;
  }
}

@media (max-width: 760px), (max-height: 500px) {
  .top {
    padding-top: var(--safe-top);
  }

  .panel {
    left: max(8px, var(--safe-left));
    right: max(8px, var(--safe-right));
    bottom: max(8px, var(--safe-bottom));
    padding: 14px 8px 6px;
    border-radius: 16px;
  }

  .ctl {
    width: 36px;
  }

  .text-ctl {
    padding: 0 6px;
  }

  .text-ctl .v-icon {
    display: none;
  }

  .floating {
    right: 12px;
    bottom: 110px;
  }

  .watch--list .floating {
    right: 12px;
  }
}

.slide-enter-active,
.slide-leave-active {
  transition: opacity 0.2s, transform 0.2s;
}

.slide-enter-from,
.slide-leave-to {
  opacity: 0;
  transform: translateX(16px);
}
</style>

<!-- меню рисуются в оверлее Vuetify вне плеера, поэтому без scoped -->
<style>
.glass-menu.v-list {
  background: rgba(14, 16, 22, 0.92) !important;
  backdrop-filter: blur(20px);
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.12);
  border-radius: 12px !important;
}
</style>
