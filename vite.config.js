import { readFileSync, readdirSync } from 'node:fs'
import { localFeatures } from './features.js'
import { defineConfig } from 'vite'

const target = 'http://127.0.0.1:' + (process.env.PORT || 3002)
const proxy = { '/api': target, '/socket': { target, ws: true } }
const notices = [
  'LICENSE',
  'node_modules/three/LICENSE',
  ...['barlow', 'barlow-condensed', 'archivo-black', 'space-mono'].map(
    (name) => 'node_modules/@fontsource/' + name + '/LICENSE',
  ),
]
export default defineConfig(({ mode }) => {
  const features = localFeatures(mode)
  return {
    define: {
      'import.meta.env.VITE_HOLE_ART': JSON.stringify(readdirSync('public/golf/holes')),
      'import.meta.env.VITE_LAN': JSON.stringify(features.lan),
      'import.meta.env.VITE_BUILDER': JSON.stringify(features.builder),
      'import.meta.env.VITE_SHARE_ORIGIN': JSON.stringify(
        process.env.ASTRALINKS_PUBLIC_ORIGIN
          ? new URL(process.env.ASTRALINKS_PUBLIC_ORIGIN).origin
          : '',
      ),
      'import.meta.env.VITE_STATIC_ONLY': JSON.stringify(mode === 'standalone' ? '1' : '0'),
    },
    plugins: [
      {
        name: 'astralinks-release',
        transformIndexHtml(html) {
          html = html.replace(
            /<!-- local:(lan|builder) -->([\s\S]*?)<!-- endlocal -->/g,
            (_, feature, content) => (features[feature] ? content : ''),
          )
          if (!features.builder) html = html.replace(' or design your own course', '')
          const origin = process.env.ASTRALINKS_PUBLIC_ORIGIN
          if (!origin) return html
          const url = new URL(origin)
          if (!['http:', 'https:'].includes(url.protocol))
            throw Error('Expected HTTP(S) public origin')
          return html.replaceAll(
            'content="/art/astralinks.jpg"',
            'content="' + url.origin + '/art/astralinks.jpg"',
          )
        },
        generateBundle() {
          this.emitFile({
            type: 'asset',
            fileName: 'LICENSES.txt',
            source: notices.map((name) => name + '\n\n' + readFileSync(name, 'utf8')).join('\n\n'),
          })
        },
      },
    ],
    server: { proxy, fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/data/**'] } },
    preview: { proxy },
  }
})
