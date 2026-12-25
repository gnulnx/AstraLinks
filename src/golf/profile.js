import { rankedCourses } from './course.js'
import { splitBoards } from './competition.js'
import { guestGolfer, guestKey, saveGuestGolfer } from './guest-golfer.js'
import {
  completeRecovery,
  readPlayerToken,
  recoveryCode,
  registerPlayer,
  requestProfile,
} from './rankings.js'
import { defaultGolfer, golferName, isGolfer, roster } from './roster.js'
import { previewPlayer } from './player-preview.js'
import './profile.css'

const $ = (id) => document.getElementById(id)
const portrait = (id) => '/golf/players/' + id + '.webp'

export function validProfile(data) {
  return (
    typeof data?.name === 'string' &&
    Boolean(data.name) &&
    isGolfer(data.golfer) &&
    Array.isArray(data.bests) &&
    data.bests.every(
      (row) =>
        rankedCourses.has(row?.board) &&
        Number.isInteger(row.score) &&
        row.score > 0 &&
        Number.isInteger(row.rank) &&
        row.rank > 0,
    )
  )
}

function records(rows, showBoard) {
  const records = $('bestRows')
  records.replaceChildren()
  function course(label, ids) {
    const tr = records.insertRow()
    const title = document.createElement('th')
    title.scope = 'row'
    title.textContent = label
    tr.append(title)
    for (const id of ids) {
      const data = rows.find((row) => row.board === id)
      const cell = tr.insertCell()
      if (id === 'stock') cell.colSpan = 3
      const btn = document.createElement('button')
      btn.textContent = data ? String(data.score) : '—'
      const course = rankedCourses.get(id)
      const details = data ? data.score + ' strokes, rank ' + data.rank : 'No score yet'
      btn.setAttribute('aria-label', course.name + ', ' + details + '. View leaderboard')
      if (data) {
        const rank = document.createElement('small')
        rank.textContent = '#' + data.rank
        btn.append(rank)
      }
      btn.onclick = () => showBoard(id)
      cell.append(btn)
    }
  }
  for (const [full, name] of [
    ['full', 'Tideline'],
    ['timberfull', 'Timberfall'],
  ]) {
    const { front, back } = splitBoards(full)
    if (rankedCourses.has(full)) course(name, [front, back, full])
  }
  course('Coastal Nine', ['stock'])
}

export function playerProfile({ boardsEnabled, openBoard, onOpen, onReady }) {
  const dialog = $('playerProfile')
  const header = $('openProfile')
  const choices = $('golferChoices')
  const apply = $('useGolfer')
  const note = $('profileNote')
  const entry = $('profileEntry')
  const input = $('profileInput')
  const token = () => (boardsEnabled ? readPlayerToken() : null)
  let account,
    owner,
    selection,
    preview,
    issue,
    mode,
    busy = false,
    generation = 0
  function selected() {
    const key = token()
    if (!key || issue?.status === 401) return guestGolfer()
    return owner === key && account ? account.golfer : defaultGolfer
  }

  function showIdentity() {
    const name = account?.name
    header.querySelector('img').src = portrait(selected())
    header.querySelector('span').textContent = name || 'Profile'
    header.title = (name || 'Guest') + ' · ' + golferName(selected())
    $('profileName').textContent = name || 'Guest'
    $('playerRecords').hidden = !account || Boolean(mode)
    if (account)
      records(account.bests, (id) => {
        dialog.close()
        openBoard(id)
      })
    $('profileTools').hidden = !boardsEnabled || Boolean(mode)
    $('newNickname').hidden = $('restoreProfile').hidden = Boolean(account || (issue && issue.status !== 401))
    $('backupProfile').hidden = !account
    $('retryProfile').hidden = !issue
  }

  function choose(id) {
    selection = id
    for (const button of choices.children) button.setAttribute('aria-pressed', String(button.value === id))
    $('athleteName').textContent = golferName(id)
    $('athletePoster').src = portrait(id)
    apply.textContent = id === selected() ? 'Done' : 'Use ' + golferName(id)
    if ($('athleteView').dataset.model !== id) preview?.show(id)
  }

  function showEntry(next = '') {
    mode = next
    input.value = ''
    entry.hidden = !mode
    apply.hidden = Boolean(mode)
    showIdentity()
    if (!mode) return
    const create = mode === 'create'
    const backup = mode === 'backup'
    $('profilePrompt').textContent = create
      ? 'Choose a public nickname'
      : backup
        ? 'Your private recovery code'
        : 'Enter your recovery code'
    $('profileHelp').textContent = create
      ? '3–16 letters, numbers or underscores. Your name, scores and Top Shots are public.'
      : backup
        ? 'Save this privately. A new code replaces the old one.'
        : 'Restoring signs out your other device.'
    input.readOnly = backup
    input.maxLength = create ? 16 : 32
    input.minLength = create ? 3 : 32
    $('confirmProfile').hidden = backup
    $('confirmProfile').textContent = create ? 'Create' : 'Restore'
    $('cancelProfile').textContent = backup ? 'Close' : 'Cancel'
    input.focus()
  }

  function setBusy(flag) {
    busy = flag
    for (const button of dialog.querySelectorAll('button:not(#closeProfile)')) button.disabled = flag
  }

  // A read started before an account switch or a save cannot replace a newer choice.
  async function refresh() {
    const key = token()
    const version = ++generation
    if (owner !== key) account = null
    owner = key
    issue = null
    showEntry()
    if (dialog.open) {
      choose(selected())
      note.textContent = key ? 'Checking profile…' : ''
      setBusy(Boolean(key))
    }
    if (!key) {
      setBusy(false)
      return
    }
    try {
      const data = await requestProfile()
      if (!validProfile(data)) throw new Error('Could not read this profile.')
      if (generation !== version || key !== token()) return
      account = data
    } catch (error) {
      if (generation !== version || key !== token()) return
      issue = error
      if (error.status === 401) account = null
    }
    showIdentity()
    setBusy(false)
    if (account) onReady(account.golfer)
    if (dialog.open) {
      choose(selected())
      note.textContent = issue?.message || ''
    }
  }

  for (const id of roster) {
    const button = document.createElement('button')
    button.value = id
    button.textContent = golferName(id)
    const img = document.createElement('img')
    img.alt = ''
    img.src = portrait(id)
    button.prepend(img)
    button.onclick = () => choose(id)
    choices.append(button)
  }

  header.onclick = () => {
    onOpen()
    dialog.showModal()
    try {
      preview = previewPlayer($('athleteView'))
    } catch {
      preview = null
    }
    refresh()
  }
  $('closeProfile').onclick = () => dialog.close()
  dialog.onclose = () => {
    input.value = ''
    preview?.dispose()
    preview = null
  }

  apply.onclick = async () => {
    const key = token()
    if (selection === selected()) return dialog.close()
    if (key !== owner) return refresh()
    if (!key || issue?.status === 401) {
      const saved = saveGuestGolfer(selection)
      showIdentity()
      dialog.close()
      if (!saved) $('message').textContent = 'Browser storage is blocked. Golfer selected for this tab.'
      return
    }
    if (!account) {
      note.textContent = 'Reconnect and retry to save your golfer.'
      return
    }
    const version = ++generation
    const choice = selection
    const matches = (data) => data.name === account?.name && data.golfer === choice
    setBusy(true)
    note.textContent = 'Saving…'
    try {
      let saved
      try {
        saved = await requestProfile(choice)
      } catch (err) {
        // A dropped response may follow a successful write. Reconcile once.
        if (key !== token() || (err.status >= 400 && err.status < 500)) throw err
        saved = await requestProfile()
        if (!matches(saved)) throw err
      }
      if (generation !== version || key !== token()) return
      if (!matches(saved)) throw new Error('Golfer not confirmed. Please retry.')
      account.golfer = choice
      showIdentity()
      dialog.close()
    } catch (err) {
      if (generation === version) note.textContent = err.message
    } finally {
      if (generation === version) setBusy(false)
    }
  }

  $('newNickname').onclick = () => showEntry('create')
  $('restoreProfile').onclick = () => showEntry('restore')
  $('cancelProfile').onclick = () => showEntry()
  $('retryProfile').onclick = refresh
  $('backupProfile').onclick = async () => {
    const version = generation
    setBusy(true)
    try {
      const code = await recoveryCode()
      if (generation !== version || !dialog.open || token() !== owner) return
      showEntry('backup')
      input.value = code
      input.select()
    } catch (err) {
      if (generation === version) note.textContent = err.message
    } finally {
      if (generation === version) setBusy(false)
    }
  }
  entry.onsubmit = async (event) => {
    event.preventDefault()
    if (busy || input.readOnly || owner !== token()) return
    const creating = mode === 'create'
    setBusy(true)
    note.textContent = ''
    try {
      const result = creating
        ? await registerPlayer(input.value.trim(), selection)
        : await completeRecovery(input.value.trim())
      if (result.conflict) {
        dialog.close()
        return openBoard('tideline')
      }
      await refresh()
      if (!result.persisted)
        note.textContent = 'Signed in for this tab. Get a recovery code before you leave.'
    } catch (err) {
      note.textContent = err.message
    } finally {
      setBusy(false)
    }
  }
  window.addEventListener('astralinks-player', () => {
    if (!busy) refresh()
  })
  window.addEventListener('storage', (e) => {
    if ((!token() && e.key === guestKey) || owner !== token()) refresh()
  })
  refresh()
  return { selected }
}
