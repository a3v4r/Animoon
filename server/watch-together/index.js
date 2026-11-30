// Ретранслятор «Смотреть вместе» для Yandex Cloud Functions (Node.js, CommonJS, без зависимостей).
// API Gateway держит WebSocket-соединения и зовёт функцию на каждое событие. Функция ничего не помнит
// между вызовами, поэтому состав комнат хранится в YDB (Document API, совместим с DynamoDB).
// Видео сервер не трогает: пересылает только мелкие команды плеера между участниками комнаты.

const DOCAPI = process.env.DOCAPI_ENDPOINT
const SEND_URL = id =>
  `https://apigateway-connections.api.cloud.yandex.net/apigateways/websocket/v1/connections/${encodeURIComponent(id)}:send`
const ROOM_RE = /^[A-Z2-9]{6}$/
const MAX_PEERS = 8
const MAX_MESSAGE = 4096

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

async function roomOf (token, id) {
  const { Item } = await db(token, 'GetItem', { TableName: 'connections', Key: { id: { S: id } } })
  return Item?.room?.S ?? null
}

async function members (token, room) {
  const { Items = [] } = await db(token, 'Query', {
    TableName: 'rooms',
    KeyConditionExpression: 'room = :r',
    ExpressionAttributeValues: { ':r': { S: room } }
  })
  return Items.map(item => item.id.S)
}

async function forget (token, id, room) {
  await Promise.all([
    db(token, 'DeleteItem', { TableName: 'connections', Key: { id: { S: id } } }),
    room && db(token, 'DeleteItem', { TableName: 'rooms', Key: { room: { S: room }, id: { S: id } } })
  ])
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

/** Рассылает всем в комнате, кроме отправителя; мёртвые соединения убирает. Возвращает число живых участников */
async function broadcast (token, room, from, text) {
  const ids = await members(token, room)
  const results = await Promise.all(ids.map(async id => {
    if (id === from) return true
    const alive = await send(token, id, text).catch(() => true)
    if (!alive) await forget(token, id, room)
    return alive
  }))
  return results.filter(Boolean).length
}

async function leave (token, id) {
  const room = await roomOf(token, id)
  await forget(token, id, room)
  if (room) {
    const ids = await members(token, room)
    await Promise.all(ids.map(other => send(token, other, JSON.stringify({ t: 'peers', n: ids.length })).catch(() => {})))
  }
}

async function join (token, id, room) {
  const previous = await roomOf(token, id)
  if (previous && previous !== room) await forget(token, id, previous)
  const current = await members(token, room)
  if (!current.includes(id) && current.length >= MAX_PEERS) return { t: 'error', code: 'full' }
  const now = { N: String(Date.now()) }
  await Promise.all([
    db(token, 'PutItem', { TableName: 'connections', Item: { id: { S: id }, room: { S: room }, at: now } }),
    db(token, 'PutItem', { TableName: 'rooms', Item: { room: { S: room }, id: { S: id }, at: now } })
  ])
  const peers = await broadcast(token, room, id, JSON.stringify({ t: 'peers', n: current.length + (current.includes(id) ? 0 : 1) }))
  return { t: 'joined', room, peers }
}

const reply = message => ({
  statusCode: 200,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(message)
})

async function handler (event, context) {
  const token = context.token?.access_token
  const { eventType, connectionId: id } = event.requestContext ?? {}
  if (!token || !id) return { statusCode: 500, body: 'no token or connection' }

  if (eventType === 'CONNECT') return { statusCode: 200 }
  if (eventType === 'DISCONNECT') {
    await leave(token, id)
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

  if (message?.t === 'join') {
    const room = String(message.room ?? '').toUpperCase()
    if (!ROOM_RE.test(room)) return reply({ t: 'error', code: 'bad-room' })
    return reply(await join(token, id, room))
  }
  if (message?.t === 'leave') {
    await leave(token, id)
    return reply({ t: 'left' })
  }
  // пинг держит соединение: шлюз закрывает его после 10 минут тишины
  if (message?.t === 'ping') return reply({ t: 'pong' })

  const room = await roomOf(token, id)
  if (!room) return reply({ t: 'error', code: 'not-joined' })
  const peers = await broadcast(token, room, id, raw)
  return reply({ t: 'ack', peers })
}

module.exports.handler = handler
