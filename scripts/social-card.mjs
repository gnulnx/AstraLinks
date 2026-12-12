// Capture the game's own artwork and wordmark at link-preview dimensions.
import { chromium } from 'playwright'
import { preview } from 'vite'

const server = await preview({ preview: { host: '127.0.0.1', port: 0, open: false } })
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } })
  await page.goto('http://127.0.0.1:' + server.httpServer.address().port + '/', {
    waitUntil: 'networkidle',
  })
  await page.addStyleTag({
    content: `
    header, #selection, .arcade-list, .key-strip, .seabirds { display:none !important }
    #vista {background-position:center 54%}
    .title-side {margin:0 0 0 8%;padding:132px 0 0}
    .logotype {font-size:111px}
    .title-side::after {
      content: 'COASTAL GOLF     /     MAINE'; color:#ffda7a; font:700 25px "Barlow Condensed";
      letter-spacing:.23em; text-shadow:2px 3px 2px #002934;
      display:block; margin:65px 0 0 15px;
    }
  `,
  })
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: 'public/art/astralinks.jpg', quality: 91 })
} finally {
  await browser.close()
  server.httpServer.close()
}
