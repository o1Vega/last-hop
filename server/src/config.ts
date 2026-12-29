/**
 * Конфигурация сервера. Все настройки читаются из переменных окружения.
 * Ключ ИИ живёт только здесь (в server/.env), никогда не попадает в браузер.
 */
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))

/** Подхватываем server/.env, если он есть. Не зависит от рабочей директории. */
const envFile = path.resolve(here, '../.env')
if (existsSync(envFile)) {
  try { process.loadEnvFile(envFile) } catch { /* файл с неверным форматом игнорируем */ }
}

const num = (v: string | undefined, d: number) => {
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n : d
}

export interface Config {
  port: number
  host: string
  llmBase: string   // базовый адрес OpenAI-совместимого API
  llmKey: string
  llmModel: string
  llmTimeoutMs: number
  corsOrigin: string
  marksDir: string
  /** Ограничение на /api/explain, чтобы чужие не спустили лимит ИИ. */
  explainMax: number
  explainWindowMs: number
  bodyLimit: number
}

export function loadConfig(): Config {
  const env = process.env
  return {
    port: num(env.PORT, 3000),
    host: env.HOST ?? '0.0.0.0',
    llmBase: (env.AI_BASE_URL ?? 'https://llm.alem.ai/v1').replace(/\/$/, ''),
    llmKey: (env.AI_API_KEY ?? '').trim(),
    llmModel: env.AI_MODEL ?? 'alemllm',
    llmTimeoutMs: num(env.AI_TIMEOUT_MS, 35000),
    corsOrigin: env.CORS_ORIGIN ?? '*',
    // По умолчанию данные лежат рядом с сервером: server/data/marks
    marksDir: env.MARKS_DIR ? path.resolve(env.MARKS_DIR) : path.resolve(here, '../data/marks'),
    explainMax: num(env.EXPLAIN_RATE_MAX, 30),
    explainWindowMs: num(env.EXPLAIN_RATE_WINDOW_MS, 60_000),
    bodyLimit: num(env.BODY_LIMIT, 256 * 1024),
  }
}
