import { distance, tideline } from './course.js'
import { gradient } from './roll.js'

export const practiceGreen = tideline.holes.find((hole) => hole.layout === 'bog')

// Keep the real tee and pin intact. Moving the tee would alter the terrain.
export const starts = [
  ['Double break', 30, 135],
  ['Warm-up', 6, 8],
  ['Uphill', 18, 30],
  ['Downhill', 12, 195],
  ['Sweeper', 24, 300],
  ['Right turn', 12, 60],
].map(([name, feet, degrees]) => {
  const aim = degrees * Math.PI / 180
  const x = practiceGreen.pin.x - Math.sin(aim) * feet / 3
  const z = practiceGreen.pin.z + Math.cos(aim) * feet / 3
  return { name, feet, ball: { x, z } }
})

// Measure downhill across the ball-to-cup line, independent of camera and aim.
// A positive value means the terrain falls to the golfer's right.
export function greenRead(ball, pin, height) {
  const d = distance(ball, pin)
  if (!d) return { feet: 0, inches: 0, grade: 0, breaks: [0, 0, 0] }
  const dx = (pin.x - ball.x) / d
  const dz = (pin.z - ball.z) / d
  const rise = height(pin.x, pin.z) - height(ball.x, ball.z)
  const breaks = [0, 0, 0]
  for (let i = 0; i < 30; i++) {
    const along = (i + 0.5) * d / 30
    const g = gradient(height, ball.x + dx * along, ball.z + dz * along)
    breaks[Math.floor(i / 10)] += 100 * (g.x * dz - g.z * dx) / 10
  }
  return { feet: d * 3, inches: rise * 36, grade: rise / d * 100, breaks }
}

export function offsetInches(feet, radians) {
  return Math.cos(radians) > 1e-6 ? Math.tan(radians) * feet * 12 : null
}
