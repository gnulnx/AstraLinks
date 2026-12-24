// The rank is for the player's best. Show today's actual strokes separately
// so a great nine can stand out even when the total misses an old record.
export function rankedCard(wrap) {
  const box = document.createElement('section')
  box.className = 'ranked-results'
  box.setAttribute('aria-label', 'Ranked results')
  box.setAttribute('aria-live', 'polite')
  wrap.querySelector('.card-summary').after(box)
  function pending(message) {
    box.textContent = message
  }
  function error(message, retry) {
    const button = document.createElement('button')
    button.textContent = 'Retry'
    button.onclick = retry
    box.replaceChildren(message + ' ', button)
  }
  function posted(name, entries, { openBoard, preview } = {}) {
    const title = document.createElement('strong')
    title.textContent = (preview ? 'Front 9 posted' : 'Score posted') + '  ·  ' + name
    box.replaceChildren(title)
    for (const entry of entries) {
      const { id, label, strokes, score, rank, improved } = entry
      const line = document.createElement('button')
      line.type = 'button'
      line.value = id
      line.className = 'ranked-result'
      const best = improved ? 'New best' : 'Best ' + score
      const action = preview ? 'Show' : 'Open'
      line.setAttribute('aria-label', label + ', ' + strokes + ' strokes, ' + best +
        ', best ranks #' + rank + '. ' + action + ' ' + label + ' standings')
      for (const value of [label, strokes, best, '#' + rank]) {
        const cell = document.createElement('span')
        cell.textContent = value
        line.append(cell)
      }
      if (improved) line.classList.add('new-best')
      box.append(line)
      if (preview) {
        // At the turn, never leave the round or disturb the Next hole action.
        const list = document.createElement('ol')
        list.hidden = true
        line.setAttribute('aria-expanded', 'false')
        line.onclick = async () => {
          list.hidden = !list.hidden
          line.setAttribute('aria-expanded', String(!list.hidden))
          if (list.hidden || list.childElementCount) return
          list.textContent = 'Loading standings…'
          try {
            const { rows } = await preview(id)
            const leaders = rows.slice(0, 5).map((row) => {
              const item = document.createElement('li')
              item.textContent = '#' + row.rank + '  ' + row.name
              const score = document.createElement('b')
              score.textContent = row.score
              item.append(score)
              return item
            })
            list.replaceChildren(...leaders)
          } catch {
            list.textContent = 'Standings unavailable. Reopen to retry.'
          }
        }
        box.append(list)
      } else {
        line.onclick = () => openBoard(id)
      }
    }
  }
  return { pending, error, posted }
}
