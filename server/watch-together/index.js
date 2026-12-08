// Ретранслятор «Смотреть вместе» для Yandex Cloud Functions (Node.js, CommonJS, без зависимостей).
// API Gateway держит WebSocket-соединения и зовёт функцию на каждое событие. Функция ничего не помнит
// между вызовами, поэтому комнаты хранятся в YDB (Document API, совместим с DynamoDB).
// Видео сервер не трогает: пересылает команды плеера и чат между участниками комнаты, а ещё держит друзей:
// приложение подключено всё время, пока открыто, поэтому видно, кто в сети, и можно позвать друга в комнату.
//
// Таблицы:
//   connections (id = соединение) → client, room (если в комнате)
//   users (id = client) — code (код друга), name, conn (пусто — не в сети), friends и requests (JSON id), share, activity;
//                        и записи id = 'code:XXXXXXXX' → client для поиска по коду
//   rooms (room, id) — участники: id = client (постоянный id приложения, переживает переподключение), conn, name, at;
//                      и служебная запись id = '~meta': leader, leaderGoneAt, chat (JSON последних сообщений),
//                      pausers (кому лидер разрешил паузу), pauseAll (пауза разрешена всем) и prev (лидер, у которого роль
//                      забрали, пока он был без связи: вернётся — получит её обратно)

const DOCAPI = process.env.DOCAPI_ENDPOINT
const SEND_URL = id =>
  `https://apigateway-connections.api.cloud.yandex.net/apigateways/websocket/v1/connections/${encodeURIComponent(id)}:send`
const ROOM_RE = /^[A-Z2-9]{6}$/
const CLIENT_RE = /^[a-z0-9-]{8,40}$/
const META = '~meta'
const MAX_PEERS = 8
const MAX_MESSAGE = 4096
const MAX_NAME = 32
const MAX_CHAT = 500
const CHAT_HISTORY = 50
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const CODE_RE = /^[A-Z2-9]{8}$/
const REACTIONS = ['😂', '😱', '🔥', '❤️', '👏', '😭']
const MAX_FRIENDS = 100
const MAX_REQUESTS = 50
// шлюз рвёт соединение раз в час: ведущий переподключается за секунды, роль за ним держим
const LEADER_GRACE_MS = 30000

async function db (token, op, body) {
  const res = await fetch(DOCAPI, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/x-amz-json-1.0',
      'X-Amz-Target': `DynamoDB_20120810.${op}`
    },
    body: JSON.stringify(body)
  })
  if (!res.ok) throw new Error(`YDB ${op}: ${res.status} ${await res.text()}`)
  return res.json()
}

const S = value => ({ S: String(value) })
const N = value => ({ N: String(value) })

async function connection (token, id) {
  const { Item } = await db(token, 'GetItem', { TableName: 'connections', Key: { id: S(id) } })
  return Item ? { room: Item.room?.S ?? null, client: Item.client?.S ?? null } : null
}

function bindConnection (token, conn, client, room = null) {
  const Item = { id: S(conn), client: S(client) }
  if (room) Item.room = S(room)
  return db(token, 'PutItem', { TableName: 'connections', Item })
}

// ---------- друзья ----------

async function getUser (token, client) {
  const { Item } = await db(token, 'GetItem', { TableName: 'users', Key: { id: S(client) } })
  if (!Item || !Item.code) return null
  return {
    client,
    code: Item.code.S,
    name: Item.name?.S ?? 'Зритель',
    conn: Item.conn?.S ?? '',
    friends: JSON.parse(Item.friends?.S ?? '[]'),
    requests: JSON.parse(Item.requests?.S ?? '[]'),
    share: Item.share?.BOOL ?? false,
    activity: JSON.parse(Item.activity?.S ?? 'null')
  }
}

function putUser (token, u) {
  return db(token, 'PutItem', {
    TableName: 'users',
    Item: {
      id: S(u.client),
      code: S(u.code),
      name: S(u.name),
      conn: S(u.conn),
      friends: S(JSON.stringify(u.friends)),
      requests: S(JSON.stringify(u.requests)),
      share: { BOOL: !!u.share },
      activity: S(JSON.stringify(u.activity ?? null)),
      seen: N(Date.now())
    }
  })
}

async function createCode (token, client) {
  for (;;) {
    const bytes = require('crypto').randomBytes(8)
    const code = Array.from(bytes, b => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('')
    const { Item } = await db(token, 'GetItem', { TableName: 'users', Key: { id: S(`code:${code}`) } })
    if (Item) continue
    await db(token, 'PutItem', { TableName: 'users', Item: { id: S(`code:${code}`), client: S(client) } })
    return code
  }
}

async function userByCode (token, code) {
  const { Item } = await db(token, 'GetItem', { TableName: 'users', Key: { id: S(`code:${code}`) } })
  return Item ? getUser(token, Item.client.S) : null
}

/** Как друг видит пользователя: что смотрит — только если тот разрешил */
const friendView = u => ({
  client: u.client,
  name: u.name,
  code: u.code,
  online: !!u.conn,
  activity: u.share && u.conn ? u.activity : null
})

/** Шлёт пользователю, если он в сети; соединение, которого уже нет, сбрасывает */
async function sendUser (token, u, message) {
  if (!u?.conn) return false
  const ok = await send(token, u.conn, JSON.stringify(message)).catch(() => true)
  if (!ok) {
    u.conn = ''
    await putUser(token, u)
  }
  return ok
}

async function notifyFriends (token, u) {
  const view = friendView(u)
  await Promise.all(u.friends.map(async id => sendUser(token, await getUser(token, id), { t: 'friend', friend: view })))
}

async function meMessage (token, u) {
  const [friends, requests] = await Promise.all([
    Promise.all(u.friends.map(id => getUser(token, id))),
    Promise.all(u.requests.map(id => getUser(token, id)))
  ])
  return {
    t: 'me',
    code: u.code,
    share: u.share,
    friends: friends.filter(Boolean).map(friendView),
    requests: requests.filter(Boolean).map(r => ({ client: r.client, name: r.name, code: r.code }))
  }
}

function cleanActivity (value) {
  if (!value || typeof value !== 'object') return null
  const release = Number(value.release)
  if (!Number.isInteger(release) || release <= 0) return null
  return { release, ordinal: String(value.ordinal ?? '').slice(0, 12), title: String(value.title ?? '').slice(0, 120) }
}

async function befriend (token, a, b) {
  for (const [x, y] of [[a, b], [b, a]]) {
    x.requests = x.requests.filter(id => id !== y.client)
    if (!x.friends.includes(y.client)) x.friends.push(y.client)
  }
  await Promise.all([putUser(token, a), putUser(token, b)])
}

/** Сообщения про друзей; null — не про друзей */
async function handleFriends (token, conn, client, message) {
  const kinds = ['activity', 'share', 'friend-add', 'friend-accept', 'friend-decline', 'friend-remove', 'invite']
  if (!kinds.includes(message.t)) return null
  const u = await getUser(token, client)
  if (!u) return { t: 'error', code: 'no-auth' }
  switch (message.t) {
    case 'activity':
      u.activity = cleanActivity(message.activity)
      await putUser(token, u)
      await notifyFriends(token, u)
      return { t: 'ack' }
    case 'share':
      u.share = !!message.share
      await putUser(token, u)
      await notifyFriends(token, u)
      return { t: 'ack' }
    case 'friend-add': {
      const code = String(message.code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
      if (!CODE_RE.test(code)) return { t: 'error', code: 'bad-code' }
      const other = await userByCode(token, code)
      if (!other) return { t: 'error', code: 'no-user' }
      if (other.client === u.client) return { t: 'error', code: 'self' }
      if (u.friends.includes(other.client)) return meMessage(token, u)
      if (u.friends.length >= MAX_FRIENDS) return { t: 'error', code: 'too-many' }
      // встречная заявка: дружба сразу
      if (u.requests.includes(other.client)) {
        await befriend(token, u, other)
        await sendUser(token, other, { t: 'friend', friend: friendView(u) })
        return meMessage(token, u)
      }
      if (!other.requests.includes(u.client)) {
        if (other.requests.length >= MAX_REQUESTS) return { t: 'error', code: 'too-many' }
        other.requests.push(u.client)
        await putUser(token, other)
        await sendUser(token, other, { t: 'request', from: { client: u.client, name: u.name, code: u.code } })
      }
      return { t: 'request-sent', name: other.name }
    }
    case 'friend-accept': {
      if (!u.requests.includes(message.client)) return { t: 'error', code: 'no-request' }
      const other = await getUser(token, message.client)
      if (!other) return { t: 'error', code: 'no-user' }
      await befriend(token, u, other)
      await sendUser(token, other, { t: 'friend', friend: friendView(u) })
      return meMessage(token, u)
    }
    case 'friend-decline':
      u.requests = u.requests.filter(id => id !== message.client)
      await putUser(token, u)
      return meMessage(token, u)
    case 'friend-remove': {
      const other = await getUser(token, message.client)
      u.friends = u.friends.filter(id => id !== message.client)
      await putUser(token, u)
      if (other) {
        other.friends = other.friends.filter(id => id !== u.client)
        await putUser(token, other)
        await sendUser(token, other, { t: 'unfriend', client: u.client })
      }
      return meMessage(token, u)
    }
    case 'invite': {
      const info = await connection(token, conn)
      if (!info?.room) return { t: 'error', code: 'not-joined' }
      const other = await getUser(token, message.to)
      if (!other || !u.friends.includes(other.client) || !other.friends.includes(u.client)) return { t: 'error', code: 'no-friend' }
      const ok = await sendUser(token, other, { t: 'invite', from: { client: u.client, name: u.name }, room: info.room, activity: u.activity })
      if (!ok) await notifyFriends(token, other)
      return ok ? { t: 'invited', to: other.client } : { t: 'error', code: 'offline' }
    }
  }
  return null
}

/** Участники и служебная запись комнаты */
async function load (token, room) {
  const { Items = [] } = await db(token, 'Query', {
    TableName: 'rooms',
    KeyConditionExpression: 'room = :r',
    ExpressionAttributeValues: { ':r': S(room) }
  })
  const members = []
  let meta = { leader: null, leaderGoneAt: 0, chat: [], pausers: [], pauseAll: false, prev: '' }
  for (const item of Items) {
    if (item.id.S === META) {
      meta = {
        leader: item.leader?.S ?? null,
        leaderGoneAt: Number(item.leaderGoneAt?.N ?? 0),
        chat: JSON.parse(item.chat?.S ?? '[]'),
        pausers: JSON.parse(item.pausers?.S ?? '[]'),
        pauseAll: item.pauseAll?.BOOL ?? false,
        prev: item.prev?.S ?? ''
      }
    } else if (item.conn) {
      // строки без conn остались от первой версии протокола, их пропускаем
      members.push({ client: item.id.S, conn: item.conn.S, name: item.name?.S ?? 'Зритель', at: Number(item.at.N) })
    }
  }
  members.sort((a, b) => a.at - b.at)
  return { members, meta }
}

function saveMeta (token, room, meta) {
  return db(token, 'PutItem', {
    TableName: 'rooms',
    Item: {
      room: S(room),
      id: S(META),
      leader: S(meta.leader ?? ''),
      leaderGoneAt: N(meta.leaderGoneAt || 0),
      chat: S(JSON.stringify(meta.chat.slice(-CHAT_HISTORY))),
      pausers: S(JSON.stringify(meta.pausers ?? [])),
      pauseAll: { BOOL: !!meta.pauseAll },
      prev: S(meta.prev ?? '')
    }
  })
}

function removeMember (token, room, client) {
  return db(token, 'DeleteItem', { TableName: 'rooms', Key: { room: S(room), id: S(client) } })
}

function forgetConnection (token, id) {
  return db(token, 'DeleteItem', { TableName: 'connections', Key: { id: S(id) } })
}

/** Отправляет текст соединению; false, если его уже нет (закрыто без DISCONNECT, тот не гарантирован) */
async function send (token, id, text) {
  const res = await fetch(SEND_URL(id), {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ data: Buffer.from(text).toString('base64'), type: 'TEXT' })
  })
  if (res.ok) return true
  if (res.status === 404 || res.status === 400 || res.status === 410) return false
  throw new Error(`send ${res.status} ${await res.text()}`)
}

/** Рассылает участникам (кроме except); мёртвых убирает. Возвращает живых */
async function broadcast (token, room, members, message, except = null) {
  const text = JSON.stringify(message)
  const alive = await Promise.all(members.map(async member => {
    if (member.client === except) return member
    const ok = await send(token, member.conn, text).catch(() => true)
    if (ok) return member
    await Promise.all([removeMember(token, room, member.client), forgetConnection(token, member.conn)])
    return null
  }))
  return alive.filter(Boolean)
}

const roster = (members, meta) => ({
  t: 'members',
  leader: meta.leader,
  pausers: meta.pausers ?? [],
  pauseAll: !!meta.pauseAll,
  members: members.map(m => ({ client: m.client, name: m.name }))
})

/** Лидер ушёл совсем (кнопкой) или пропал дольше паузы на переподключение: роль первому по времени входа */
function fixLeader (members, meta, now) {
  const present = members.some(m => m.client === meta.leader)
  if (present) {
    if (meta.leaderGoneAt) meta.leaderGoneAt = 0
    return
  }
  if (meta.leader && meta.leaderGoneAt && now - meta.leaderGoneAt < LEADER_GRACE_MS) return
  // пропал без связи (телефон уснул, сменилась сеть): запоминаем, чтобы вернуть роль, когда он вернётся
  if (meta.leader && meta.leaderGoneAt) meta.prev = meta.leader
  meta.leader = members[0]?.client ?? null
  meta.leaderGoneAt = 0
}

async function join (token, conn, room, client, name) {
  const previous = await connection(token, conn)
  if (previous && previous.room !== room && previous.client) await leaveRoom(token, previous.room, previous.client)
  const { members, meta } = await load(token, room)
  const existing = members.find(m => m.client === client)
  if (!existing && members.length >= MAX_PEERS) return { t: 'error', code: 'full' }

  const now = Date.now()
  const member = { client, conn, name, at: existing?.at ?? now }
  await Promise.all([
    db(token, 'PutItem', { TableName: 'connections', Item: { id: S(conn), room: S(room), client: S(client) } }),
    db(token, 'PutItem', { TableName: 'rooms', Item: { room: S(room), id: S(client), conn: S(conn), name: S(name), at: N(member.at) } }),
    // переподключение: старое соединение этого клиента больше не наше
    existing && existing.conn !== conn ? forgetConnection(token, existing.conn) : null
  ])
  const list = existing ? members.map(m => (m.client === client ? member : m)) : [...members, member]
  if (!meta.leader) meta.leader = client
  // роль ушла, пока лидер был без связи, и никто её с тех пор не передавал: возвращаем
  if (meta.prev === client) {
    meta.leader = client
    meta.leaderGoneAt = 0
    meta.prev = ''
  }
  fixLeader(list, meta, now)
  await saveMeta(token, room, meta)
  const alive = await broadcast(token, room, list, roster(list, meta), client)
  return { ...roster(alive, meta), t: 'joined', room, you: client, chat: meta.chat }
}

async function leaveRoom (token, room, client, { graceful = true } = {}) {
  await removeMember(token, room, client)
  const { members, meta } = await load(token, room)
  if (meta.leader === client) {
    if (graceful) meta.leaderGoneAt = 0
    else meta.leaderGoneAt = Date.now()
  }
  fixLeader(members, meta, Date.now())
  if (!members.length) {
    // пустая комната: служебную запись не держим
    await removeMember(token, room, META)
    return
  }
  await saveMeta(token, room, meta)
  await broadcast(token, room, members, roster(members, meta))
}

const reply = message => ({
  statusCode: 200,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(message)
})

const cleanName = value => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME) || 'Зритель'

async function handler (event, context) {
  const token = context.token?.access_token
  const { eventType, connectionId: conn } = event.requestContext ?? {}
  if (!token || !conn) return { statusCode: 500, body: 'no token or connection' }

  if (eventType === 'CONNECT') return { statusCode: 200 }
  if (eventType === 'DISCONNECT') {
    const info = await connection(token, conn)
    await forgetConnection(token, conn)
    if (info?.client) {
      const u = await getUser(token, info.client)
      if (u && u.conn === conn) {
        u.conn = ''
        await putUser(token, u)
        await notifyFriends(token, u)
      }
    }
    if (info?.client && info.room) {
      const { members } = await load(token, info.room)
      // если клиент уже переподключился, участник ссылается на новое соединение — не трогаем
      if (members.find(m => m.client === info.client)?.conn === conn) {
        await leaveRoom(token, info.room, info.client, { graceful: false })
      }
    }
    return { statusCode: 200 }
  }

  const raw = event.isBase64Encoded ? Buffer.from(event.body ?? '', 'base64').toString() : (event.body ?? '')
  if (raw.length > MAX_MESSAGE) return reply({ t: 'error', code: 'too-big' })
  let message
  try {
    message = JSON.parse(raw)
  } catch {
    return reply({ t: 'error', code: 'bad-json' })
  }
  if (message?.t === 'ping') {
    // с кодом комнаты ping заодно проверяет, что сервер нас не забыл: шлюз мог закрыть соединение, пока телефон спал
    if (!message.room) return reply({ t: 'pong' })
    const info = await connection(token, conn)
    if (!info?.client) return reply({ t: 'error', code: 'no-auth' })
    if (info.room !== message.room) return reply({ t: 'error', code: 'not-joined' })
    return reply({ t: 'pong' })
  }

  // приложение подключилось: профиль, код друга, список друзей и заявок
  if (message?.t === 'auth') {
    const client = String(message.client ?? '')
    if (!CLIENT_RE.test(client)) return reply({ t: 'error', code: 'bad-client' })
    const u = (await getUser(token, client)) ??
      { client, code: await createCode(token, client), name: '', conn: '', friends: [], requests: [], share: false, activity: null }
    u.name = cleanName(message.name)
    u.conn = conn
    if (typeof message.share === 'boolean') u.share = message.share
    u.activity = null
    const info = await connection(token, conn)
    await Promise.all([putUser(token, u), bindConnection(token, conn, client, info?.room)])
    await notifyFriends(token, u)
    return reply(await meMessage(token, u))
  }

  if (message?.t === 'join') {
    const room = String(message.room ?? '').toUpperCase()
    const client = String(message.client ?? '')
    if (!ROOM_RE.test(room)) return reply({ t: 'error', code: 'bad-room' })
    if (!CLIENT_RE.test(client)) return reply({ t: 'error', code: 'bad-client' })
    return reply(await join(token, conn, room, client, cleanName(message.name)))
  }

  const info = await connection(token, conn)
  if (!info?.client) return reply({ t: 'error', code: 'no-auth' })
  const { room, client } = info

  const friendReply = await handleFriends(token, conn, client, message)
  if (friendReply) return reply(friendReply)

  if (!room) return reply({ t: 'error', code: 'not-joined' })

  if (message.t === 'leave') {
    // из комнаты вышли, а приложение по-прежнему в сети для друзей
    await bindConnection(token, conn, client)
    await leaveRoom(token, room, client)
    return reply({ t: 'left' })
  }

  const { members, meta } = await load(token, room)
  const me = members.find(m => m.client === client)
  if (!me) return reply({ t: 'error', code: 'not-joined' })
  const before = meta.leader
  fixLeader(members, meta, Date.now())
  if (meta.leader !== before) {
    await saveMeta(token, room, meta)
    await broadcast(token, room, members, roster(members, meta))
  }
  const isLeader = meta.leader === client

  switch (message.t) {
    case 'state': {
      // управляет только лидер; остальные получают отказ и подстраиваются под него
      // остальным лидер может разрешить только паузу и продолжение
      const canPause = meta.pauseAll || meta.pausers.includes(client)
      if (!isLeader && !(canPause && (message.reason === 'play' || message.reason === 'pause'))) {
        return reply({ t: 'error', code: 'not-leader' })
      }
      const alive = await broadcast(token, room, members, { ...message, from: client }, client)
      return reply({ t: 'ack', peers: alive.length })
    }
    case 'hello': {
      const leader = members.find(m => m.client === meta.leader)
      if (leader && leader.client !== client) await send(token, leader.conn, JSON.stringify({ t: 'hello', from: client })).catch(() => {})
      return reply({ t: 'ack', peers: members.length })
    }
    case 'perm': {
      if (!isLeader) return reply({ t: 'error', code: 'not-leader' })
      if (typeof message.all === 'boolean') meta.pauseAll = message.all
      if (typeof message.client === 'string') {
        meta.pausers = meta.pausers.filter(id => id !== message.client)
        if (message.pause) meta.pausers.push(message.client)
      }
      await saveMeta(token, room, meta)
      await broadcast(token, room, members, roster(members, meta), client)
      return reply(roster(members, meta))
    }
    case 'lead': {
      const target = members.find(m => m.client === message.to)
      if (!isLeader) return reply({ t: 'error', code: 'not-leader' })
      if (!target) return reply({ t: 'error', code: 'no-member' })
      meta.leader = target.client
      meta.leaderGoneAt = 0
      meta.prev = ''
      await saveMeta(token, room, meta)
      await broadcast(token, room, members, roster(members, meta), client)
      return reply(roster(members, meta))
    }
    case 'name': {
      me.name = cleanName(message.name)
      await db(token, 'PutItem', { TableName: 'rooms', Item: { room: S(room), id: S(client), conn: S(conn), name: S(me.name), at: N(me.at) } })
      const u = await getUser(token, client)
      if (u) {
        u.name = me.name
        await putUser(token, u)
        await notifyFriends(token, u)
      }
      await broadcast(token, room, members, roster(members, meta), client)
      return reply(roster(members, meta))
    }
    case 'buffer': {
      // у участника подгружается видео: лидер ставит паузу у всех и ждёт его
      await broadcast(token, room, members, { t: 'buffer', from: client, on: !!message.on }, client)
      return reply({ t: 'ack', peers: members.length })
    }
    case 'react': {
      const emoji = String(message.emoji ?? '')
      if (!REACTIONS.includes(emoji)) return reply({ t: 'error', code: 'bad-emoji' })
      const reaction = { t: 'react', from: client, name: me.name, emoji, id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}` }
      await broadcast(token, room, members, reaction, client)
      return reply(reaction)
    }
    case 'chat': {
      const text = String(message.text ?? '').trim().slice(0, MAX_CHAT)
      if (!text) return reply({ t: 'ack', peers: members.length })
      const entry = { id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, client, name: me.name, text, at: Date.now() }
      meta.chat.push(entry)
      await saveMeta(token, room, meta)
      await broadcast(token, room, members, { t: 'chat', message: entry }, client)
      return reply({ t: 'chat', message: entry })
    }
    default:
      return reply({ t: 'error', code: 'unknown' })
  }
}

module.exports.handler = handler
