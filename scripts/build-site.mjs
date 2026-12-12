import { build } from 'vite'
import { readFileSync, rmSync } from 'node:fs'

// A Sites checkout builds the browser and Worker together. Keep local host
// output separate so a preview build cannot replace the running game's files.
const root = process.env.ASTRALINKS_SITE_BUILD === '1' ? 'dist' : 'dist-site'
await build({ mode: 'sites', build: { outDir: root + '/client', emptyOutDir: true } })
const html = readFileSync(root + '/client/index.html', 'utf8')
if (/id="(lan|editor|builder|holePreview)"/.test(html))
  throw Error('Local controls in hosted build')
rmSync(root + '/client/index.html')
await build({
  configFile: false,
  publicDir: false,
  mode: 'sites',
  define: { __CLUBHOUSE_HTML__: JSON.stringify(html) },
  build: {
    outDir: root + '/server',
    emptyOutDir: true,
    target: 'es2022',
    lib: { entry: 'sites/worker.js', formats: ['es'], fileName: () => 'index.js' },
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
})
