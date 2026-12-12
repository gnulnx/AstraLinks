import { defineConfig } from 'vite'

const target = 'http://127.0.0.1:' + (process.env.PORT || 3002)
const proxy = { '/api': target, '/socket': { target, ws: true } }
export default defineConfig({
  server: { proxy, fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/data/**'] } },
  preview: { proxy },
})
