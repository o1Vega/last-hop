/**
 * Генератор тестовых CSV в test-data/ — разные сценарии, масштабы и «грязные» данные.
 *
 * npm run test-data
 *
 * Файлы детерминированы (фиксированный seed): повторный запуск даёт те же CSV.
 * Каждый файл — обычный «фон» (зарплаты, магазин, переводы между друзьями) плюс
 * вкрапления сценария, который он должен показать:
 *
 *   clean_office.csv      спокойный офис: ложных тревог быть не должно
 *   laundering_chain.csv  цепочки из 5–7 счетов, транзит < 2 ч
 *   night_burst.csv       ночная серия: один счёт, 10+ переводов за 20 минут
 *   structuring.csv       дробление: ≥3 перевода у круглых порогов за сутки
 *   round_trip.csv        деньги по кругу: A→B→C→A
 *   fanin_collector.csv   сбор от многих: 12 отправителей за двое суток
 *   messy_bank.csv        «грязный» файл: дубли, кривые даты, отрицательные суммы
 *   semicolon_rubles.csv  чужой формат: «;», десятичные «1234,50», дата «дд.мм.гггг»
 *   crypto_mixed.csv      крипто-переводы, связанные с ACC из laundering_chain.csv
 *
 * В конце — самопроверка: файлы прогоняются через loadTransactions/loadCrypto,
 * печатаются число операций и замечания.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { decode, loadTransactions, toCsv } from '../src/engine/csv'
import { loadCrypto } from '../src/engine/crypto'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dir = path.join(root, 'test-data')
mkdirSync(dir, { recursive: true })

// --- детерминированный ГПСЧ (mulberry32) ---
function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (s >>> 7), 61 | t)) ^ s
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
type R = { next: () => number; int: (a: number, b: number) => number; pick: <T>(xs: T[]) => T; float: (a: number, b: number) => number }
const make = (seed: number): R => {
  const next = rng(seed)
  return {
    next,
    int: (a, b) => a + Math.floor(next() * (b - a + 1)),
    float: (a, b) => a + next() * (b - a),
    pick: (xs) => xs[Math.floor(next() * xs.length)],
  }
}

const HOUR = 3_600_000
const DAY = 24 * HOUR
const CITIES = ['Актобе', 'Алматы', 'Астана', 'Караганда', 'Шымкент']
const CH = ['card', 'mobile', 'web', 'atm']

interface Row { id: string; time: number; from: string; to: string; amount: number; channel: string; city: string; age: number }
const t0 = Date.UTC(2026, 10, 1) // 01.11.2026
const fmt = (t: number) => new Date(t).toISOString().replace('T', ' ').slice(0, 19)
const stamp = (d: number, h: number, m: number, s = 0) => t0 + d * DAY + h * HOUR + m * 60000 + s * 1000

/** Обычный фон: зарплаты, магазин, переводы между друзьями. */
function background(r: R, n: number, prefix: string, nAccounts: number): Row[] {
  const rows: Row[] = []
  const people = Array.from({ length: nAccounts }, (_, i) => `${prefix}${String(i + 1).padStart(3, '0')}`)
  const shop = `${prefix}990`
  const employer = `${prefix}991`
  const ages = new Map(people.map((p) => [p, r.int(200, 2000)]))
  for (let i = 0; i < n; i++) {
    const d = r.int(0, 28)
    const kind = r.next()
    let from: string, to: string, amount: number, h: number
    if (kind < 0.3) { // зарплата
      from = employer; to = r.pick(people); h = r.int(9, 11)
      amount = r.int(180, 620) * 1000
    } else if (kind < 0.55) { // магазин
      from = r.pick(people); to = shop; h = r.int(9, 21)
      amount = r.int(3, 90) * 100
    } else { // друг другу
      from = r.pick(people); to = r.pick(people.filter((p) => p !== from)); h = r.int(8, 22)
      amount = r.int(2, 40) * 100
    }
    rows.push({ id: '', time: stamp(d, h, r.int(0, 59), r.int(0, 59)), from, to, amount, channel: r.pick(CH), city: r.pick(CITIES), age: ages.get(from) ?? 500 })
  }
  return rows
}

function assign(rows: Row[], prefix: string): Row[] {
  return rows
    .sort((a, b) => a.time - b.time || a.from.localeCompare(b.from))
    .map((row, i) => ({ ...row, id: `${prefix.slice(0, 1)}${String(i + 1).padStart(5, '0')}` }))
}

// --- 1. clean_office.csv: спокойный офис ---
{
  const r = make(1001)
  const rows = assign(background(r, 240, 'OFC', 40), 'T')
  writeFileSync(path.join(dir, 'clean_office.csv'), toCsv([
    ['transaction_id', 'timestamp', 'sender_account', 'receiver_account', 'amount', 'channel', 'city', 'sender_account_age_days'],
    ...rows.map((x) => [x.id, fmt(x.time), x.from, x.to, x.amount, x.channel, x.city, x.age]),
  ]))
}

// --- 2. laundering_chain.csv: цепочки из 5–7 счетов, быстрый транзит ---
{
  const r = make(2002)
  const rows = background(r, 300, 'LAU', 60)
  // 6 цепочек: 5–7 счетов, по 120 000–900 000, транзит 10–40 минут
  for (let c = 0; c < 6; c++) {
    const len = r.int(5, 7)
    const chain = Array.from({ length: len }, (_, i) => `LAU8${c}${i}`)
    const d = r.int(2, 26)
    let t = stamp(d, r.int(9, 18), r.int(0, 59))
    let amount = r.int(120, 900) * 1000
    const src = `LAU8${c}X`
    rows.push({ id: '', time: t, from: src, to: chain[0], amount, channel: 'card', city: 'Актобе', age: 20 })
    for (const a of chain) {
      t += r.int(8, 40) * 60000
      amount = Math.round(amount * 0.97)
      rows.push({ id: '', time: t, from: a, to: chain[chain.indexOf(a) + 1] ?? 'LAU8Z', amount, channel: 'card', city: r.pick(CITIES), age: r.int(5, 25) })
    }
  }
  rows.forEach((x) => { if (!/^LAU8\d/.test(x.from) && !/^LAU8X/.test(x.from)) x.age = x.age ?? 800 })
  writeFileSync(path.join(dir, 'laundering_chain.csv'), toCsv([
    ['transaction_id', 'timestamp', 'sender_account', 'receiver_account', 'amount', 'channel', 'city', 'sender_account_age_days'],
    ...assign(rows, 'L').map((x) => [x.id, fmt(x.time), x.from, x.to, x.amount, x.channel, x.city, x.age]),
  ]))
}

// --- 3. night_burst.csv: ночная серия одного счёта ---
{
  const r = make(3003)
  const rows = background(r, 200, 'NBT', 45)
  const thief = 'NBT777'
  const d = 9
  let t = stamp(d, 1, 12, 0) // 01:12 ночи
  for (let i = 0; i < 14; i++) {
    t += r.int(60, 90) * 1000 // по одному переводу примерно в минуту
    rows.push({ id: '', time: t, from: thief, to: `NBT8${String(i).padStart(2, '0')}`, amount: r.int(40, 180) * 1000, channel: 'card', city: 'Алматы', age: 2450 })
  }
  writeFileSync(path.join(dir, 'night_burst.csv'), toCsv([
    ['transaction_id', 'timestamp', 'sender_account', 'receiver_account', 'amount', 'channel', 'city', 'sender_account_age_days'],
    ...assign(rows, 'N').map((x) => [x.id, fmt(x.time), x.from, x.to, x.amount, x.channel, x.city, x.age]),
  ]))
}

// --- 4. structuring.csv: дробление у круглых порогов ---
{
  const r = make(4004)
  const rows = background(r, 260, 'STR', 50)
  // три отправителя дробят: по 3 перевода 49 500/99 500/199 500 за сутки
  const d = 12
  for (const [src, level] of [['STR701', 50_000], ['STR702', 100_000], ['STR703', 200_000]] as const) {
    let t = stamp(d, r.int(10, 14), r.int(0, 59))
    for (let i = 0; i < 3; i++) {
      t += r.int(150, 400) * 60000
      rows.push({ id: '', time: t, from: src, to: `STR8${r.int(0, 9)}${r.int(0, 9)}`, amount: Math.round(level * (1 - r.float(0.0, 0.029))), channel: 'card', city: 'Астана', age: 900 })
    }
  }
  writeFileSync(path.join(dir, 'structuring.csv'), toCsv([
    ['transaction_id', 'timestamp', 'sender_account', 'receiver_account', 'amount', 'channel', 'city', 'sender_account_age_days'],
    ...assign(rows, 'S').map((x) => [x.id, fmt(x.time), x.from, x.to, x.amount, x.channel, x.city, x.age]),
  ]))
}

// --- 5. round_trip.csv: деньги по кругу ---
{
  const r = make(5005)
  const rows = background(r, 200, 'RTT', 45)
  // 5 кругов: A→B→C→A (или длиннее), сумма возвращается
  for (let k = 0; k < 5; k++) {
    const a = `RTT9${k}0`, b = `RTT9${k}1`, c = `RTT9${k}2`, e = k < 2 ? `RTT9${k}3` : null
    const d = r.int(3, 25)
    const amount = r.int(80, 700) * 1000
    let t = stamp(d, r.int(10, 19), r.int(0, 59))
    const hops: [string, string][] = [[a, b], [b, c], ...(e ? [[c, e] as [string, string]] : []), ...(e ? [[e, a] as [string, string]] : [[c, a] as [string, string]])]
    for (const [f, to] of hops) {
      t += r.int(30, 240) * 60000
      rows.push({ id: '', time: t, from: f, to, amount: Math.round(amount * 0.98), channel: 'mobile', city: r.pick(CITIES), age: r.int(400, 1500) })
    }
  }
  writeFileSync(path.join(dir, 'round_trip.csv'), toCsv([
    ['transaction_id', 'timestamp', 'sender_account', 'receiver_account', 'amount', 'channel', 'city', 'sender_account_age_days'],
    ...assign(rows, 'R').map((x) => [x.id, fmt(x.time), x.from, x.to, x.amount, x.channel, x.city, x.age]),
  ]))
}

// --- 6. fanin_collector.csv: сбор от многих ---
{
  const r = make(6006)
  const rows = background(r, 220, 'FAN', 55)
  const collector = 'FAN777'
  const d = 15
  for (let i = 0; i < 12; i++) {
    rows.push({
      id: '', time: stamp(d + r.int(0, 1), r.int(9, 20), r.int(0, 59)),
      from: `FAN8${String(i).padStart(2, '0')}`, to: collector,
      amount: r.int(20, 90) * 1000, channel: 'card', city: r.pick(CITIES), age: r.int(100, 900),
    })
  }
  writeFileSync(path.join(dir, 'fanin_collector.csv'), toCsv([
    ['transaction_id', 'timestamp', 'sender_account', 'receiver_account', 'amount', 'channel', 'city', 'sender_account_age_days'],
    ...assign(rows, 'F').map((x) => [x.id, fmt(x.time), x.from, x.to, x.amount, x.channel, x.city, x.age]),
  ]))
}

// --- 7. messy_bank.csv: «грязные» строки, которые движок должен пропустить ---
{
  const r = make(7007)
  const rows = background(r, 110, 'MSY', 30)
  const clean = assign(rows, 'M').map((x) => [x.id, fmt(x.time), x.from, x.to, x.amount, x.channel, x.city, x.age]) as (string | number)[][]
  // кривые строки: дубли, не дата, минус, без счёта, без id
  const dup = clean[3]
  const bad: (string | number)[][] = [
    [dup[0], dup[1], dup[2], dup[3], dup[4], dup[5], dup[6], dup[7]], // повтор id
    ['M00120', '2026-13-45 99:99:99', 'MSY001', 'MSY002', 5000, 'card', 'Актобе', 100], // не дата
    ['M00121', fmt(t0 + 3 * DAY), 'MSY003', 'MSY004', -5000, 'card', 'Актобе', 100], // отрицательная
    ['M00122', fmt(t0 + 4 * DAY), '', 'MSY005', 5000, 'card', 'Актобе', 100], // без счёта
    ['', fmt(t0 + 5 * DAY), 'MSY006', 'MSY007', 5000, 'card', 'Актобе', 100], // без id
  ]
  writeFileSync(path.join(dir, 'messy_bank.csv'), toCsv([
    ['transaction_id', 'timestamp', 'sender_account', 'receiver_account', 'amount', 'channel', 'city', 'sender_account_age_days'],
    ...clean, ...bad,
  ]))
}

// --- 8. semicolon_rubles.csv: чужой формат «;», «1234,50», «дд.мм.гггг» ---
{
  const r = make(8008)
  const rows = background(r, 140, 'RUB', 35)
  // простая цепочка внутри
  const d = 11
  let t = stamp(d, 13, 5, 0)
  rows.push({ id: '', time: t, from: 'RUB800', to: 'RUB801', amount: 450_000, channel: 'card', city: 'Актобе', age: 18 })
  t += 25 * 60000
  rows.push({ id: '', time: t, from: 'RUB801', to: 'RUB802', amount: 435_000, channel: 'card', city: 'Алматы', age: 18 })
  const rubDate = (time: number) => {
    const x = new Date(time)
    const p = (n: number) => String(n).padStart(2, '0')
    return `${p(x.getUTCDate())}.${p(x.getUTCMonth() + 1)}.${x.getUTCFullYear()} ${p(x.getUTCHours())}:${p(x.getUTCMinutes())}`
  }
  const lines = ['transaction_id;timestamp;sender_account;receiver_account;amount;channel;city;sender_account_age_days']
  for (const [i, x] of assign(rows, 'U').entries()) {
    // суммы с десятичной «,50» (запятая — десятичный разделитель), чтобы показать поддержку
    const amount = i % 3 === 0 ? `${Math.floor(x.amount / 100)},50` : x.amount
    lines.push([`U${String(i + 1).padStart(5, '0')}`, rubDate(x.time), x.from, x.to, amount, x.channel, x.city, x.age].join(';'))
  }
  writeFileSync(path.join(dir, 'semicolon_rubles.csv'), lines.join('\n') + '\n')
}

// --- 9. crypto_mixed.csv: крипто с мостами к ACC из laundering_chain.csv ---
{
  const r = make(9009)
  const t0c = Date.UTC(2026, 10, 14)
  const f = (d: number, h: number, m: number) => new Date(t0c + d * DAY + h * HOUR + m * 60000).toISOString().replace('T', ' ').slice(0, 19)
  const lines: (string | number)[][] = [['tx_id', 'timestamp', 'from_wallet', 'to_wallet', 'amount', 'wallet_age_days', 'note']]
  const T = (d: number, h: number, m: number) => f(d, h, m)
  let i = 0
  const k = (t: string, a: string, b: string, amt: number, age: number, note = '') => lines.push([`K${String(++i).padStart(5, '0')}`, t, a, b, amt, age, note])
  // мосты: из крипты приходят на ACC из laundering_chain (LAU80X..LAU85Z) и обратно
  k(T(0, 10, 15), 'WLT1001', 'LAU80X', 700_000, 14)
  k(T(0, 10, 40), 'LAU80X', 'WLT1002', 680_000, 21)
  k(T(0, 11, 5), 'WLT1002', 'WLT1003', 660_000, 19)
  k(T(0, 11, 30), 'WLT1003', 'WLT1004', 640_000, 8)
  k(T(0, 11, 52), 'WLT1004', 'LAU85Z', 600_000, 12)
  // круг
  k(T(1, 2, 10), 'WLT2000', 'WLT2001', 320_000, 400)
  k(T(1, 2, 30), 'WLT2001', 'WLT2002', 310_000, 60)
  k(T(1, 2, 55), 'WLT2002', 'WLT2000', 300_000, 90)
  // обычный фон крипты: мелкие взаимные переводы
  for (let n = 0; n < 12; n++) {
    const a = r.pick(['WLT3001', 'WLT3002', 'WLT3003', 'WLT3004'])
    const b = r.pick(['WLT3001', 'WLT3002', 'WLT3003', 'WLT3004'].filter((x) => x !== a))
    k(T(r.int(0, 6), r.int(9, 21), r.int(0, 59)), a, b, r.int(5, 30) * 1000, r.int(200, 700))
  }
  writeFileSync(path.join(dir, 'crypto_mixed.csv'), toCsv(lines))
}

// --- самопроверка: прогоняем файлы через движок загрузки ---
console.log('test-data/ — сгенерировано. Самопроверка:')
for (const name of ['clean_office', 'laundering_chain', 'night_burst', 'structuring', 'round_trip', 'fanin_collector', 'messy_bank', 'semicolon_rubles']) {
  const text = decode(new Uint8Array(readFileSync(path.join(dir, `${name}.csv`))))
  const { tx, problems } = loadTransactions(text)
  const hi = tx.filter((t) => t.amount >= 10_000).length
  console.log(`  ${name.padEnd(22)} операций: ${String(tx.length).padStart(4)}  замечаний: ${problems.length}  (средних+ сумм: ${hi})`)
}
{
  const text = decode(new Uint8Array(readFileSync(path.join(dir, 'crypto_mixed.csv'))))
  const { tx, problems } = loadCrypto(text)
  console.log(`  ${'crypto_mixed'.padEnd(22)} переводов:  ${String(tx.length).padStart(4)}  замечаний: ${problems.length}`)
}
console.log('Готово. Загрузите любой файл на экране «Данные» (крипто — на «Крипто»).')
