// Ретранслятор «Смотреть вместе» для Yandex Cloud Functions (Node.js, CommonJS, без зависимостей).
// API Gateway держит WebSocket-соединения и зовёт функцию на каждое событие. Функция ничего не помнит
// между вызовами, поэтому комнаты хранятся в YDB (Document API, совместим с DynamoDB).
// Видео сервер не трогает: пересылает команды плеера и чат между участниками комнаты.
//
// Таблицы:
//   connections (id = соединение) → room, client
//   rooms (room, id) — участники: id = client (постоянный id приложения, переживает переподключение), conn, name, at;
//                      и служебная запись id = '~meta': leader, leaderGoneAt, chat (JSON последних сообщений)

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
  return Item ? { room: Item.room.S, client: Item.client?.S ?? null } : null
}

/** Участники и служебная запись комнаты */
async function load (token, room) {
  const { Items = [] } = await db(token, 'Query', {
    TableName: 'rooms',
    KeyConditionExpression: 'room = :r',
    ExpressionAttributeValues: { ':r': S(room) }
  })
  const members = []
  let meta = { leader: null, leaderGoneAt: 0, chat: [] }
  for (const item of Items) {
    if (item.id.S === META) {
      meta = {
        leader: item.leader?.S ?? null,
        leaderGoneAt: Number(item.leaderGoneAt?.N ?? 0),
        chat: JSON.parse(item.chat?.S ?? '[]')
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
      chat: S(JSON.stringify(meta.chat.slice(-CHAT_HISTORY)))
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
  if (message?.t === 'ping') return reply({ t: 'pong' })

  if (message?.t === 'join') {
    const room = String(message.room ?? '').toUpperCase()
    const client = String(message.client ?? '')
    if (!ROOM_RE.test(room)) return reply({ t: 'error', code: 'bad-room' })
    if (!CLIENT_RE.test(client)) return reply({ t: 'error', code: 'bad-client' })
    return reply(await join(token, conn, room, client, cleanName(message.name)))
  }

  const info = await connection(token, conn)
  if (!info?.client) return reply({ t: 'error', code: 'not-joined' })
  const { room, client } = info

  if (message.t === 'leave') {
    await forgetConnection(token, conn)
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
      if (!isLeader) return reply({ t: 'error', code: 'not-leader' })
      const alive = await broadcast(token, room, members, { ...message, from: client }, client)
      return reply({ t: 'ack', peers: alive.length })
    }
    case 'hello': {
      const leader = members.find(m => m.client === meta.leader)
      if (leader && leader.client !== client) await send(token, leader.conn, JSON.stringify({ t: 'hello', from: client })).catch(() => {})
      return reply({ t: 'ack', peers: members.length })
    }
    case 'lead': {
      const target = members.find(m => m.client === message.to)
      if (!isLeader) return reply({ t: 'error', code: 'not-leader' })
      if (!target) return reply({ t: 'error', code: 'no-member' })
      meta.leader = target.client
      meta.leaderGoneAt = 0
      await saveMeta(token, room, meta)
      await broadcast(token, room, members, roster(members, meta), client)
      return reply(roster(members, meta))
    }
    case 'name': {
      me.name = cleanName(message.name)
      await db(token, 'PutItem', { TableName: 'rooms', Item: { room: S(room), id: S(client), conn: S(conn), name: S(me.name), at: N(me.at) } })
      await broadcast(token, room, members, roster(members, meta), client)
      return reply(roster(members, meta))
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
