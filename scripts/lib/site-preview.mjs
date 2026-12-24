import { once } from 'node:events'
import { readdirSync, readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import express from 'express'
import { makeD1Shim } from './d1-shim.mjs'

// Exercise the built Sites HTML, assets and rankings API without a live database.
// Only the disconnect tests need writes. Never proxy a request upstream.
export async function openSitePreview({ allowWrites = false } = {}) {
  const root = new URL(process.env.ASTRALINKS_SITE_BUILD === '1' ? '../../dist/' : '../../dist-site/', import.meta.url)
  const { default: worker } = await import(new URL('server/index.js', root))
  const db = new DatabaseSync(':memory:')
  const migrations = new URL('../../drizzle/', import.meta.url)
  for (const name of readdirSync(migrations).filter((file) => file.endsWith('.sql')).sort())
    db.exec(readFileSync(new URL(name, migrations), 'utf8'))
  const DB = makeD1Shim(db)
  const app = express()
  let drop
  app.use(express.static(fileURLToPath(new URL('client/', root)), { index: false }))
  if (allowWrites) app.use('/api/rankings', express.raw({ type: 'application/json', limit: '32kb' }))
  app.use(async (req, res) => {
    if (req.method !== 'GET' && !(allowWrites && req.method === 'POST')) return res.sendStatus(405)
    const request = new Request(url + req.originalUrl, { method: req.method, headers: req.headers, body: req.body })
    const response = await worker.fetch(request, { DB })
    const body = await response.text()
    if (drop && req.method === 'POST' && req.path === drop.path && response.ok) {
      // Cut the loopback socket *after* the Worker commits. Chromium can
      // stall a same-URL retry while Playwright removes a one-shot route.
      drop.committed = JSON.parse(body)
      drop = undefined
      // Flush the start of the response first. Some browsers transparently
      // retry a reused socket that closes before receiving any bytes.
      res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) })
      return res.write('{', () => res.destroy())
    }
    res.status(response.status).set(Object.fromEntries(response.headers)).send(body)
  })
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + server.address().port
  return {
    url,
    dropNextReply(path) {
      if (!allowWrites || drop) throw Error('Expected a writable preview with no pending disconnect')
      drop = { path }
      return drop
    },
    async close() {
      await new Promise((resolve) => server.close(resolve))
      db.close()
    },
  }
}
