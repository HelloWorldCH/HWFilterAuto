import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// In development /api/ninja/* goes straight to poe.ninja. On Vercel the same URLs are served by
// api/ninja.js (see vercel.json), which adds CDN caching.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      '/api/ninja': {
        target: 'https://poe.ninja',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/ninja/, '/poe2/api'),
        headers: { 'User-Agent': 'HWFilterAuto-web-dev/0.1' },
      },
    },
  },
  test: {
    include: ['src/**/*.test.ts', 'api/**/*.test.js'],
  },
})
