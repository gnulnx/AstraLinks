// Keep the whole round, including its overlay, in the fullscreen element.
export function roundDisplay(game, toggle) {
  const full = () => document.fullscreenElement === game || game.classList.contains('expanded')
  function sync() {
    const active = full()
    toggle.setAttribute('aria-pressed', String(active))
    const label = active ? 'Exit full screen' : 'Full screen'
    toggle.setAttribute('aria-label', label)
    toggle.title = label + ' (F)'
    document.documentElement.classList.toggle('round-expanded', game.classList.contains('expanded'))
  }
  function exit() {
    game.classList.remove('expanded')
    if (document.fullscreenElement === game) document.exitFullscreen().catch(sync)
    sync()
  }
  async function change() {
    if (full()) return exit()
    try {
      await game.requestFullscreen()
    } catch {
      // Embedded browsers and phones can disallow element fullscreen.
      if (!game.hidden) game.classList.add('expanded')
    }
    sync()
  }
  document.addEventListener('fullscreenchange', sync)
  toggle.onclick = change
  return { change, exit, full }
}

export function clubPicker(button, list, clubs, choose) {
  const yardage = yards => (yards < 10 ? yards.toFixed(1) : Math.round(yards)) + ' yd'
  const items = clubs.map(({ name, yards }, index) => {
    const option = document.createElement('button')
    const range = document.createElement('span')
    range.textContent = yards + ' yd'
    option.append(name, range)
    option.onclick = () => {
      close(true)
      choose(index)
    }
    return option
  })
  list.append(...items)
  function close(restore = false) {
    list.hidden = true
    button.setAttribute('aria-expanded', 'false')
    if (restore) button.focus({ preventScroll: true })
  }
  function open() {
    list.hidden = false
    button.setAttribute('aria-expanded', 'true')
    items[button.value].focus({ preventScroll: true })
  }
  button.onclick = () => (list.hidden ? open() : close())
  const bag = button.parentElement
  document.addEventListener('pointerdown', (e) => {
    if (!list.hidden && !bag.contains(e.target)) close()
  })
  bag.addEventListener('focusout', (e) => {
    if (!bag.contains(e.relatedTarget)) close()
  })
  bag.addEventListener('keydown', (e) => {
    const index = items.indexOf(e.target)
    if (index === -1) return
    if (e.key === 'Escape') close(true)
    else if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
      items[(index + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus()
    } else return
    e.preventDefault()
    e.stopPropagation()
  })
  return {
    close,
    select(index, ranges) {
      button.value = index
      button.dataset.kind = index < 2 ? 'wood' : index === 5 ? 'putter' : 'iron'
      button.querySelector('#clubName').textContent = clubs[index].name
      button.querySelector('#clubRange').textContent = yardage(ranges[index])
      items.forEach((item, i) => {
        item.setAttribute('aria-pressed', String(index === i))
        item.lastElementChild.textContent = yardage(ranges[i])
      })
    },
  }
}
