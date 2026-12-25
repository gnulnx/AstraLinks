import { chromium, webkit, devices } from 'playwright'
import { openSitePreview } from './lib/site-preview.mjs'
import { checkPhone } from './lib/phone-checks.mjs'
import { checkDisconnects } from './lib/disconnect-checks.mjs'
import { checkRankedPicker } from './lib/ranked-picker-checks.mjs'
import { checkRankedCards } from './lib/ranked-card-checks.mjs'
import { checkProfile } from './lib/profile-checks.mjs'

const engines = {
  chromium: { type: chromium, device: 'Pixel 7', sizes: [[412, 839], [360, 740], [360, 640], [780, 360]] },
  webkit: { type: webkit, device: 'iPhone 14', sizes: [[390, 844], [390, 664], [320, 568], [750, 340]] },
}
for (const name of process.argv.length > 2 ? process.argv.slice(2) : Object.keys(engines)) {
  const preview = await openSitePreview({ allowWrites: true })
  try {
    if (!Object.hasOwn(engines, name)) throw new Error('Choose chromium or webkit')
    const { type, device, sizes } = engines[name]
    const browser = await type.launch(name === 'chromium' ? {
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
      args: ['--enable-unsafe-swiftshader'],
    } : {})
    try {
      console.log(name, device, 'touch emulation on the built Sites client and Worker')
      const page = await browser.newPage(devices[device])
      await checkPhone(page, preview.url, sizes, 'test-results/phones/' + name)
      await page.close()
      const player = await browser.newPage(devices[device])
      await checkProfile(player, preview, sizes)
      await player.close()
      const picker = await browser.newPage({ viewport: { width: 1280, height: 740 }, hasTouch: true })
      await checkRankedPicker(picker, preview.url)
      await picker.close()
      const ranked = await browser.newPage(devices[device])
      await checkRankedCards(ranked, preview)
      await ranked.close()
      await checkDisconnects(await browser.newPage(devices[device]), preview)
    } finally {
      await browser.close()
    }
  } finally {
    await preview.close()
  }
}
