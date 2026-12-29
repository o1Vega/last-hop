import { num } from './format'
import { pick, tr, type Tri } from './lang'
import type { Tx } from './types'

const COLUMNS: Record<string, Tri> = {
  transaction_id: ['номер операции', 'операция нөмірі', 'transaction number'],
  timestamp: ['дата и время', 'күні мен уақыты', 'date and time'],
  sender_account: ['счёт отправителя', 'жіберуші шоты', 'sender account'],
  receiver_account: ['счёт получателя', 'алушы шоты', 'recipient account'],
  amount: ['сумма', 'сома', 'amount'],
  channel: ['канал', 'арна', 'channel'],
  city: ['город', 'қала', 'city'],
  sender_account_age_days: ['возраст счёта отправителя, дней', 'жіберуші шотының жасы, күн', 'sender account age in days'],
}

/** Файл нельзя обработать. Текст показывается пользователю. */
export class LoadError extends Error {}

export interface Loaded {
  tx: Tx[]
  total: number
  problems: string[]
}

export function decode(bytes: Uint8Array): string {
  if (!bytes.length) throw new LoadError(tr('Файл пустой. Выберите CSV с операциями.', 'Файл бос. Операциялары бар CSV таңдаңыз.', 'The file is empty. Choose a CSV with transactions.'))
  if ((bytes[0] === 0x50 && bytes[1] === 0x4b) || bytes.subarray(0, 4096).includes(0))
    throw new LoadError(tr('Это не CSV. Если у вас Excel, сохраните лист как «CSV UTF-8».', 'Бұл CSV емес. Excel болса, парақты «CSV UTF-8» түрінде сақтаңыз.', 'This is not a CSV. In Excel, save the sheet as “CSV UTF-8”.'))
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1251').decode(bytes)
  }
}

/** Разбор CSV с кавычками, переносами внутри ячеек и разделителем «,», «;» или табуляция. */
export function parseRows(text: string): string[][] {
  text = text.replace(/^\ufeff/, '').trimStart()
  const head = text.split(/\r?\n/, 1)[0]
  const sep = [',', ';', '\t'].reduce((a, b) => (head.split(b).length > head.split(a).length ? b : a))
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c !== '"') cell += c
      else if (text[i + 1] === '"') (cell += '"'), i++
      else quoted = false
    } else if (c === '"' && !cell) quoted = true
    else if (c === sep) row.push(cell), (cell = '')
    else if (c === '\n') row.push(cell), rows.push(row), (row = []), (cell = '')
    else if (c !== '\r') cell += c
  }
  if (cell || row.length) row.push(cell), rows.push(row)
  return rows.filter((r) => r.some((c) => c.trim()))
}

export function parseTime(s: string): number | null {
  let y, mo, d, h, mi, sec
  let m = /^(\d{4})-(\d\d?)-(\d\d?)(?:[T ](\d\d?):(\d\d)(?::(\d\d))?(?:\.\d+)?Z?)?$/.exec(s)
  if (m) [, y, mo, d, h, mi, sec] = m
  else {
    m = /^(\d\d?)\.(\d\d?)\.(\d{4})(?: (\d\d?):(\d\d)(?::(\d\d))?)?$/.exec(s)
    if (!m) return null
    ;[, d, mo, y, h, mi, sec] = m
  }
  const p = [y, mo, d, h ?? 0, mi ?? 0, sec ?? 0].map(Number)
  if (p[3] > 23 || p[4] > 59 || p[5] > 59) return null
  const t = Date.UTC(p[0], p[1] - 1, p[2], p[3], p[4], p[5])
  const back = new Date(t)
  return back.getUTCMonth() === p[1] - 1 && back.getUTCDate() === p[2] ? t : null
}

/** Понимает «49900», «49 900» и «49900,50». */
export function parseNumber(s: string): number | null {
  const v = s.replace(/\s/g, '').replace(',', '.')
  return /^[+-]?\d+(\.\d+)?$/.test(v) ? Number(v) : null
}

const less = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

export function loadTransactions(text: string): Loaded {
  if (!text.trim()) throw new LoadError(tr('Файл пустой. Выберите CSV с операциями.', 'Файл бос. Операциялары бар CSV таңдаңыз.', 'The file is empty. Choose a CSV with transactions.'))
  const rows = parseRows(text)
  const head = rows[0].map((c) => c.trim().toLowerCase())
  const missing = Object.keys(COLUMNS).filter((c) => !head.includes(c))
  if (missing.length)
    throw new LoadError(tr('В файле не хватает колонок', 'Файлда бағандар жетіспейді', 'The file is missing columns') + `: ${missing.map((c) => `${c} (${pick(COLUMNS[c])})`).join(', ')}.`)
  const at = Object.fromEntries(Object.keys(COLUMNS).map((c) => [c, head.indexOf(c)]))

  const skipped = new Map<string, string[]>()
  const seen = new Set<string>()
  let noAge = 0
  const tx: Tx[] = []
  for (const row of rows.slice(1)) {
    const get = (c: string) => (row[at[c]] ?? '').trim()
    const id = get('transaction_id')
    const time = parseTime(get('timestamp'))
    const amount = parseNumber(get('amount'))
    const from = get('sender_account')
    const to = get('receiver_account')
    const why = !id ? tr('Нет номера операции', 'Операция нөмірі жоқ', 'No transaction number')
      : time === null ? tr('Не распознана дата', 'Күні танылмады', 'Unreadable date')
      : amount === null || amount <= 0 ? tr('Сумма не является положительным числом', 'Сома оң сан емес', 'The amount is not a positive number')
      : !from || !to ? tr('Не указан счёт', 'Шот көрсетілмеген', 'No account given')
      : seen.has(id) ? tr('Повтор номера операции', 'Операция нөмірі қайталанған', 'Repeated transaction number') : ''
    if (why) {
      skipped.set(why, [...(skipped.get(why) ?? []), id || tr('без номера', 'нөмірсіз', 'no number')])
      continue
    }
    seen.add(id)
    const age = parseNumber(get('sender_account_age_days'))
    if (age === null) noAge++
    tx.push({ id, time: time!, from, to, amount: amount!, channel: get('channel'), city: get('city'), age })
  }
  const problems = [...skipped].map(([why, ids]) => {
    const list = ids.slice(0, 5).join(', ') + (ids.length > 5 ? tr(' и другие', ' және басқалары', ' and others') : '')
    return `${why}: ${tr('пропущено', 'өткізілді', 'skipped')} ${num(ids.length, 'row')} (${list})`
  })
  if (noAge) problems.push(tr(`Не указан возраст счёта, строк: ${noAge}. Этот признак для них не считается`, `Шот жасы көрсетілмеген жолдар: ${noAge}. Олар үшін бұл белгі есептелмейді`, `Rows without account age: ${noAge}. This sign is not used for them`))
  if (!tx.length) throw new LoadError([tr('В файле нет ни одной корректной операции.', 'Файлда бірде-бір дұрыс операция жоқ.', 'The file has no valid transactions.'), ...problems].join(' '))
  tx.sort((a, b) => a.time - b.time || less(a.id, b.id))
  return { tx, total: rows.length - 1, problems }
}

const cell = (v: string | number) => {
  let s = String(v)
  if (typeof v === 'string' && /^[=+\-@]/.test(s)) s = "'" + s // Excel не должен принять текст за формулу
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
export const toCsv = (rows: (string | number)[][]) => rows.map((r) => r.map(cell).join(',')).join('\n') + '\n'

/** Файл для жюри: те же оценки, что на экране. */
export const resultsCsv = (tx: { id: string; score: number }[]) =>
  toCsv([['transaction_id', 'risk_score'], ...[...tx].sort((a, b) => less(a.id, b.id)).map((t) => [t.id, t.score])])

