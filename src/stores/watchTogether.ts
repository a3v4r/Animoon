import { defineStore } from 'pinia'
import { computed, ref, shallowRef, watch } from 'vue'
import router from '@/router'
import { useAccountStore } from '@/stores/account'

/**
 * Ретранслятор «Смотреть вместе» (server/watch-together, Yandex Cloud). Видео каждый грузит сам,
 * через сервер ходят команды плеера и чат. Управляет только лидер комнаты. Пустой адрес — функция скрыта.
 */
export const WATCH_SERVER: string = import.meta.env.VITE_WATCH_SERVER ??
  'wss://d5dabu1673ocj6lvqlks.yl4tuxdu.apigw.yandexcloud.net/ws'

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const RETRY_DELAYS = [1000, 2000, 5000, 10000]
// шлюз закрывает соединение после 10 минут тишины, на паузе команд нет
const PING_MS = 4 * 60 * 1000
// столько сервер держит роль за пропавшим лидером; потом напоминаем о себе, чтобы роль перешла
const LEADER_GRACE_MS = 31000
const CLIENT_KEY = 'together.client'
const NAME_KEY = 'together.name'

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

export interface Member { client: string, name: string }
export interface ChatMessage { id: string, client: string, name: string, text: string, at: number }

interface Roster { leader: string | null, members: Member[] }

type Incoming =
  | StateMessage
  | ({ t: 'joined', room: string, you: string, chat: ChatMessage[] } & Roster)
  | ({ t: 'members' } & Roster)
  | { t: 'hello', from: string }
  | { t: 'chat', message: ChatMessage }
  | { t: 'ack', peers: number }
  | { t: 'error', code: string }
  | { t: 'pong' | 'left' }

export type WatchStatus = 'idle' | 'connecting' | 'connected' | 'reconnecting'

interface PlayerHandle {
  /** серия, открытая в плеере */
  current: () => { release: number, ordinal: string }
  /** состояние для отправки участникам */
  snapshot: () => PlayState | null
  apply: (message: StateMessage) => void
}

function randomRoom (): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6))
  return Array.from(bytes, b => ROOM_ALPHABET[b % ROOM_ALPHABET.length]).join('')
}

function clientId (): string {
  let id = localStorage.getItem(CLIENT_KEY)
  if (!id || !/^[a-z0-9-]{8,40}$/.test(id)) {
    id = typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('')
    localStorage.setItem(CLIENT_KEY, id)
  }
  return id
}

export function normalizeRoom (code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)
}

export const useWatchTogetherStore = defineStore('watchTogether', () => {
  const account = useAccountStore()
  const enabled = WATCH_SERVER !== ''
  const me = clientId()
  const room = ref<string | null>(null)
  const status = ref<WatchStatus>('idle')
  const members = ref<Member[]>([])
  const leader = ref<string | null>(null)
  const chat = ref<ChatMessage[]>([])
  const unread = ref(0)
  /** чат открыт на экране: новые сообщения сразу прочитаны */
  const chatVisible = ref(0)
  const error = ref('')
  /** последнее состояние лидера: что сейчас смотрит комната */
  const roomState = ref<StateMessage | null>(null)
  const name = ref(localStorage.getItem(NAME_KEY) ?? '')
  const player = shallowRef<PlayerHandle | null>(null)
  const lastChat = ref<ChatMessage | null>(null)

  let pending: StateMessage | null = null
  let socket: WebSocket | null = null
  let attempt = 0
  let retryTimer: number | undefined
  let pingTimer: number | undefined
  let graceTimer: number | undefined

  const active = computed(() => room.value != null)
  const isLeader = computed(() => !active.value || leader.value === me)
  const leaderName = computed(() => members.value.find(m => m.client === leader.value)?.name ?? 'лидер')
  const leaderOnline = computed(() => members.value.some(m => m.client === leader.value))
  const peers = computed(() => members.value.length)
  const displayName = computed(() => name.value.trim() || account.profile?.nickname || account.profile?.login || `Зритель ${me.slice(0, 4).toUpperCase()}`)

  watch(name, value => localStorage.setItem(NAME_KEY, value))

  function send (message: object): void {
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message))
  }

  function applyRoster (roster: Roster): void {
    members.value = roster.members
    leader.value = roster.leader
    window.clearTimeout(graceTimer)
    // лидер пропал: сервер ждёт его 30 с, затем отдаст роль, но только когда кто-то напишет
    if (roster.leader && !roster.members.some(m => m.client === roster.leader)) {
      graceTimer = window.setTimeout(() => send({ t: 'hello' }), LEADER_GRACE_MS)
    }
  }

  function addChat (message: ChatMessage): void {
    if (chat.value.some(m => m.id === message.id)) return
    chat.value = [...chat.value, message].slice(-100)
    if (message.client !== me) {
      lastChat.value = message
      if (!chatVisible.value) unread.value++
    }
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
        attempt = 0
        error.value = ''
        applyRoster(message)
        chat.value = message.chat
        // новичок спрашивает лидера, что сейчас смотрят
        if (message.leader !== me) send({ t: 'hello' })
        break
      case 'members':
        applyRoster(message)
        break
      case 'chat':
        addChat(message.message)
        break
      case 'error':
        if (message.code === 'full') error.value = 'В комнате уже 8 человек'
        else if (message.code === 'not-leader') break
        else error.value = 'Ошибка комнаты'
        if (message.code === 'full' || message.code === 'bad-room') leave()
        break
      case 'hello': {
        const state = player.value?.snapshot()
        if (state && isLeader.value) send({ t: 'state', reason: 'hello', sentAt: Date.now(), ...state })
        break
      }
      case 'state':
        receiveState(message)
        break
    }
  }

  function receiveState (message: StateMessage): void {
    roomState.value = message
    const handle = player.value
    const current = handle?.current()
    if (handle && current && current.release === message.release && current.ordinal === message.ordinal) {
      handle.apply(message)
      return
    }
    // плеер не открыт или в нём другая серия: идём туда, где лидер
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
      send({ t: 'join', room: room.value, client: me, name: displayName.value })
      window.clearInterval(pingTimer)
      pingTimer = window.setInterval(() => send({ t: 'ping' }), PING_MS)
    }
    ws.onmessage = event => {
      if (socket === ws && typeof event.data === 'string') onMessage(event.data)
    }
    // шлюз сам рвёт соединение раз в час и после тишины, поэтому переподключаемся молча; роль лидера сохранится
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
    start(code)
    return code
  }

  function join (code: string): boolean {
    const normalized = normalizeRoom(code)
    if (normalized.length !== 6) {
      error.value = 'Код комнаты — 6 символов'
      return false
    }
    start(normalized)
    return true
  }

  function leave (): void {
    window.clearTimeout(retryTimer)
    window.clearTimeout(graceTimer)
    window.clearInterval(pingTimer)
    const ws = socket
    socket = null
    if (ws) {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ t: 'leave' }))
      ws.close()
    }
    room.value = null
    status.value = 'idle'
    members.value = []
    leader.value = null
    chat.value = []
    unread.value = 0
    roomState.value = null
    lastChat.value = null
  }

  /** Действие лидера в плеере: play, pause, перемотка, скорость, смена серии, сверка времени */
  function broadcast (state: PlayState, reason: SyncReason): void {
    if (!active.value || !isLeader.value) return
    send({ t: 'state', reason, sentAt: Date.now(), ...state })
  }

  function sendChat (text: string): void {
    const value = text.trim()
    if (value) send({ t: 'chat', text: value })
  }

  function transferLead (client: string): void {
    if (isLeader.value) send({ t: 'lead', to: client })
  }

  function rename (value: string): void {
    name.value = value.slice(0, 32)
    if (active.value) send({ t: 'name', name: displayName.value })
  }

  function requestState (): void {
    send({ t: 'hello' })
  }

  function markRead (): void {
    unread.value = 0
  }

  function attach (handle: PlayerHandle): () => void {
    player.value = handle
    return () => {
      if (player.value === handle) player.value = null
    }
  }

  return {
    enabled, me, room, status, members, leader, chat, unread, chatVisible, error, roomState, name, lastChat,
    active, isLeader, leaderName, leaderOnline, peers, displayName,
    create, join, leave, broadcast, sendChat, transferLead, rename, markRead, requestState, attach, takePending
  }
})
