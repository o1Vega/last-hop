/**
 * Хранилище решений аналитика (марков) в JSON-файлах на диске.
 *
 * Каждый загруженный на сайте CSV имеет отпечаток вида `78:1000:T000001:T000999:123456`
 * (см. src/App.tsx). Решения одного файла лежат в отдельном файле data/marks/<hash>.json,
 * имя — SHA-256 отпечатка: в URL не попадают ни цифры операций, ни случайные строки.
 *
 * Формат файла: { "marks": { "case:T000001:chain": { "status": "check", "note": "", "done": [0,2] }, ... } }
 * Если двое сохраняют одновременно, остаётся последняя запись (по требованиям кейса).
 */
import { createHash } from 'node:crypto'
import { mkdir, rename, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'

export interface Mark {
  status: 'check' | 'clear' | ''
  note: string
  done?: number[]
}
export type Marks = Record<string, Mark>

const MAX_FILE = 256 * 1024 // общий размер одного файла марков
const MAX_MARKS = 5000 // сколько отметок может быть в одном файле
const MAX_NOTE = 500
const KEY_RE = /^[A-Za-z0-9:_.-]{1,128}$/
const STATUS: Mark['status'][] = ['check', 'clear', '']

export class MarksError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/** Проверить тело запроса и вернуть чистые марки. Бросает MarksError(400) при ошибке. */
export function parseMarks(body: unknown): Marks {
  if (typeof body !== 'object' || body === null) throw new MarksError(400, 'Ожидается JSON-объект')
  const raw = (body as { marks?: unknown }).marks
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new MarksError(400, 'Поле marks должно быть объектом')
  const out: Marks = {}
  for (const [k, v] of Object.entries(raw)) {
    if (!KEY_RE.test(k)) throw new MarksError(400, `Плохой ключ отметки: ${k.slice(0, 32)}`)
    if (typeof v !== 'object' || v === null) throw new MarksError(400, `Отметка ${k} должна быть объектом`)
    const m = v as Record<string, unknown>
    if (!STATUS.includes(m.status as Mark['status'])) throw new MarksError(400, `Плохой status в ${k}`)
    const note = typeof m.note === 'string' ? m.note.slice(0, MAX_NOTE) : ''
    const mark: Mark = { status: m.status as Mark['status'], note }
    if (m.done !== undefined) {
      if (!Array.isArray(m.done) || m.done.length > 50 || !m.done.every((x) => Number.isInteger(x) && (x as number) >= 0))
        throw new MarksError(400, `Плохой done в ${k}`)
      mark.done = [...new Set(m.done as number[])].sort((a, b) => a - b)
    }
    out[k] = mark
  }
  if (Object.keys(out).length > MAX_MARKS) throw new MarksError(400, 'Слишком много отметок')
  return out
}

const filePath = (dir: string, fileKey: string) => {
  const hash = createHash('sha256').update(fileKey).digest('hex')
  return path.join(dir, `${hash}.json`)
}

/** Прочитать марки файла. null, если их ещё никто не сохранял. */
export async function readMarks(dir: string, fileKey: string): Promise<Marks | null> {
  const p = filePath(dir, fileKey)
  try {
    const { readFile } = await import('node:fs/promises')
    const raw = JSON.parse(await readFile(p, 'utf8')) as { marks?: unknown }
    if (typeof raw !== 'object' || raw === null || typeof raw.marks !== 'object' || raw.marks === null) return null
    return parseMarks({ marks: raw.marks })
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
    if (e instanceof SyntaxError) return null
    if (e instanceof MarksError) return null
    throw e
  }
}

/** Записать марки целиком (заменяя). Атомарно: сначала во временный файл, потом rename. */
export async function writeMarks(dir: string, fileKey: string, marks: Marks): Promise<void> {
  const payload = JSON.stringify({ marks })
  if (payload.length > MAX_FILE) throw new MarksError(400, 'Слишком большой набор отметок')
  await mkdir(dir, { recursive: true })
  const target = filePath(dir, fileKey)
  const tmp = path.join(dir, `.${path.basename(target)}.${process.pid}.${Date.now()}.tmp`)
  try {
    await writeFile(tmp, payload, 'utf8')
    await rename(tmp, target)
  } catch (e) {
    await unlink(tmp).catch(() => { /* временный уже убран */ })
    throw e
  }
}
