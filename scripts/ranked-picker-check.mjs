// After npm run build:site, pass chromium or webkit to check a single browser.
import assert from 'node:assert/strict'
import { chromium, webkit } from 'playwright'
import { openSitePreview } from './lib/site-preview.mjs'
import { checkControls } from './lib/phone-checks.mjs'
import { rankedCourses, distance } from '../src/golf/course.js'

const engines = { chromium, webkit }
const names = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(engines)
const site = await openSitePreview()
const controls = '#closeChoices #previous #next #courseDots>button #courseRoutes>button #rankedTeeOff'
try {
  for (const name of names) {
    if (!Object.hasOwn(engines, name)) throw Error('Choose chromium or webkit')
    const engine = engines[name]
    const browser = await engine.launch(engine === chromium ? {
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
      args: ['--enable-unsafe-swiftshader'],
    } : {})
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 740 }, hasTouch: true })
      page.setDefaultTimeout(45000)
      const errors = []
      const writes = []
      page.on('pageerror', (error) => errors.push(error.message))
      page.on('request', (req) => {
        if (req.method() === 'POST') writes.push(req.url())
      })
      // Count actual preview contexts and exercise a device with WebGL unavailable.
      await page.addInitScript(() => {
        const original = HTMLCanvasElement.prototype.getContext
        window.contexts = new Set()
        HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
          if (this.id !== 'rankedView' || kind !== 'webgl2') return original.call(this, kind, ...args)
          if (window.disablePreview) {
            window.attemptedPreview = true
            return null
          }
          const context = original.call(this, kind, ...args)
          if (context) window.contexts.add(context)
          return context
        }
      })
      const selected = () => page.getAttribute('#courseRoutes [aria-pressed=true]', 'value')
      const press = (key) => page.keyboard.press(key)
      await page.goto(site.url + '/?course=timberfull')
      await page.waitForSelector('#playRanked')
      await page.evaluate(() => {
        document.querySelector('#playRanked').click()
        document.querySelector('#closeChoices').click()
      })
      await page.waitForTimeout(450)
      assert.equal(await page.evaluate(() => window.contexts.size), 0, 'closing cancels deferred startup')

      await page.click('#playRanked')
      assert.equal(await selected(), 'timberfull')
      await page.waitForSelector('#rankedView.ready')
      await checkControls(page, controls)
      await press('Enter')
      await press('Space')
      await page.touchscreen.tap(605, 250)
      await page.mouse.move(750, 250)
      await page.mouse.down()
      await page.mouse.move(500, 250, { steps: 3 })
      await page.mouse.up()
      assert.equal(await selected(), 'stock')
      await page.waitForSelector('#rankedView.ready')
      assert.equal(await page.evaluate(() => window.contexts.size), 1, 'one renderer across course changes')
      await press('ArrowRight')
      assert.equal(await selected(), 'full', 'All 18 survives a visit to Coastal Nine')
      await press('Escape')
      await page.waitForSelector('#rankedView', { state: 'detached' })
      await page.waitForFunction(() => [...window.contexts].every((gl) => gl.isContextLost()))
      assert.deepEqual(writes, [])

      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.click('#playRanked')
      assert.equal(await selected(), 'timberfull', 'cancel leaves the clubhouse selection alone')
      const courses = page.locator('#courseDots button')
      assert.deepEqual(await courses.allTextContents(), ['Tideline Links', 'Timberfall Ridge', 'Coastal Nine'])
      const seen = new Set()
      for (let i = 0; i < await courses.count(); i++) {
        await courses.nth(i).click()
        const routes = page.locator('#courseRoutes button')
        for (let j = 0; j < await routes.count(); j++) {
          const button = routes.nth(j)
          const id = await button.getAttribute('value')
          assert.ok(!seen.has(id))
          seen.add(id)
          await button.tap()
          assert.equal(await selected(), id)
          const { holes } = rankedCourses.get(id)
          const par = holes.reduce((sum, h) => sum + h.par, 0)
          const yards = holes.reduce((sum, h) => sum + Math.round(distance(h.tee, h.pin)), 0)
          assert.match(await page.textContent('#courseStats'),
            new RegExp(holes.length + ' holes.*Par ' + par + '.*' + yards.toLocaleString('en-US') + ' yd'))
          const format = await button.textContent()
          const benefit = await page.textContent('#rankedBenefit')
          assert.ok(benefit.includes(holes.length === 18 ? 'all three' : id === 'stock' ? 'Coastal Nine' : format))
          assert.ok((await page.textContent('#rankedTeeOff')).includes(holes.length === 18 ? '18 holes' : format))
        }
      }
      assert.deepEqual(seen, new Set(rankedCourses.keys()))
      await courses.nth(1).click()
      for (const [width, height] of [[390, 844], [320, 568], [750, 340], [568, 320]]) {
        await page.setViewportSize({ width, height })
        await checkControls(page, controls)
      }
      assert.equal(await page.evaluate(() => window.contexts.size), 1, 'reduced motion uses the poster')
      await page.evaluate(() => { window.disablePreview = true })
      await page.emulateMedia({ reducedMotion: 'no-preference' })
      await page.waitForFunction(() => window.attemptedPreview)
      assert.equal(await page.locator('#rankedView').count(), 0)
      assert.match(await page.locator('#poster').evaluate((el) => el.style.backgroundImage), /veil.webp/)
      await page.focus('#poster')
      await press('ArrowDown')
      await press('ArrowLeft')
      await press('Enter')
      assert.equal(await selected(), 'timberback')
      await press('ArrowDown')
      assert.equal(await page.evaluate(() => document.activeElement.id), 'rankedTeeOff')
      assert.deepEqual(writes, [])
      await press('Enter')
      await page.waitForSelector('#chooser', { state: 'hidden' })
      assert.match(await page.textContent('#selectionMode'), /Back 9/)
      assert.deepEqual(errors, [])
      console.log('PASS', engine.name(), 'ranked browsing, all routes, touch, keyboard, preview and fallback')
    } finally {
      await browser.close()
    }
  }
} finally {
  await site.close()
}
