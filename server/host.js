import { localFeatures } from '../features.js'
import { rankings } from './rankings.js'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { networkInterfaces } from 'node:os'
import { randomUUID } from 'node:crypto'
import express from 'express'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { WebSocket, WebSocketServer } from 'ws'
import { GolfTable } from './golf-table.js'
import { validCourse } from '../src/golf/course.js'
import { createRoom } from './room.js'
import { privateMatches } from './private-matches.js'
import { PROTOCOL_VERSION } from '../src/protocol.js'

const root = fileURLToPath(new URL('../dist/', import.meta.url))
export function createGolfHost({
  port = Number(process.env.PORT || 3002),
  hostname = process.env.HOST || '0.0.0.0',
  reconnectMs = 120000,
  lan = localFeatures('laptop').lan,
  inviteMs,
  maxRooms,
  publicOrigin = process.env.ASTRALINKS_PUBLIC_ORIGIN,
  dataDir = process.env.ASTRALINKS_DATA || fileURLToPath(new URL('../data/', import.meta.url)),
} = {}) {
  let closing = false
  const addresses = Object.entries(networkInterfaces()).flatMap(([name, items]) =>
    (items ?? []).filter((a) => a.family === 'IPv4' && !a.internal).map((a) => ({ name, ip: a.address })),
  )
  const lanAddress =
    addresses.find((a) => /^(en0|wlan0|eth0)$/.test(a.name))?.ip ?? addresses[0]?.ip ?? '127.0.0.1'
  const invite = () => 'http://' + lanAddress + ':' + server.address().port + '/?lan=1'
  const configuredOrigin = publicOrigin ? new URL(publicOrigin).origin : null
  if (configuredOrigin && !/^https?:\/\//.test(configuredOrigin))
    throw new Error('ASTRALINKS_PUBLIC_ORIGIN must be an HTTP(S) origin')
  function requestOrigin(request) {
    const host = new URL('http://' + request.headers.host)
    const origin = request.headers.origin ? new URL(request.headers.origin) : host
    if (!['https:', 'http:'].includes(origin.protocol)) return null
    return origin.host === host.host || origin.origin === configuredOrigin ? origin : null
  }
  function inviteUrl(request, key) {
    const url = new URL(configuredOrigin || requestOrigin(request).origin)
    if (!configuredOrigin && url.protocol === 'http:' && ['0.0.0.0', '::'].includes(hostname) &&
      ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) url.hostname = lanAddress
    url.hash = new URLSearchParams({ invite: key }).toString()
    return url.href
  }
  const matches = lan && privateMatches(dataDir, { reconnectMs, inviteMs, maxRooms, inviteUrl })
  const app = express()
  app.disable('x-powered-by')
  const board = rankings(dataDir)
  app.use('/api/rankings', board)
  app.use(express.static(root, { setHeaders(res, path) {
    res.set('Cache-Control', path.startsWith(resolve(root, 'assets') + '/') ? 'public, max-age=31536000, immutable' : 'no-cache')
  } }))
  app.use((req, res) => res.status(['GET', 'HEAD'].includes(req.method) ? 404 : 405).end())
  const server = createServer(app)
  server.once('close', () => board.close?.())
  const sockets = new WebSocketServer(lan ? { server, path: '/socket', maxPayload: 256 * 1024 } : { noServer: true })
  const { table, seats, online, broadcast, end } = createRoom(new GolfTable())
  sockets.on('connection', (socket, request) => {
    socket.on('error', () => socket.terminate())
    try {
      if (!requestOrigin(request)) throw new Error('Invalid origin')
    } catch {
      socket.close(1008, 'Open the game to join')
      return
    }
    let seatId = -1
    let privateSeat
    socket.alive = true
    socket.on('pong', () => {
      socket.alive = true
    })
    const joinDeadline = setTimeout(() => {
      if (seatId < 0 && !privateSeat) socket.close(1008, 'Join timed out')
    }, 10000)
    socket.on('message', (buffer) => {
      if (socket.readyState !== WebSocket.OPEN) return
      if (buffer.length > 1024 && (seatId >= 0 || privateSeat)) return socket.close(1009)
      let msg
      try {
        msg = JSON.parse(buffer)
      } catch {
        return
      }
      if (!msg || typeof msg !== 'object') return
      if (privateSeat) return privateSeat.command(msg)
      if (seatId === -1) {
        if (msg.type !== 'join') return
        if (msg.protocol !== PROTOCOL_VERSION || msg.game !== 'golf') {
          socket.send(JSON.stringify({ type: 'ended', reason: 'updated' }))
          socket.close(1000, 'Reload the game')
          return
        }
        if (Object.hasOwn(msg, 'private')) {
          privateSeat = matches.open(socket, request, msg)
          clearTimeout(joinDeadline)
          return
        }
        let old = seats.findIndex((s) => s && s.token === msg.token)
        // An explicit new game is different from reloading or reconnecting a run.
        if (old >= 0 && msg.fresh === true) {
          end('left')
          old = -1
        }
        if (msg.token && old < 0 && msg.fresh !== true) {
          socket.send(JSON.stringify({ type: 'ended', reason: 'expired' }))
          socket.close(1000, 'Previous match ended')
          return
        }
        // Offline seats stay reserved, even if both computers temporarily disconnect.
        const i = old >= 0 ? old : seats.findIndex((s) => s === null)
        if (i < 0) {
          socket.send(JSON.stringify({ type: 'full' }))
          socket.close(1000)
          return
        }
        if (seats.every((s) => s === null)) {
          table.reset()
          if (msg.course) {
            if (!validCourse(msg.course)) return socket.close(1008, 'Invalid course')
            table.course = msg.course
          }
        }
        const seat = seats[i] ?? { token: randomUUID() }
        if (seat.socket) {
          table.pause()
          seat.socket.send(JSON.stringify({ type: 'replaced' }))
          seat.socket.close(1000)
        }
        clearTimeout(seat.expiry)
        seat.socket = socket
        seats[i] = seat
        seatId = i
        clearTimeout(joinDeadline)
        socket.send(
          JSON.stringify({
            type: 'seat',
            seat: i,
            token: seat.token,
            match: table.match,
            course: table.course,
            invite: invite(),
          }),
        )
        if (online().every(Boolean) && table.phase === 'waiting') table.start()
        broadcast()
        return
      }
      if (seats[seatId]?.socket !== socket) return
      if (msg.type === 'leave') {
        if (!msg.match || msg.match === table.match) end('left')
        return
      }
      if (!online().every(Boolean)) return
      if (table.command(seatId, msg)) broadcast()
    })
    socket.on('close', () => {
      clearTimeout(joinDeadline)
      if (closing) return
      if (privateSeat) return privateSeat.disconnect()
      if (seatId < 0 || seats[seatId]?.socket !== socket) return
      const seat = seats[seatId]
      seat.socket = null
      table.pause()
      seat.expiry = setTimeout(() => {
        if (seats[seatId] === seat && !seat.socket) end('expired')
      }, reconnectMs)
      broadcast()
    })
  })
  const heartbeat = setInterval(() => {
    for (const socket of sockets.clients) {
      if (!socket.alive) {
        socket.terminate()
        continue
      }
      socket.alive = false
      socket.ping()
    }
  }, 10000)
  heartbeat.unref()
  const timer = setInterval(() => {
    if (table.settle(performance.now())) broadcast()
    if (lan) matches.tick()
  }, 16)
  async function listen() {
    server.listen(port, hostname)
    // ws forwards HTTP listen and error events to the WebSocket server.
    await once(lan ? sockets : server, 'listening')
    return 'http://127.0.0.1:' + server.address().port
  }
  async function close() {
    if (closing) return
    closing = true
    clearInterval(timer)
    clearInterval(heartbeat)
    if (lan) matches.close()
    for (const seat of seats) clearTimeout(seat?.expiry)
    for (const socket of sockets.clients) socket.terminate()
    sockets.close()
    if (server.listening) {
      await new Promise((done) => {
        server.close(done)
        server.closeAllConnections()
      })
    } else board.close?.()
  }
  return { listen, close, invite }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const host = createGolfHost()
  const url = await host.listen()
  console.log('AstraLinks  ' + url + '/')
  if (localFeatures('laptop').lan && (!process.env.HOST || process.env.HOST === '0.0.0.0')) console.log('LAN round  ' + host.invite())
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => host.close())
}
