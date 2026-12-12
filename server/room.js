import { WebSocket } from 'ws'

export function createRoom(table, onEnd = () => {}) {
  const seats = [null, null]
  const online = () => seats.map((s) => s?.socket?.readyState === WebSocket.OPEN)
  function broadcast() {
    const packet = table.snapshot(online())
    const state = JSON.stringify(packet)
    for (const seat of seats)
      if (seat?.socket?.readyState === WebSocket.OPEN)
        seat.socket.send(state)
    if (packet.phase === 'finished') end('finished')
  }
  function end(reason) {
    const members = seats.splice(0, 2, null, null)
    onEnd()
    table.reset()
    for (const seat of members) {
      if (!seat) continue
      clearTimeout(seat.expiry)
      if (seat.socket?.readyState === WebSocket.OPEN) {
        seat.socket.send(JSON.stringify({ type: 'ended', reason }))
        seat.socket.close(1000, 'Match ended')
      }
    }
  }
  return { table, seats, online, broadcast, end }
}
