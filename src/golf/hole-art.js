// In a local preview a new hole can be playable before its flyover still exists.
export function holeArt({ layout }) {
  const filename = layout + '.webp'
  return import.meta.env.VITE_HOLE_ART.includes(filename)
    ? '/golf/holes/' + filename
    : '/art/tideline-links.webp'
}
