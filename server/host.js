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
import { PROTOCOL_VERSION } from '../src/protocol.js'

const root = fileURLToPath(new URL('../dist/', import.meta.url))
export function createGolfHost({
  port = Number(process.env.PORT || 3002),
  hostname = process.env.HOST || '0.0.0.0',
  reconnectMs = 120000,
  dataDir = process.env.ASTRALINKS_DATA || fileURLToPath(new URL('../data/', import.meta.url)),
} = {}) {
  let closing = false
  const addresses = Object.entries(networkInterfaces()).flatMap(([name, items]) =>
    items.filter((a) => a.family === 'IPv4' && !a.internal).map((a) => ({ name, ip: a.address })),
  )
  const lanAddress =
    addresses.find((a) => /^(en0|wlan0|eth0)$/.test(a.name))?.ip ?? addresses[0]?.ip ?? '127.0.0.1'
  const invite = () => 'http://' + lanAddress + ':' + server.address().port + '/?lan=1'
  const app = express()
  app.disable('x-powered-by')
  app.use('/api/rankings', rankings(dataDir))
  app.use(express.static(root, { setHeaders(res, path) {
    res.set('Cache-Control', path.startsWith(resolve(root, 'assets') + '/') ? 'public, max-age=31536000, immutable' : 'no-cache')
  } }))
  app.use((req, res) => res.status(['GET', 'HEAD'].includes(req.method) ? 404 : 405).end())
  const server = createServer(app)
  const sockets = new WebSocketServer({ server, path: '/socket', maxPayload: 256 * 1024 })
  const { table, seats, online, broadcast, end } = createRoom(new GolfTable())
  sockets.on('connection', (socket, request) => {
    socket.on('error', () => socket.terminate())
    // A browser on another site cannot silently take a seat in the round.
    if (request.headers.origin) {
      try {
        if (
          new URL(request.headers.origin).hostname !==
          new URL('http://' + request.headers.host).hostname
        ) {
          socket.close(1008, 'Open the game to join')
          return
        }
      } catch {
        socket.close(1008)
        return
      }
    }
    let seatId = -1
    socket.alive = true
    socket.on('pong', () => {
      socket.alive = true
    })
    const joinDeadline = setTimeout(() => {
      if (seatId < 0) socket.close(1008, 'Join timed out')
    }, 10000)
    socket.on('message', (buffer) => {
      if (buffer.length > 1024 && seatId >= 0) return socket.close(1009)
      let msg
      try {
        msg = JSON.parse(buffer)
      } catch {
        return
      }
      if (!msg || typeof msg !== 'object') return
      if (seatId === -1) {
        if (msg.type !== 'join') return
        if (msg.protocol !== PROTOCOL_VERSION || msg.game !== 'golf') {
          socket.send(JSON.stringify({ type: 'ended', reason: 'updated' }))
          socket.close(1000, 'Reload the game')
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
      if (closing || seatId < 0 || seats[seatId]?.socket !== socket) return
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
  }, 16)
  async function listen() {
    server.listen(port, hostname)
    // ws forwards HTTP listen and error events to the WebSocket server.
    await once(sockets, 'listening')
    return 'http://127.0.0.1:' + server.address().port
  }
  async function close() {
    closing = true
    clearInterval(timer)
    clearInterval(heartbeat)
    for (const seat of seats) clearTimeout(seat?.expiry)
    for (const socket of sockets.clients) socket.terminate()
    sockets.close()
    if (server.listening) {
      await new Promise((done) => {
        server.close(done)
        server.closeAllConnections()
      })
    }
  }
  return { listen, close, invite }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const host = createGolfHost()
  const url = await host.listen()
  console.log('AstraLinks  ' + url + '/')
  if (!process.env.HOST || process.env.HOST === '0.0.0.0') console.log('LAN round  ' + host.invite())
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => host.close())
}
