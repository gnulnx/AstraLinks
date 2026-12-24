// A full round can post to its two physical nines. Standalone nines never
// contribute to a full-round score or to one another.
export function splitBoards(id) {
  if (id === 'full') return { front: 'tideline', back: 'back' }
  if (id === 'timberfull') return { front: 'timberfall', back: 'timberback' }
}
