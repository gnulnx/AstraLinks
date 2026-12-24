import { ImageLoader, Texture } from 'three'

// A connectivity change can arrive before the failed image's error event.
// Bound retries while online, wake immediately after an outage, and stop
// listening when the hole that needed the asset is no longer in the scene.
export function loadScenery(start, ready) {
  const delays = [500, 1600, 4500]
  let timer,
    attempts = 0,
    disposed = false
  function clear() {
    clearTimeout(timer)
    window.removeEventListener('online', load)
  }
  function cancel() {
    disposed = true
    clear()
  }
  function load() {
    clear()
    start(
      (asset) => {
        if (disposed) return asset.dispose?.()
        clear()
        ready(asset)
      },
      () => {
        if (disposed) return
        window.addEventListener('online', load, { once: true })
        if (navigator.onLine && attempts < delays.length) timer = setTimeout(load, delays[attempts++])
      },
    )
  }
  load()
  return cancel
}

// A neutral pixel keeps grass and rock visible while sharp images download.
// Transparent foliage stays out of the way until its alpha mask is available.
export function sceneTexture(url, color, onLoad) {
  const tile = document.createElement('canvas')
  tile.width = tile.height = 1
  if (color) {
    const ctx = tile.getContext('2d')
    ctx.fillStyle = color
    ctx.fillRect(0, 0, 1, 1)
  }
  const texture = new Texture(tile)
  texture.needsUpdate = true
  const loader = new ImageLoader()
  const cancel = loadScenery(
    (loaded, failed) => loader.load(url, loaded, undefined, failed),
    (image) => {
      texture.removeEventListener('dispose', cancel)
      // Release the one-pixel GPU storage before uploading the larger image.
      texture.dispose()
      texture.image = image
      texture.needsUpdate = true
      onLoad?.()
    },
  )
  texture.addEventListener('dispose', cancel)
  return texture
}
