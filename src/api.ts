/** Связь с сервером. Пока VITE_API_URL пустой, сайт работает полностью в браузере. */
import type { Mark } from './App'
import type { Facts } from './engine/ask'
import type { Lang } from './engine/lang'

const API = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '')
export const hasServer = !!API

const call = (path: string, method: string, body?: unknown) =>
  fetch(API + path, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(40000) })

/** POST /explain: { lang, facts } → { text } */
export const explain = (lang: Lang, facts: Facts) => call('/explain', 'POST', { lang, facts })

type Marks = Record<string, Mark>
const marksPath = (file: string) => `/marks/${encodeURIComponent(file)}`

/** GET /marks/:file → { marks }. null: сервера нет или он не ответил. */
export async function loadMarks(file: string): Promise<Marks | null> {
  if (!hasServer) return null
  try {
    const r = await call(marksPath(file), 'GET')
    const d = r.ok ? await r.json() : null
    return d && typeof d.marks === 'object' ? d.marks : null
  } catch { return null }
}

/** PUT /marks/:file: { marks } → 200 */
export function saveMarks(file: string, marks: Marks) {
  if (hasServer) call(marksPath(file), 'PUT', { marks }).catch(() => { /* копия решений остаётся в браузере */ })
}
