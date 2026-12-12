import { randomUUID } from 'node:crypto'
import { tideline } from '../src/golf/course.js'
import { newRound, takeShot, nextHole } from '../src/golf/round.js'

export class GolfTable {
  constructor() {
    this.mode = 'golf'
    this.reset()
  }
  reset() {
    this.match = randomUUID()
    this.phase = 'waiting'
    this.course = tideline
    this.round = null
    this.flight = null
  }
  start() {
    this.round ??= newRound(this.course, 2)
    this.phase = 'ready'
  }
  pause() {
    /* Turns require two connected seats. The current shot can finish unattended. */
  }
  command(seat, msg) {
    const r = this.round
    if (
      !r ||
      this.flight ||
      msg.match !== this.match ||
      msg.turn !== r.turn ||
      this.phase !== 'ready'
    )
      return false
    if (msg.type === 'next' && seat === 0 && nextHole(this.course, r)) {
      if (r.stage === 'finished') this.phase = 'finished'
      return true
    }
    if (msg.type !== 'swing' || seat !== r.active) return false
    const shot = takeShot(this.course, r, msg)
    if (!shot) return false
    this.flight = { shot, start: performance.now() }
    return true
  }
  settle(now) {
    if (!this.flight || now < this.flight.start + this.flight.shot.duration)
      return false
    this.flight = null
    return true
  }
  snapshot(online) {
    return {
      type: 'golf',
      phase: this.round && !online.every(Boolean) ? 'offline' : this.phase,
      match: this.match,
      round: this.round,
      shot: this.flight?.shot,
      elapsed: this.flight ? performance.now() - this.flight.start : 0,
    }
  }
}
