/** Тесты HTTP-роутов: Fastify.inject() — сервер не поднимается, реальный ИИ не вызывается. */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildApp } from '../src/index'
import type { Config } from '../src/config'

const dir = await mkdtemp(path.join(tmpdir(), 'last-hop-app-'))
afterAll(async () => { await rm(dir, { recursive: true, force: true }) })

const cfg: Config = {
  port: 0, host: '127.0.0.1',
  llmBase: 'http://127.0.0.1:1/v1', llmKey: 'test-key', llmModel: 'stub-model', llmTimeoutMs: 1000,
  corsOrigin: '*', marksDir: dir,
  explainMax: 1000, explainWindowMs: 60_000, bodyLimit: 256 * 1024,
}

/** facts как строит их src/engine/ask.ts: факты одного счёта. */
const facts = {
  account: 'ACC0127', risk: 99, role: 'транзитный счёт', reasons: ['Цепочка'],
  received: { transfers: 5, sum: 500000 }, sent: { transfers: 4, sum: 480000 },
  summary: 'ACC0127: риск 99 из 100.',
  cases: [{ title: 'Цепочка', story: 'Деньги ушли через 3 счёта за 78 минут', checks: ['Позвонить'], transactions: [] }],
  transactions: [
    { id: 'T000001', time: '01.11 00:25', from: 'ACC0041', to: 'ACC0145', amount: 2670, channel: 'карта', city: 'Алматы', risk: 12, reasons: [] },
    { id: 'T000042', time: '01.11 02:10', from: 'ACC0127', to: 'ACC0188', amount: 250000, channel: 'карта', city: 'Алматы', risk: 92, reasons: ['Цепочка'] },
  ],
}

describe('GET /api/health', () => {
  it('отвечает ok и показывает, что ключ задан', async () => {
    const app = buildApp(cfg)
    const r = await app.inject({ method: 'GET', url: '/api/health' })
    expect(r.statusCode).toBe(200)
    expect(r.json()).toEqual({ ok: true, llm: true, model: 'stub-model' })
    await app.close()
  })
})

describe('POST /api/explain', () => {
  let app: ReturnType<typeof buildApp>
  let calls: { prompt: string }[]
  beforeAll(async () => {
    calls = []
    app = buildApp(cfg, async (prompt) => {
      calls.push({ prompt })
      return 'Деньги ушли через T000042. Возможно, это взаимный расчёт. Сначала позвоните владельцу.'
    })
    await app.ready()
  })
  afterAll(async () => { await app.close() })

  it('400: плохой lang', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/explain', payload: { lang: 'fr', facts } })
    expect(r.statusCode).toBe(400)
  })

  it('400: нет facts', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/explain', payload: { lang: 'ru' } })
    expect(r.statusCode).toBe(400)
  })

  it('200: возвращает текст, промпт собран той же promptFrom', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/explain', payload: { lang: 'ru', facts } })
    expect(r.statusCode).toBe(200)
    expect(r.json()).toEqual({ text: 'Деньги ушли через T000042. Возможно, это взаимный расчёт. Сначала позвоните владельцу.' })
    expect(calls.length).toBe(1)
    const p = calls[0]!.prompt
    expect(p).toContain('You help a bank analyst')
    expect(p).toContain('Write in Russian')
    expect(p).toContain('"account":"ACC0127"')
    expect(p).toContain('T000042')
  })

  it('запрашивает казахский язык для lang=kk', async () => {
    await app.inject({ method: 'POST', url: '/api/explain', payload: { lang: 'kk', facts } })
    expect(calls.at(-1)!.prompt).toContain('Write in Kazakh')
  })

  it('ошибку ЛЛМ limit превращает в 429', async () => {
    const app2 = buildApp(cfg, async () => {
      const { LLMError } = await import('../src/llm')
      throw new LLMError('limit', '429')
    })
    const r = await app2.inject({ method: 'POST', url: '/api/explain', payload: { lang: 'ru', facts } })
    expect(r.statusCode).toBe(429)
    expect(r.json()).toEqual({ error: 'limit' })
    await app2.close()
  })

  it('нет ключа — 503, а не 500', async () => {
    const app3 = buildApp({ ...cfg, llmKey: '' })
    const r = await app3.inject({ method: 'POST', url: '/api/explain', payload: { lang: 'ru', facts } })
    expect(r.statusCode).toBe(503)
    expect(r.json()).toEqual({ error: 'no_key' })
    await app3.close()
  })
})

describe('GET/PUT /api/marks/:file', () => {
  let app: ReturnType<typeof buildApp>
  const file = '78:1000:T000001:T000999:12345678'
  beforeAll(async () => {
    app = buildApp(cfg)
    await app.ready()
  })
  afterAll(async () => { await app.close() })

  it('GET без сохранённых решений — 404', async () => {
    const r = await app.inject({ method: 'GET', url: `/api/marks/${encodeURIComponent(file)}` })
    expect(r.statusCode).toBe(404)
  })

  it('PUT сохраняет, GET возвращает то же самое', async () => {
    const marks = {
      '1': { status: 'check', note: 'позвонить владельцу', done: [0, 2] },
      'acc:ACC0127': { status: 'clear', note: '' },
    }
    const put = await app.inject({ method: 'PUT', url: `/api/marks/${encodeURIComponent(file)}`, payload: { marks } })
    expect(put.statusCode).toBe(200)
    expect(put.json()).toEqual({ marks })

    const get = await app.inject({ method: 'GET', url: `/api/marks/${encodeURIComponent(file)}` })
    expect(get.statusCode).toBe(200)
    expect(get.json()).toEqual({ marks })
  })

  it('PUT заменяет запись целиком', async () => {
    const put = await app.inject({ method: 'PUT', url: `/api/marks/${encodeURIComponent(file)}`, payload: { marks: { 'acc:ACC0127': { status: 'check', note: '' } } } })
    expect(put.statusCode).toBe(200)
    const get = await app.inject({ method: 'GET', url: `/api/marks/${encodeURIComponent(file)}` })
    expect(get.json()).toEqual({ marks: { 'acc:ACC0127': { status: 'check', note: '' } } })
  })

  it('400: недопустимый ключ файла (пробел не проходит проверку)', async () => {
    const r = await app.inject({ method: 'GET', url: `/api/marks/${encodeURIComponent('bad key')}` })
    expect(r.statusCode).toBe(400)
  })

  it('400: кривое тело PUT', async () => {
    const r = await app.inject({ method: 'PUT', url: `/api/marks/${encodeURIComponent(file)}`, payload: { marks: { a: { status: 'nope', note: '' } } } })
    expect(r.statusCode).toBe(400)
  })
})
