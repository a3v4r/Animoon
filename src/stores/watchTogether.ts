import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import router from '@/router'

/**
 * Ретранслятор «Смотреть вместе» (server/watch-together, Yandex Cloud). Видео каждый грузит сам,
 * через сервер ходят только команды плеера. Пустой адрес — функция скрыта.
 */
export const WATCH_SERVER: string = import.meta.env.VITE_WATCH_SERVER ??
  'wss://d5dabu1673ocj6lvqlks.yl4tuxdu.apigw.yandexcloud.net/ws'

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const RETRY_DELAYS = [1000, 2000, 5000, 10000]
// шлюз закрывает соединение после 10 минут тишины, на паузе команд нет
const PING_MS = 4 * 60 * 1000

export type SyncReason = 'play' | 'pause' | 'seek' | 'rate' | 'episode' | 'tick' | 'hello'

export interface PlayState {
  release: number
  ordinal: string
  time: number
  paused: boolean
  rate: number
}

export interface StateMessage extends PlayState {
  t: 'state'
  reason: SyncReason
  sentAt: number
}

type Incoming =
  | StateMessage
  | { t: 'hello' }
  | { t: 'joined', room: string, peers: number }
  | { t: 'peers', n: number }
  | { t: 'ack', peers: number }
  | { t: 'error', code: string }
  | { t: 'pong' | 'left' }

export type WatchStatus = 'idle' | 'connecting' | 'connected' | 'reconnecting'

interface PlayerHandle {
  /** серия, открытая в плеере */
  current: () => { release: number, ordinal: string }
  /** состояние для отправки собеседникам */
  snapshot: () => PlayState | null
  apply: (message: StateMessage) => void
}

function randomRoom (): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6))
  return Array.from(bytes, b => ROOM_ALPHABET[b % ROOM_ALPHABET.length]).join('')
}

export function normalizeRoom (code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)
}

export const useWatchTogetherStore = defineStore('watchTogether', () => {
  const enabled = WATCH_SERVER !== ''
  const room = ref<string | null>(null)
  const status = ref<WatchStatus>('idle')
  const peers = ref(0)
  const error = ref('')
  /** кто последним нажал play/pause/перемотку, тот и ведущий: только он шлёт сверку времени */
  const leader = ref(false)
  const player = shallowRef<PlayerHandle | null>(null)

  let pending: StateMessage | null = null
  let socket: WebSocket | null = null
  let attempt = 0
  let retryTimer: number | undefined
  let pingTimer: number | undefined

  const active = computed(() => room.value != null)
  const others = computed(() => Math.max(0, peers.value - 1))

  function send (message: object): void {
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message))
  }

  function onMessage (raw: string): void {
    let message: Incoming
    try {
      message = JSON.parse(raw) as Incoming
    } catch {
      return
    }
    switch (message.t) {
      case 'joined':
        status.value = 'connected'
        peers.value = message.peers
        attempt = 0
        error.value = ''
        // новичок спрашивает, что сейчас смотрят
        send({ t: 'hello' })
        break
      case 'peers':
      case 'ack':
        peers.value = message.t === 'peers' ? message.n : message.peers
        break
      case 'error':
        error.value = message.code === 'full' ? 'В комнате уже 8 человек' : 'Ошибка комнаты'
        if (message.code === 'full' || message.code === 'bad-room') leave()
        break
      case 'hello': {
        const state = player.value?.snapshot()
        if (state) send({ t: 'state', reason: 'hello', sentAt: Date.now(), ...state })
        break
      }
      case 'state':
        receiveState(message)
        break
    }
  }

  function receiveState (message: StateMessage): void {
    if (message.reason !== 'tick' && message.reason !== 'hello') leader.value = false
    const handle = player.value
    const current = handle?.current()
    if (handle && current && current.release === message.release && current.ordinal === message.ordinal) {
      handle.apply(message)
      return
    }
    // плеер не открыт или в нём другая серия: идём туда, куда переключился собеседник
    if (handle || (!message.paused && message.reason !== 'tick')) {
      pending = message
      const target = { name: 'watch', params: { id: String(message.release), ordinal: message.ordinal } }
      void (handle ? router.replace(target) : router.push(target))
    }
  }

  /** Состояние, ради которого открыли серию; плеер начнёт с него, а не с сохранённой позиции */
  function takePending (release: number, ordinal: string): StateMessage | null {
    const message = pending
    pending = null
    return message && message.release === release && message.ordinal === ordinal ? message : null
  }

  function connect (): void {
    if (!enabled || !room.value) return
    window.clearTimeout(retryTimer)
    status.value = attempt === 0 ? 'connecting' : 'reconnecting'
    const ws = new WebSocket(WATCH_SERVER)
    socket = ws
    ws.onopen = () => {
      if (socket !== ws) return
      send({ t: 'join', room: room.value })
      window.clearInterval(pingTimer)
      pingTimer = window.setInterval(() => send({ t: 'ping' }), PING_MS)
    }
    ws.onmessage = event => {
      if (socket === ws && typeof event.data === 'string') onMessage(event.data)
    }
    // шлюз сам рвёт соединение раз в час и после тишины, поэтому переподключаемся молча
    ws.onclose = () => {
      if (socket !== ws) return
      socket = null
      window.clearInterval(pingTimer)
      if (!room.value) return
      status.value = 'reconnecting'
      const delay = RETRY_DELAYS[Math.min(attempt, RETRY_DELAYS.length - 1)]
      attempt++
      retryTimer = window.setTimeout(connect, delay)
    }
  }

  function start (code: string): void {
    leave()
    room.value = code
    attempt = 0
    error.value = ''
    connect()
  }

  function create (): string {
    const code = randomRoom()
    leader.value = true
    start(code)
    return code
  }

  function join (code: string): boolean {
    const normalized = normalizeRoom(code)
    if (normalized.length !== 6) {
      error.value = 'Код комнаты — 6 символов'
      return false
    }
    leader.value = false
    start(normalized)
    return true
  }

  function leave (): void {
    window.clearTimeout(retryTimer)
    window.clearInterval(pingTimer)
    const ws = socket
    socket = null
    if (ws) {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ t: 'leave' }))
      ws.close()
    }
    room.value = null
    status.value = 'idle'
    peers.value = 0
    leader.value = false
  }

  /** Плеер сообщает о действии пользователя: play, pause, перемотка, скорость, смена серии */
  function broadcast (state: PlayState, reason: SyncReason): void {
    if (!active.value) return
    if (reason !== 'tick' && reason !== 'hello') leader.value = true
    send({ t: 'state', reason, sentAt: Date.now(), ...state })
  }

  function attach (handle: PlayerHandle): () => void {
    player.value = handle
    return () => {
      if (player.value === handle) player.value = null
    }
  }

  return {
    enabled, room, status, peers, others, error, leader, active,
    create, join, leave, broadcast, attach, takePending
  }
})
