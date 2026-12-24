// After npm run build:site, pass chromium or webkit to check a single browser.
import { checkRankedPicker } from './lib/ranked-picker-checks.mjs'
import { chromium, webkit } from 'playwright'
import { openSitePreview } from './lib/site-preview.mjs'

const engines = { chromium, webkit }
const names = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(engines)
const site = await openSitePreview()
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
      await checkRankedPicker(page, site.url)
    } finally {
      await browser.close()
    }
  }
} finally {
  await site.close()
}
