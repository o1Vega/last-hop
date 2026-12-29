/**
 * E2E: реальный сервер Fastify + реальный Vite (dev-режим) по HTTP, как их видит браузер.
 * Проверяем прокси /api через Vite, контракт /explain (200 либо задокументированные 429/502/503),
 * жизненный цикл марков PUT→GET и 404 для неизвестного файла.
 *
 * Тест медленный (~15–30 c): поднимает два процесса, поэтому живёт отдельно от unit-тестов,
 * но входит в `npm test`.
 */
import { execSync, spawn, type ChildProcess } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const root = path.resolve(import.meta.dirname, '..')
const marksDir = path.join('/tmp', 'last-hop-e2e-marks')
// localhost, а не 127.0.0.1: Vite на macOS может слушать IPv6-петлю.
const API = 'http://localhost:4173' // Vite-прокси (браузер видит именно его)
const SERVER = 'http://localhost:4174'

const procs: ChildProcess[] = []

/** Убить процесс и, если он лидер группы, всю группу (vite порождает esbuild-детей). */
function killProcess(pid: number) {
  for (const sig of ['SIGTERM', 'SIGKILL'] as const) {
    try { process.kill(-pid, sig) } catch { /* не лидер группы */ }
    try { process.kill(pid, sig) } catch { /* уже мёртв */ }
  }
}

/** Свободить порты от осиротевших процессов прошлых запусков (strictPort не даёт сдвинуться). */
function freePorts(ports: number[]) {
  for (const port of ports) {
    let pids: string
    try { pids = execSync(`lsof -ti :${port}`, { encoding: 'utf8' }) } catch { continue }
    for (const raw of pids.trim().split('\n').filter(Boolean)) {
      const pid = Number(raw)
      if (pid) for (const sig of ['SIGKILL'] as const) { try { process.kill(pid, sig) } catch { /* уже мёртв */ } }
    }
  }
}

/** Поднять процесс и ждать, пока порт начнёт отвечать на HTTP (любой статус = порт жив). */
const up = (name: string, args: string[], port: number, extra: Record<string, string> = {}) =>
  new Promise<void>((resolve, reject) => {
    const start = Date.now()
    const p = spawn(process.execPath, args, {
      cwd: root,
      stdio: 'pipe',
      detached: true, // отдельная группа: убираем и vite, и его esbuild-детей
      env: { ...process.env, PORT: String(port), ...extra },
    })
    procs.push(p)
    let out = ''
    p.stdout.on('data', (d) => { out += String(d) })
    p.stderr.on('data', (d) => { out += String(d) })
    let settled = false
    const fail = (msg: string) => {
      if (settled) return
      settled = true
      if (p.pid != null) killProcess(p.pid)
      reject(new Error(`${name}: ${msg}\n${out.slice(-1500)}`))
    }
    p.on('error', (e) => fail(String(e)))
    p.on('exit', (code) => { if (!settled) fail(`вышел досрочно (код ${code})`) })
    const tick = async () => {
      try {
        const r = await fetch(`http://localhost:${port}/`, { signal: AbortSignal.timeout(1000) })
        // Любой HTTP-ответ (даже 404) означает, что порт слушает.
        if (r.status) { settled = true; resolve(); return }
      } catch { /* ещё не готов */ }
      if (Date.now() - start > 60_000) return fail('таймаут 60 c')
      setTimeout(tick, 300)
    }
    setTimeout(tick, 500)
  })

const facts = {
  id: 'ACC0001', name: 'АКЦЕНТ ТРЕЙД', score: 90, level: 'high',
  role: 'счёт-посредник',
  received: { count: 12, total: 4_200_000 }, sent: { count: 11, total: 4_150_000 },
  first: '2026-10-02 09:14:00', last: '2026-11-18 20:05:00',
  reasons: ['Вступил в цепочку из 4 счетов на сумму 1 900 000 ₸.'],
  neighbours: [
    { id: 'ACC0002', score: 88, role: 'сборный счёт' },
    { id: 'ACC0003', score: 75, role: 'транзитный счёт' },
  ],
  recent: [
    { id: 'T000001', time: '2026-10-02 09:14:00', from: 'ACC0002', to: 'ACC0001', amount: 1_200_000, score: 88, channel: 'card', city: 'Актобе' },
  ],
  caseShort: 'Цепочка из 4 счетов, 1 900 000 ₸, 42 мин',
}

beforeAll(async () => {
  freePorts([4173, 4174])
  await new Promise((r) => setTimeout(r, 300))
  rmSync(marksDir, { recursive: true, force: true })
  mkdirSync(marksDir, { recursive: true })
  await up('server', [path.join(root, 'node_modules/.bin/tsx'), 'server/src/index.ts'], 4174, { MARKS_DIR: marksDir })
  await up('vite', [path.join(root, 'node_modules/.bin/vite'), '--config', 'vite.e2e.config.ts'], 4173)
}, 120_000)

afterAll(async () => {
  for (const p of procs) if (p.pid != null) killProcess(p.pid)
  await new Promise((r) => setTimeout(r, 600))
})

describe('E2E: браузер → Vite → сервер', () => {
  it('главная страница отдаёт HTML приложения', async () => {
    const r = await fetch(API + '/')
    expect(r.status).toBe(200)
    const html = await r.text()
    expect(html).toContain('Last Hop')
  })

  it('/api/health проходит через прокси', async () => {
    const r = await fetch(API + '/api/health')
    expect(r.status).toBe(200)
    const d = (await r.json()) as { ok: boolean; llm: boolean }
    expect(d.ok).toBe(true)
    expect(d.llm).toBe(true)
  })

  it('марки: PUT → GET возвращает то, что сохранили', async () => {
    const file = 'e2e-demo.csv'
    const marks = { 'case:ACC0001': { status: 'check' as const, note: 'e2e' }, 'account:ACC0002': { status: 'clear' as const, note: '' } }
    const put = await fetch(`${API}/api/marks/${encodeURIComponent(file)}`, {
      method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ marks }),
    })
    expect(put.status).toBe(200)
    const get = await fetch(`${API}/api/marks/${encodeURIComponent(file)}`)
    expect(get.status).toBe(200)
    const d = (await get.json()) as { marks: typeof marks }
    expect(d.marks['case:ACC0001']).toEqual(marks['case:ACC0001'])
    expect(d.marks['account:ACC0002']).toEqual(marks['account:ACC0002'])
    // Файл на месте: имя — SHA-256 отпечатка (см. store.ts), поэтому ищем единственный .json в каталоге
    const { readdirSync } = await import('node:fs')
    expect(readdirSync(marksDir).filter((f) => f.endsWith('.json'))).toHaveLength(1)
  })

  it('GET марков неизвестного файла → 404', async () => {
    const r = await fetch(`${API}/api/marks/${encodeURIComponent('nope-' + Date.now() + '.csv')}`)
    expect(r.status).toBe(404)
  })

  it('PUT марков с битым телом или плохим статусом → 400', async () => {
    const badBody = await fetch(`${API}/api/marks/bad.json`, { method: 'PUT', body: 'not json' })
    expect(badBody.status).toBe(400)
    const badStatus = await fetch(`${API}/api/marks/bad2.json`, {
      method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ marks: { 'k:1': { status: 'skip', note: '' } } }),
    })
    expect(badStatus.status).toBe(400)
  })

  it('/explain отвечает по контракту: 200 с текстом или задокументированная ошибка', async () => {
    const r = await fetch(API + '/api/explain', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ lang: 'ru', facts }),
    })
    // 200 — ответ LLM; 429 — лимит; 502 — LLM недоступен/ошибка; 503 — не настроен.
    expect([200, 429, 502, 503]).toContain(r.status)
    if (r.status === 200) {
      const d = (await r.json()) as { text: string }
      expect(typeof d.text).toBe('string')
      expect(d.text.length).toBeGreaterThan(40)
    } else {
      const d = (await r.json()) as { error: string }
      expect(typeof d.error).toBe('string')
    }
  }, 60_000)

  it('/explain без тела → 400', async () => {
    const r = await fetch(API + '/api/explain', { method: 'POST' })
    expect(r.status).toBe(400)
  })

  it('прямой доступ к серверу (без Vite) тоже работает', async () => {
    const r = await fetch(SERVER + '/api/health')
    expect((await r.json()).ok).toBe(true)
  })
})
