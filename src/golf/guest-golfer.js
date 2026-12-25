import { safeStorage } from './progress.js'
import { defaultGolfer, isGolfer } from './roster.js'

export const guestKey = 'astralinks.guest-golfer'
let sessionChoice

export function guestGolfer() {
  if (sessionChoice) return sessionChoice
  try {
    const saved = safeStorage()?.getItem(guestKey)
    if (isGolfer(saved)) return saved
  } catch {}
  return defaultGolfer
}

export function saveGuestGolfer(id) {
  if (!isGolfer(id)) return false
  sessionChoice = id
  try {
    const store = safeStorage()
    if (!store) return false
    store.setItem(guestKey, id)
    sessionChoice = undefined
    return true
  } catch {
    return false
  }
}
