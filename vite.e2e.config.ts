import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

/**
 * Конфиг только для E2E-теста: dev-сервер на 4173 с прокси /api на тестовый сервер (4174).
 * В обычном dev-сервере прокси идёт на 3000 — см. vite.config.ts.
 */
export default defineConfig({
  base: './',
  plugins: [react()],
  server: { port: 4173, strictPort: true, proxy: { '/api': 'http://127.0.0.1:4174' } },
})
