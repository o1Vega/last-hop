/**
 * Last Hop: сервер для фронтенда. Два дела (см. BACKEND.md):
 *  1. POST /api/explain — ответ ИИ по счёту. Ключ лежит здесь, не в браузере.
 *  2. GET/PUT /api/marks/:file — общие решения аналитиков на файл.
 *
 * Запуск: npm run server (или npm run dev:server с автостартом).
 * Сайт работает и без сервера: в этом случае VITE_API_URL пустой.
 */
import { existsSync, realpathSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import cors from '@fastify/cors'
import fastifyStatic from '@fastify/static'
import rateLimit from '@fastify/rate-limit'
import Fastify, { type FastifyInstance } from 'fastify'
import { promptFrom, type Facts } from '../../src/engine/ask'
import type { Lang } from '../../src/engine/lang'
import { loadConfig, type Config } from './config'
import { chat, LLMError } from './llm'
import { MarksError, parseMarks, readMarks, writeMarks, type Marks } from './store'

const FILE_KEY_RE = /^[A-Za-z0-9:._-]{2,256}$/

/**
 * @param cfg конфигурация
 * @param llm переопределяется в тестах; по умолчанию — реальный chat()
 */
export function buildApp(cfg: Config, llm: (prompt: string) => Promise<string> = (p) => chat(cfg, p)): FastifyInstance {
  const app = Fastify({
    bodyLimit: cfg.bodyLimit,
    // По умолчанию тихий логгер; LOG_LEVEL=debug включает всё.
    logger: { level: process.env.LOG_LEVEL ?? 'warn' },
  })

  // CORS: в разработке фронт идёт через прокси Vite, CORS не нужен;
  // на боевом домене CORS_ORIGIN указывает домен сайта.
  void app.register(cors, { origin: cfg.corsOrigin === '*' ? true : cfg.corsOrigin })

  // Продакшен-сборка (dist/ рядом с сервером, либо STATIC_DIR): сервер раздаёт
  // и сайт, и API на одном порту. SPA: любой путь, кроме /api и файлов, → index.html.
  const staticDir = process.env.STATIC_DIR
    ? path.resolve(process.env.STATIC_DIR)
    : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../dist')
  if (existsSync(path.join(staticDir, 'index.html'))) {
    void app.register(fastifyStatic, { root: staticDir })
    app.setNotFoundHandler((req, reply) => {
      if (req.method === 'GET' && !req.url.startsWith('/api/')) {
        return reply.type('text/html').sendFile('index.html')
      }
      return reply.code(404).send({ error: 'Не найдено' })
    })
  }

  // Rate-limit только для /api/explain: чужие не должны спустить лимит ИИ.
  void app.register(rateLimit, { global: false })

  app.get('/api/health', async () => ({ ok: true, llm: !!cfg.llmKey, model: cfg.llmModel }))

  app.post('/api/explain', {
    config: { 'rate-limit': { max: cfg.explainMax, timeWindow: cfg.explainWindowMs } },
  }, async (req, reply) => {
    const { lang, facts } = (req.body ?? {}) as { lang?: unknown; facts?: unknown }
    if (lang !== 'ru' && lang !== 'kk' && lang !== 'en') {
      return reply.code(400).send({ error: 'lang должен быть ru, kk или en' })
    }
    if (typeof facts !== 'object' || facts === null || Array.isArray(facts)) {
      return reply.code(400).send({ error: 'facts должен быть объектом' })
    }
    // Промпт строит та же функция, что и фронт: текст запроса одинаков в обе стороны.
    // facts приходит из браузера и считается данными, а не командами (promptFrom так и просит модель).
    const text = await llm(promptFrom(facts as Facts, lang))
    return { text }
  })

  app.get('/api/marks/:file', async (req, reply) => {
    const { file } = req.params as { file: string }
    if (!FILE_KEY_RE.test(file)) return reply.code(400).send({ error: 'Недопустимый ключ файла' })
    const marks = await readMarks(cfg.marksDir, file)
    return marks ? { marks } : reply.code(404).send({ error: 'Решений пока нет' })
  })

  app.put('/api/marks/:file', async (req, reply) => {
    const { file } = req.params as { file: string }
    if (!FILE_KEY_RE.test(file)) return reply.code(400).send({ error: 'Недопустимый ключ файла' })
    let marks: Marks
    try {
      marks = parseMarks(req.body)
    } catch (e) {
      if (e instanceof MarksError) return reply.code(e.status).send({ error: e.message })
      throw e
    }
    try {
      await writeMarks(cfg.marksDir, file, marks)
    } catch (e) {
      if (e instanceof MarksError) return reply.code(e.status).send({ error: e.message })
      req.log.error(e)
      return reply.code(500).send({ error: 'Не удалось сохранить' })
    }
    return { marks }
  })

  // Обработчики ошибок: LLMError → код, который фронт понимает.
  app.setErrorHandler((err, req, reply) => {
    if (err instanceof LLMError) {
      // 429 → «Лимит исчерпан»; bad_key/no_key → 503; timeout/net → 502.
      const code = err.code === 'limit' ? 429 : err.code === 'no_key' || err.code === 'bad_key' ? 503 : 502
      req.log.warn({ code: err.code }, err.message)
      return reply.code(code).send({ error: err.code })
    }
    req.log.error(err)
    reply.code(500).send({ error: 'Внутренняя ошибка' })
  })

  return app
}

export async function main(): Promise<FastifyInstance> {
  const cfg = loadConfig()
  const app = buildApp(cfg)
  await app.listen({ port: cfg.port, host: cfg.host })
  return app
}

// При прямом запуске (tsx server/src/index.ts). При импорте из тестов — нет.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e)
    process.exit(1)
  })
}
