import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

// Обычная сборка кладёт сайт в dist. `vite build --mode single` собирает всё в один HTML-файл.
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: mode === 'single' ? [react(), viteSingleFile()] : [react()],
  // Сервер напарника в разработке: запросы /api уходят на порт 3000.
  server: { proxy: { '/api': 'http://localhost:3000' } },
  build: mode === 'single' ? { outDir: 'dist-single' } : {},
  // E2E-тест поднимает реальные vite и сервер, поэтому таймауты длиннее.
  test: { hookTimeout: 90_000, testTimeout: 90_000 },
}))
