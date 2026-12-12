import { defineConfig } from 'vite'

const proxy = { '/socket': { target: 'http://127.0.0.1:' + (process.env.PORT || 3002), ws: true } }
export default defineConfig({ server: { proxy }, preview: { proxy } })
