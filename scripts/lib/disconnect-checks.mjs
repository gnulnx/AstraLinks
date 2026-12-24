import assert from 'node:assert/strict'

// Use only the loopback Worker with its own empty database. No live accounts.
export async function checkDisconnects(page, { url, dropNextReply }) {
  assert.equal(new URL(url).hostname, '127.0.0.1')
  page.setDefaultTimeout(35000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(url + '/?course=timberfull')
  let attempts = 0
  const panorama = '**/golf/split-summit.webp'
  await page.route(panorama, (route) =>
    ++attempts === 1 ? route.abort('connectionreset') : route.continue(),
  )
  const recovered = page.waitForResponse((res) => res.url().endsWith('/golf/split-summit.webp') && res.ok())
  await page.tap('#solo')
  await recovered
  assert.equal(attempts, 2)
  await page.unroute(panorama)
  console.log('Reconnected after a lost mountain texture')

  // Drop connectivity after starting the backswing. Solo state must survive
  // a complete shot offline and a reload once the connection returns.
  await page.waitForLoadState('networkidle')
  const box = await page.locator('#swing').boundingBox()
  const tap = () => page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
  await tap()
  await page.context().setOffline(true)
  try {
    await tap()
    await tap()
    await page.waitForFunction(() => document.querySelector('#shotStats').textContent.startsWith('Stroke 2'))
    assert.equal(
      await page.evaluate(() => JSON.parse(localStorage.getItem('astralinks.solo.v1')).round.turn),
      1,
    )
  } finally {
    await page.context().setOffline(false)
  }
  await page.reload()
  await page.tap('#resume')
  await page.waitForSelector('#game')
  assert.match(await page.textContent('#shotStats'), /^Stroke 2/)
  console.log('Resumed a solo round after a swing offline')

  // Let the Worker commit the first Daily swing, then drop its response.
  await page.goto(url)
  await page.tap('#daily')
  await page.fill('#handle', 'Mobile_Test')
  await page.tap('#rankStart')
  await page.waitForSelector('#game')
  const endpoint = '/api/rankings/daily/shot'
  const daily = dropNextReply(endpoint)
  await page.evaluate(() => {
    for (let i = 0; i < 3; i++) document.querySelector('#swing').click()
  })
  const retry = page.getByRole('button', { name: 'Retry', exact: true })
  await retry.waitFor()
  assert.equal(daily.committed?.round?.turn, 1)
  const ack = page.waitForResponse(url + endpoint)
  await retry.tap()
  const saved = await (await ack).json()
  assert.deepEqual(saved.round, daily.committed.round)
  await page.reload()
  await page.tap('#daily')
  await page.getByRole('button', { name: 'Resume daily' }).tap()
  await page.waitForSelector('#game')
  assert.match(await page.textContent('#shotStats'), /^Stroke 2/)
  console.log('Daily retry after a lost acknowledgement counted one swing')

  // Lose a ranked hole checkpoint after commit. Retry exactly the original
  // inputs and verify the authoritative progress when reopening the board.
  const ranked = dropNextReply('/api/rankings/timberfall/hole')
  const result = await page.evaluate(async () => {
    const request = async (path, body) => {
      const response = await fetch('/api/rankings/timberfall' + path, {
        method: body ? 'POST' : 'GET',
        signal: AbortSignal.timeout(15000),
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + localStorage.getItem('astralinks.player'),
        },
        body: body && JSON.stringify(body),
      })
      if (!response.ok) throw Error('Ranked status ' + response.status)
      return response.json()
    }
    const { ticket } = await request('/start', {})
    const shots = Array(12).fill({ aim: 0, club: 5, timing: 0, power: 0.001 })
    const payload = { ticket, index: 0, shots }
    const lost = await request('/hole', payload).then(
      () => false,
      () => true,
    )
    const { checkpoint } = await request('/hole', payload)
    const { activeRound } = await request('')
    return { lost, checkpoint, completed: activeRound.completedHoles }
  })
  assert.ok(result.lost)
  assert.equal(ranked.committed?.checkpoint?.completedHoles, 1)
  assert.deepEqual(result.checkpoint, ranked.committed.checkpoint)
  assert.equal(result.completed, 1)
  assert.deepEqual(errors, [])
  console.log('Timberfall ranked retry preserved one completed hole')
}
