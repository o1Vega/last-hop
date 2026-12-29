/**
 * Вычитка казахского перевода силами LLM (OpenAI-совместимый API из server/.env).
 *
 * Собирает все tr('русский', 'қазақша', 'English') из исходников, просит модель
 * поправить казахский вариант (плейсхолдеры ${...} и коды не трогаются) и
 * записывает поправки обратно. Перед записью создаётся резервная копия в /tmp.
 *
 * npm run proofread:kk [-- --dry]
 *   --dry  не писать файлы, только показать счётчик и список правок
 *
 * После запуска прогоните `npm test` и `npm run build`: если что-то сломалось,
 * верните файлы из резервной копии, путь к ней печатается в начале.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DRY = process.argv.includes('--dry')

// --- конфигурация LLM из server/.env (та же, что у сервера) ---
const envFile = path.join(root, 'server', '.env')
if (existsSync(envFile)) {
  try { process.loadEnvFile(envFile) } catch { /* продолжим без .env */ }
}
const LLM = {
  base: (process.env.AI_BASE_URL ?? 'https://llm.alem.ai/v1').replace(/\/$/, ''),
  key: (process.env.AI_API_KEY ?? '').trim(),
  model: process.env.AI_MODEL ?? 'alemllm',
}
if (!LLM.key) {
  console.error('AI_API_KEY не задан в server/.env — вычитка невозможна')
  process.exit(1)
}

// --- сборка tr() вызовов ---
interface Call {
  file: string
  line: number
  ru: string // сырые тексты в кавычках (с ${...})
  kk: string
  en: string
  start: number // позиция открывающей кавычки kk
  end: number   // позиция сразу после закрывающей кавычки kk
  quote: string
}

function readString(text: string, pos: number): { value: string; start: number; end: number; quote: string } | null {
  const quote = text[pos]
  if (quote !== "'" && quote !== '"' && quote !== '`') return null
  let i = pos + 1
  let value = ''
  while (i < text.length) {
    const c = text[i]
    if (c === '\\') {
      value += c + (text[i + 1] ?? '')
      i += 2
      continue
    }
    if (quote === '`') {
      if (c === '$' && text[i + 1] === '{') {
        // интерполяция: пропускаем до закрывающей фигурной (учитывая вложенные)
        let depth = 0
        const begin = i
        for (; i < text.length; i++) {
          if (text[i] === '{') depth++
          else if (text[i] === '}') {
            depth--
            if (!depth) { i++; break }
          }
        }
        value += text.slice(begin, i)
        continue
      }
      if (c === '`') { value += c; i++; continue }
      value += c
      i++
      continue
    }
    if (c === quote) { i++; break }
    if (c === '\n') return null // одиночная/двойная кавычка не может содержать перенос
    value += c
    i++
  }
  if (i >= text.length || (quote !== '`' && text[i - 1] !== quote)) return null
  return { value, start: pos, end: i, quote }
}

function collect(file: string): Call[] {
  const text = readFileSync(path.join(root, file), 'utf8')
  const out: Call[] = []
  for (const m of text.matchAll(/\btr\(/g)) {
    let i = m.index! + m[0].length
    const skip = () => { while (i < text.length && /\s/.test(text[i])) i++ }
    skip()
    const ru = readString(text, i)
    if (!ru) continue
    i = ru.end
    skip()
    if (text[i] !== ',') continue
    i++
    skip()
    const kk = readString(text, i)
    if (!kk) continue
    i = kk.end
    skip()
    if (text[i] !== ',') continue
    i++
    skip()
    const en = readString(text, i)
    if (!en) continue
    if (!kk.value.trim()) continue // намеренные пустые слоты (в kk-режиме работает отдельная JSX-ветка) — не вычитываем
    out.push({ file, line: text.slice(0, ru.start).split('\n').length, ru: ru.value, kk: kk.value, en: en.value, start: kk.start, end: kk.end, quote: kk.quote })
  }
  return out
}

const FILES = ['src/App.tsx', 'src/ui/Accounts.tsx', 'src/ui/Brief.tsx', 'src/ui/Cleared.tsx', 'src/ui/Crypto.tsx', 'src/ui/Data.tsx', 'src/ui/Graph.tsx', 'src/ui/Intercept.tsx', 'src/ui/Intro.tsx', 'src/ui/Networks.tsx', 'src/ui/Phone.tsx', 'src/ui/Quality.tsx', 'src/ui/Queue.tsx', 'src/ui/Report.tsx', 'src/ui/Start.tsx', 'src/engine/brief.ts', 'src/engine/crypto.ts', 'src/engine/csv.ts', 'src/engine/engine.ts', 'src/engine/format.ts', 'src/engine/questions.ts', 'src/engine/synth.ts']

const calls = FILES.flatMap(collect)
console.log(`Найдено троек tr(): ${calls.length}`)

// --- валидация поправок: плейсхолдеры и коды на месте ---
const placeholders = (s: string) => (s.match(/\$\{[^${][^}]*\}/g) ?? [])
const codes = (s: string) => (s.match(/[A-Z]{1,4}\d{2,}/g) ?? [])
function valid(oldKk: string, newKk: string): boolean {
  if (!newKk.trim()) return false
  if (newKk.length > oldKk.length * 3 + 80) return false
  const p1 = placeholders(oldKk), p2 = placeholders(newKk)
  if (p1.length !== p2.length) return false
  for (let i = 0; i < p1.length; i++) if (p1[i] !== p2[i]) return false
  const c1 = codes(oldKk).sort(), c2 = codes(newKk).sort()
  if (c1.length && c1.join() !== c2.join()) return false
  return true
}

// --- запрос к LLM батчами ---
const BATCH = 30
const ask = async (batch: { i: number; ru: string; kk: string; en: string }[]) => {
  const body = {
    model: LLM.model,
    max_tokens: 8000,
    messages: [
      {
        role: 'user',
        content: `Ты — опытный редактор интерфейсных текстов: выверяешь перевод на казахский язык (кириллица) по русскому и английскому оригиналам.
Даны элементы: i — номер, ru — русский, kk — текущий казахский, en — английский.
Правила:
1. Поправь kk так, чтобы он был точным, естественным, нейтральным по тону казахским переводом ru (en — только подсказка по смыслу).
2. Плейсхолдеры вида \${...} сохраняй дословно и на своих местах.
3. Числа, коды (ACC0127, T000001, SYN0001), знаки (₸, %, ⚭, ✓, …, «», -) сохраняй.
4. Если внутри \${...} есть русский текст (например \${tr('мин','мин','min')}) — оставь как есть.
5. Если kk уже верен — верни его без изменений.
Ответ — строго JSON-массив: [{"i":1,"kk":"..."}], по одному объекту на каждый элемент, в том же порядке, без текста вокруг.`,
      },
      { role: 'user', content: JSON.stringify(batch) },
    ],
  }
  let r: Response
  try {
    r = await fetch(`${LLM.base}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${LLM.key}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120_000),
    })
  } catch (e) {
    throw new Error(`сеть: ${e}`)
  }
  if (!r.ok) throw new Error(`LLM вернул ${r.status}`)
  const d = (await r.json()) as { choices?: { message?: { content?: string } }[] }
  const text = d.choices?.[0]?.message?.content ?? ''
  const m = text.match(/\[[\s\S]*\]/)
  if (!m) throw new Error('в ответе нет JSON-массива')
  return JSON.parse(m[0]) as { i: number; kk: string }[]
}

// --- резервная копия ---
const backup = path.join('/tmp', `kk-proofread-${new Date().toISOString().replace(/[:.]/g, '-')}`)
if (!DRY) {
  mkdirSync(backup, { recursive: true })
  for (const f of FILES) cpSync(path.join(root, f), path.join(backup, f))
  console.log(`Резервная копия: ${backup}`)
}

// --- прогон ---
const fixes: { idx: number; neu: string }[] = []
for (let b = 0; b < calls.length; b += BATCH) {
  const chunk = calls.slice(b, b + BATCH)
  const payload = chunk.map((c, i) => ({ i: i + 1, ru: c.ru, kk: c.kk, en: c.en }))
  let got: { i: number; kk: string }[]
  try {
    got = await ask(payload)
  } catch (e) {
    console.error(`Батч ${b + 1}–${b + chunk.length}: пропущен (${String(e)})`)
    continue
  }
  for (const g of got) {
    const gi = b + (g.i - 1)
    const c = calls[gi]
    if (!c) continue
    if (valid(c.kk, g.kk) && g.kk !== c.kk) fixes.push({ idx: gi, neu: g.kk })
    else if (g.kk !== c.kk) console.error(`Отклонено (валидация) ${c.file}:${c.line}`)
  }
  process.stdout.write(`\rБатч ${Math.min(b + BATCH, calls.length)}/${calls.length}`)
}
console.log(`\nПравок: ${fixes.length} из ${calls.length}`)
for (const f of fixes.slice(0, 50)) {
  const c = calls[f.idx]
  console.log(`  ${c.file}:${c.line}\n    было: ${c.kk}\n    стало: ${f.neu}`)
}
if (fixes.length > 50) console.log(`  … и ещё ${fixes.length - 50}`)

// --- запись обратно (от конца к началу, чтобы сдвиги не ломали позиции) ---
if (!DRY && fixes.length) {
  const byFile = new Map<string, { start: number; end: number; body: string; quote: string }[]>()
  for (const f of fixes) {
    const c = calls[f.idx]
    const neu = f.neu.replace(/\s*\n\s*/g, ' ') // перевод не должен ломать строковый литерал
    const body = c.quote === '`' ? neu.replace(/\\/g, '\\\\').replace(/`/g, '\\`') : neu.replace(/\\/g, '\\\\').replace(/'/g, "\\'")
    ;(byFile.get(c.file) ?? byFile.set(c.file, []).get(c.file)!).push({ start: c.start, end: c.end, body, quote: c.quote })
  }
  for (const [file, list] of byFile) {
    let text = readFileSync(path.join(root, file), 'utf8')
    const edits = [...list].sort((a, b) => b.start - a.start)
    // start — на открывающей кавычке, end — сразу после закрывающей.
    for (const e of edits) text = text.slice(0, e.start) + e.quote + e.body + e.quote + text.slice(e.end)
    writeFileSync(path.join(root, file), text)
    console.log(`Записано ${file}`)
  }
} else if (DRY) {
  console.log('--dry: файлы не изменялись')
}
console.log(DRY ? 'Смотрите список выше; без --dry правки будут записаны.' : 'Готово. Прогоните: npm test && npm run build')
