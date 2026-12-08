import { defineStore } from 'pinia'
import { computed, ref, shallowRef, watch } from 'vue'
import router from '@/router'
import { useAccountStore } from '@/stores/account'

/**
 * Ретранслятор «Смотреть вместе» (server/watch-together, Yandex Cloud). Видео каждый грузит сам,
 * через сервер ходят команды плеера, чат и друзья. Приложение подключено всё время, пока открыто:
 * так друзья видят, кто в сети, и могут позвать в комнату. Управляет только лидер комнаты.
 * Пустой адрес — функция скрыта.
 */
export const WATCH_SERVER: string = import.meta.env.VITE_WATCH_SERVER ??
  'wss://d5dabu1673ocj6lvqlks.yl4tuxdu.apigw.yandexcloud.net/ws'

/** Страница-приглашение на том же шлюзе: https://…/join/КОД открывает animoon://join/КОД */
const INVITE_BASE = WATCH_SERVER.replace(/^ws/, 'http').replace(/\/ws$/, '/join/')

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const RETRY_DELAYS = [1000, 2000, 5000, 10000, 30000]
// шлюз закрывает соединение после 10 минут тишины
const PING_MS = 4 * 60 * 1000
// в комнате проверяем связь чаще: зритель только принимает и иначе не заметит, что соединение умерло
const ROOM_PING_MS = 60 * 1000
// столько ждём ответа на проверку, потом считаем соединение мёртвым
const PROBE_MS = 8000
const REJOIN_GAP_MS = 5000
// столько сервер держит роль за пропавшим лидером; потом напоминаем о себе, чтобы роль перешла
const LEADER_GRACE_MS = 31000
const CLIENT_KEY = 'together.client'
const NAME_KEY = 'together.name'
const SHARE_KEY = 'together.share'
const ROOM_KEY = 'together.room'
export const REACTIONS = ['😂', '😱', '🔥', '❤️', '👏', '😭']
const REACTION_MS = 3000
const REACTION_COOLDOWN_MS = 600
const SEND_GAP_MS = 120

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
  /** кто отправил: лидер или участник с правом на паузу */
  from?: string
}

export interface Member { client: string, name: string }
export interface ChatMessage { id: string, client: string, name: string, text: string, at: number }
export interface Activity { release: number, ordinal: string, title: string }
export interface Friend { client: string, name: string, code: string, online: boolean, activity: Activity | null }
export interface FriendRequest { client: string, name: string, code: string }
export interface Invite { from: { client: string, name: string }, room: string, activity: Activity | null }
export interface Reaction { id: string, from: string, name: string, emoji: string }

interface Roster { leader: string | null, members: Member[], pausers?: string[], pauseAll?: boolean }

type Incoming =
  | StateMessage
  | ({ t: 'joined', room: string, you: string, chat: ChatMessage[] } & Roster)
  | ({ t: 'members' } & Roster)
  | { t: 'hello', from: string }
  | { t: 'chat', message: ChatMessage }
  | { t: 'me', code: string, share: boolean, friends: Friend[], requests: FriendRequest[] }
  | { t: 'friend', friend: Friend }
  | { t: 'unfriend', client: string }
  | { t: 'request', from: FriendRequest }
  | { t: 'request-sent', name: string }
  | { t: 'invite' } & Invite
  | { t: 'invited', to: string }
  | { t: 'buffer', from: string, on: boolean }
  | ({ t: 'react' } & Reaction)
  | { t: 'ack', peers?: number }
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

const FRIEND_ERRORS: Record<string, string> = {
  'bad-code': 'Код друга — 8 символов',
  'no-user': 'Такого кода нет',
  self: 'Это ваш собственный код',
  'too-many': 'Слишком много друзей или заявок',
  offline: 'Друг уже не в сети',
  'no-friend': 'Это больше не ваш друг'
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

/** Код комнаты из ссылки animoon://join/КОД или https://…/join/КОД */
export function roomFromLink (url: string): string | null {
  const match = /^(?:animoon:\/\/|https?:\/\/[^/]+\/)join\/([A-Za-z0-9]{6})\/?(?:[?#].*)?$/.exec(url.trim())
  return match ? normalizeRoom(match[1]!) : null
}

/** Код друга пишем как XXXX-XXXX, хранится без дефиса */
export function formatFriendCode (code: string): string {
  return code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code
}

export const useWatchTogetherStore = defineStore('watchTogether', () => {
  const account = useAccountStore()
  const enabled = WATCH_SERVER !== ''
  const me = clientId()
  const online = ref(false)
  const room = ref<string | null>(null)
  const joined = ref(false)
  const members = ref<Member[]>([])
  const leader = ref<string | null>(null)
  /** кому лидер разрешил ставить паузу и продолжать */
  const pausers = ref<string[]>([])
  const pauseAll = ref(false)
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

  const myCode = ref('')
  const friends = ref<Friend[]>([])
  const requests = ref<FriendRequest[]>([])
  const share = ref(localStorage.getItem(SHARE_KEY) === '1')
  const invite = ref<Invite | null>(null)
  const friendNotice = ref('')
  const invited = ref<Set<string>>(new Set())
  /** у кого из участников сейчас подгружается видео */
  const buffering = ref<Set<string>>(new Set())
  const reactions = ref<Reaction[]>([])

  let pending: StateMessage | null = null
  let socket: WebSocket | null = null
  let attempt = 0
  let started = false
  let retryTimer: number | undefined
  let pingTimer: number | undefined
  let graceTimer: number | undefined
  let noticeTimer: number | undefined
  let probeTimer: number | undefined
  /** когда сервер последний раз что-то прислал */
  let lastHeard = 0
  let lastRejoin = 0
  let lastReaction = 0
  let bufferSent = false
  let activity: Activity | null = null
  /** позвать после входа в комнату, которую создаём ради приглашения */
  let queuedInvites: string[] = []

  const active = computed(() => room.value != null)
  const isLeader = computed(() => !active.value || leader.value === me)
  const canPause = computed(() => isLeader.value || pauseAll.value || pausers.value.includes(me))
  const leaderName = computed(() => members.value.find(m => m.client === leader.value)?.name ?? 'лидер')
  const leaderOnline = computed(() => members.value.some(m => m.client === leader.value))
  const peers = computed(() => members.value.length)
  const displayName = computed(() => name.value.trim() || account.profile?.nickname || account.profile?.login || `Зритель ${me.slice(0, 4).toUpperCase()}`)
  const status = computed<WatchStatus>(() => {
    if (!active.value) return 'idle'
    if (joined.value) return 'connected'
    return attempt > 0 ? 'reconnecting' : 'connecting'
  })
  const onlineFriends = computed(() => friends.value.filter(f => f.online))
  /** имена тех, кого ждём (у них подгружается видео) */
  const waitingFor = computed(() => members.value.filter(m => buffering.value.has(m.client)).map(m => m.name))

  watch(name, value => localStorage.setItem(NAME_KEY, value))
  watch(share, value => localStorage.setItem(SHARE_KEY, value ? '1' : '0'))

  // Шлюз Яндекса разбирает из одного TCP-пакета только первый кадр: два сообщения подряд (auth и join при
  // запуске) — и второе ждёт, пока придёт что-то ещё. Поэтому исходящие идут очередью с промежутком
  let outbox: string[] = []
  let lastSent = 0
  let flushTimer: number | undefined

  function flush (): void {
    if (flushTimer !== undefined || !outbox.length) return
    flushTimer = window.setTimeout(() => {
      flushTimer = undefined
      const data = outbox.shift()
      if (data && socket?.readyState === WebSocket.OPEN) {
        socket.send(data)
        lastSent = Date.now()
      }
      flush()
    }, Math.max(0, lastSent + SEND_GAP_MS - Date.now()))
  }

  function send (message: object): void {
    if (socket?.readyState !== WebSocket.OPEN) return
    outbox.push(JSON.stringify(message))
    flush()
  }

  function notice (text: string): void {
    friendNotice.value = text
    window.clearTimeout(noticeTimer)
    noticeTimer = window.setTimeout(() => { friendNotice.value = '' }, 5000)
  }

  function applyRoster (roster: Roster): void {
    members.value = roster.members
    leader.value = roster.leader
    // ушедших больше не ждём
    const present = new Set(roster.members.map(m => m.client))
    if ([...buffering.value].some(id => !present.has(id))) buffering.value = new Set([...buffering.value].filter(id => present.has(id)))
    pausers.value = roster.pausers ?? []
    pauseAll.value = roster.pauseAll ?? false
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

  function upsertFriend (friend: Friend): void {
    const list = friends.value.filter(f => f.client !== friend.client)
    friends.value = [...list, friend].sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name))
  }

  function onMessage (raw: string): void {
    let message: Incoming
    try {
      message = JSON.parse(raw) as Incoming
    } catch {
      return
    }
    switch (message.t) {
      case 'me':
        myCode.value = message.code
        friends.value = []
        for (const friend of message.friends) upsertFriend(friend)
        requests.value = message.requests
        break
      case 'friend':
        upsertFriend(message.friend)
        requests.value = requests.value.filter(r => r.client !== message.friend.client)
        break
      case 'unfriend':
        friends.value = friends.value.filter(f => f.client !== message.client)
        break
      case 'request':
        if (!requests.value.some(r => r.client === message.from.client)) requests.value = [...requests.value, message.from]
        notice(`${message.from.name} хочет добавить вас в друзья`)
        break
      case 'request-sent':
        notice(`Заявка отправлена: ${message.name}`)
        break
      case 'invite':
        // в той же комнате приглашение ни к чему
        if (message.room !== room.value) invite.value = { from: message.from, room: message.room, activity: message.activity }
        break
      case 'invited':
        invited.value = new Set([...invited.value, message.to])
        break
      case 'buffer': {
        const next = new Set(buffering.value)
        if (message.on) next.add(message.from)
        else next.delete(message.from)
        buffering.value = next
        break
      }
      case 'react':
        addReaction(message)
        break
      case 'joined':
        joined.value = true
        // после перезапуска приложения вернёмся в эту же комнату
        try {
          localStorage.setItem(ROOM_KEY, message.room)
        } catch {
        }
        attempt = 0
        error.value = ''
        applyRoster(message)
        chat.value = message.chat
        // новичок спрашивает лидера, что сейчас смотрят
        if (message.leader !== me) send({ t: 'hello' })
        for (const to of queuedInvites) send({ t: 'invite', to })
        queuedInvites = []
        break
      case 'members':
        applyRoster(message)
        break
      case 'chat':
        addChat(message.message)
        break
      case 'error':
        if (FRIEND_ERRORS[message.code]) notice(FRIEND_ERRORS[message.code])
        else if (message.code === 'full') error.value = 'В комнате уже 8 человек'
        else if (!['not-leader', 'not-joined', 'no-auth'].includes(message.code)) error.value = 'Ошибка комнаты'
        if (message.code === 'full' || message.code === 'bad-room') leave()
        // сервер не достучался до нас, пока телефон спал, и забыл соединение (no-auth) или убрал из комнаты
        // (not-joined), а мы всё ещё в ней: представляемся и входим заново
        if ((message.code === 'not-joined' || message.code === 'no-auth') && Date.now() - lastRejoin > REJOIN_GAP_MS) {
          lastRejoin = Date.now()
          if (message.code === 'no-auth') {
            send({ t: 'auth', client: me, name: displayName.value, share: share.value })
            if (activity) send({ t: 'activity', activity })
          }
          if (room.value) {
            joined.value = false
            send({ t: 'join', room: room.value, client: me, name: displayName.value })
          }
        }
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
    if (!enabled) return
    window.clearTimeout(retryTimer)
    const ws = new WebSocket(WATCH_SERVER)
    socket = ws
    ws.onopen = () => {
      if (socket !== ws) return
      online.value = true
      send({ t: 'auth', client: me, name: displayName.value, share: share.value })
      if (activity) send({ t: 'activity', activity })
      if (room.value) send({ t: 'join', room: room.value, client: me, name: displayName.value })
      window.clearInterval(pingTimer)
      pingTimer = window.setInterval(() => {
        if (active.value || Date.now() - lastSent >= PING_MS) probe()
      }, ROOM_PING_MS)
    }
    ws.onmessage = event => {
      if (socket !== ws) return
      lastHeard = Date.now()
      if (typeof event.data === 'string') onMessage(event.data)
    }
    // шлюз сам рвёт соединение раз в час и после тишины, поэтому переподключаемся молча; роль лидера сохранится
    ws.onclose = () => lost(ws)
  }

  function lost (ws: WebSocket): void {
    if (socket !== ws) return
    socket = null
    // недоотправленное относилось к старому соединению; после переподключения auth и join уйдут заново
    outbox = []
    online.value = false
    joined.value = false
    window.clearInterval(pingTimer)
    window.clearTimeout(probeTimer)
    const delay = RETRY_DELAYS[Math.min(attempt, RETRY_DELAYS.length - 1)]
    attempt++
    retryTimer = window.setTimeout(connect, delay)
  }

  /**
   * Проверить связь. Телефон, вернувшийся из фона, держит сокет «открытым», хотя шлюз его давно закрыл:
   * сообщения уходят в никуда, и комната будто выкинула. Нет ответа за PROBE_MS — переподключаемся
   */
  function probe (): void {
    if (!started) return
    if (!socket) {
      // ждём повтора, возможно, до 30 с: раз приложение снова на экране, пробуем сразу
      attempt = 0
      connect()
      return
    }
    if (socket.readyState !== WebSocket.OPEN) return
    const ws = socket
    const asked = Date.now()
    // в комнате сервер заодно сверит, что мы в ней числимся
    send(joined.value && room.value ? { t: 'ping', room: room.value } : { t: 'ping' })
    window.clearTimeout(probeTimer)
    probeTimer = window.setTimeout(() => {
      if (socket !== ws || lastHeard >= asked) return
      lost(ws)
      ws.close()
    }, PROBE_MS)
  }

  /** Подключиться при запуске приложения: друзья видят, что вы в сети; вернуться в прошлую комнату */
  function start (): void {
    if (started || !enabled) return
    started = true
    const saved = localStorage.getItem(ROOM_KEY)
    if (saved && normalizeRoom(saved).length === 6) room.value = normalizeRoom(saved)
    connect()
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') probe()
    })
    window.addEventListener('online', probe)
  }

  function enter (code: string): void {
    if (room.value) leave()
    room.value = code
    joined.value = false
    error.value = ''
    if (socket?.readyState === WebSocket.OPEN) send({ t: 'join', room: code, client: me, name: displayName.value })
    else if (!socket) connect()
  }

  function create (): string {
    const code = randomRoom()
    enter(code)
    return code
  }

  function join (code: string): boolean {
    const normalized = normalizeRoom(code)
    if (normalized.length !== 6) {
      error.value = 'Код комнаты — 6 символов'
      return false
    }
    enter(normalized)
    return true
  }

  function leave (): void {
    window.clearTimeout(graceTimer)
    if (room.value) send({ t: 'leave' })
    localStorage.removeItem(ROOM_KEY)
    buffering.value = new Set()
    reactions.value = []
    bufferSent = false
    room.value = null
    joined.value = false
    members.value = []
    leader.value = null
    pausers.value = []
    pauseAll.value = false
    chat.value = []
    unread.value = 0
    roomState.value = null
    lastChat.value = null
    invited.value = new Set()
    queuedInvites = []
  }

  /** Действие лидера в плеере: play, pause, перемотка, скорость, смена серии, сверка времени */
  function broadcast (state: PlayState, reason: SyncReason): void {
    if (!active.value) return
    // кому разрешена пауза, тот шлёт только play и pause; остальное у лидера
    if (!isLeader.value && !(canPause.value && (reason === 'play' || reason === 'pause'))) return
    send({ t: 'state', reason, sentAt: Date.now(), ...state })
  }

  function sendChat (text: string): void {
    const value = text.trim()
    if (value) send({ t: 'chat', text: value })
  }

  function setPausePermission (client: string, value: boolean): void {
    if (isLeader.value) send({ t: 'perm', client, pause: value })
  }

  function setPauseAll (value: boolean): void {
    if (isLeader.value) send({ t: 'perm', all: value })
  }

  function transferLead (client: string): void {
    if (isLeader.value) send({ t: 'lead', to: client })
  }

  function rename (value: string): void {
    name.value = value.slice(0, 32)
    if (active.value) send({ t: 'name', name: displayName.value })
  }

  // имя меняется и когда загрузился аккаунт (ник из AniLiberty): друзьям сообщаем новое
  watch(displayName, () => {
    if (!online.value) return
    send({ t: 'auth', client: me, name: displayName.value, share: share.value })
    // auth на сервере сбрасывает «что смотрю», возвращаем
    if (activity) send({ t: 'activity', activity })
  })

  function addFriend (code: string): boolean {
    const normalized = code.toUpperCase().replace(/[^A-Z0-9]/g, '')
    if (normalized.length !== 8) {
      notice(FRIEND_ERRORS['bad-code'])
      return false
    }
    send({ t: 'friend-add', code: normalized })
    return true
  }

  function acceptFriend (client: string): void {
    send({ t: 'friend-accept', client })
  }

  function declineFriend (client: string): void {
    requests.value = requests.value.filter(r => r.client !== client)
    send({ t: 'friend-decline', client })
  }

  function removeFriend (client: string): void {
    friends.value = friends.value.filter(f => f.client !== client)
    send({ t: 'friend-remove', client })
  }

  /** Позвать друга; если комнаты нет, она создаётся, и приглашение уходит после входа */
  function inviteFriend (client: string): void {
    if (!active.value) {
      queuedInvites.push(client)
      create()
      return
    }
    if (!joined.value) queuedInvites.push(client)
    else send({ t: 'invite', to: client })
  }

  function acceptInvite (): void {
    const current = invite.value
    invite.value = null
    if (!current) return
    enter(current.room)
    // в комнате лидер подскажет серию; если он не в плеере, хотя бы откроем страницу комнаты
    if (router.currentRoute.value.name !== 'watch') void router.push({ name: 'together' })
  }

  /** Ссылка-приглашение в текущую комнату */
  const inviteLink = computed(() => (room.value && INVITE_BASE.startsWith('https://') ? INVITE_BASE + room.value : ''))

  /** Открыли ссылку-приглашение: заходим в комнату и показываем её */
  function openLink (url: string): boolean {
    const code = roomFromLink(url)
    if (!code || !enabled) return false
    if (room.value !== code) enter(code)
    if (router.currentRoute.value.name !== 'watch') void router.push({ name: 'together' })
    return true
  }

  function declineInvite (): void {
    invite.value = null
  }

  function setShare (value: boolean): void {
    share.value = value
    send({ t: 'share', share: value })
  }

  /** Что открыто в плеере; друзья видят только при включённом «Показывать друзьям» */
  function setActivity (value: Activity | null): void {
    activity = value
    send({ t: 'activity', activity: value })
  }

  /** У меня подгружается видео (или догрузилось); шлём только смену состояния */
  function setBuffering (on: boolean): void {
    if (!active.value || on === bufferSent) return
    bufferSent = on
    send({ t: 'buffer', on })
  }

  function addReaction (reaction: Reaction): void {
    if (reactions.value.some(r => r.id === reaction.id)) return
    reactions.value = [...reactions.value, reaction].slice(-20)
    window.setTimeout(() => { reactions.value = reactions.value.filter(r => r.id !== reaction.id) }, REACTION_MS)
  }

  function react (emoji: string): void {
    const now = Date.now()
    if (!active.value || now - lastReaction < REACTION_COOLDOWN_MS) return
    lastReaction = now
    send({ t: 'react', emoji })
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
    enabled, me, online, room, status, members, leader, pausers, pauseAll, canPause, chat, unread, chatVisible, error, roomState, name, lastChat,
    active, isLeader, leaderName, leaderOnline, peers, displayName,
    myCode, friends, onlineFriends, requests, share, invite, friendNotice, invited, buffering, waitingFor, reactions,
    setBuffering, react,
    start, create, join, leave, broadcast, sendChat, transferLead, setPausePermission, setPauseAll, rename, markRead, requestState, attach, takePending,
    inviteLink, openLink,
    addFriend, acceptFriend, declineFriend, removeFriend, inviteFriend, acceptInvite, declineInvite, setShare, setActivity
  }
})
