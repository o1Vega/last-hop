/**
 * Вымышленные файлы с разметкой, чтобы честно измерить качество правил.
 * Схемы намеренно неровные: часть выходит за пороги правил, а среди обычных операций есть
 * ловушки: зарплата, складчина, крупная покупка, пересылка денег за аренду.
 */
import type { CaseKind, Tx } from './types'

export type Label = Exclude<CaseKind, 'transit'>
export interface Labeled { tx: Tx[]; truth: Map<string, Label> }

const CITIES = ['Актобе', 'Алматы', 'Астана', 'Караганда', 'Шымкент', 'Атырау', 'Уральск']
const HOUR = 3_600_000
const DAY = 24 * HOUR

function random(seed: number) {
  let s = seed >>> 0
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const float = (a: number, b: number) => a + (b - a) * next()
  const int = (a: number, b: number) => Math.floor(float(a, b + 1))
  const pick = <T,>(xs: T[]) => xs[int(0, xs.length - 1)]
  const sample = <T,>(xs: T[], n: number) => {
    const pool = [...xs]
    return Array.from({ length: n }, () => pool.splice(int(0, pool.length - 1), 1)[0])
  }
  const logn = (m: number, sd: number) => Math.exp(m + sd * Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next()))
  return { next, float, int, pick, sample, logn }
}

export function generate(seed: number, normal = 850): Labeled {
  const r = random(seed)
  const t0 = Date.UTC(2026, 9, 1)
  const id = (i: number) => 'SYN' + String(i).padStart(4, '0')
  const people = Array.from({ length: 160 }, (_, i) => id(i + 1))
  const shops = Array.from({ length: 14 }, (_, i) => id(i + 161))
  let next = 300
  const fresh = () => id(next++)
  const age = new Map(people.map((a) => [a, r.int(40, 2400)]))
  for (const a of r.sample(people, 8)) age.set(a, r.int(1, 20)) // новые, но обычные клиенты
  const home = new Map(people.map((a) => [a, r.pick(CITIES)]))
  const scale = new Map(people.map((a) => [a, r.logn(9.4, 0.5)]))
  const friends = new Map(people.map((a) => [a, r.sample(people.filter((p) => p !== a), 4)]))
  const others = (a: string, n: number) => r.sample(people.filter((p) => p !== a), n)
  const rows: { tx: Tx; label?: Label }[] = []

  const put = (time: number, from: string, to: string, amount: number, label?: Label, city?: string, channel?: string) => {
    if (!age.has(from)) {
      age.set(from, r.int(2, 40))
      home.set(from, r.pick(CITIES))
    }
    time = Math.floor(time / 1000) * 1000
    rows.push({ label, tx: { id: '', time, from, to, amount: Math.max(10, Math.round(amount / 10) * 10), channel: channel ?? r.pick(['mobile', 'mobile', 'card', 'web', 'atm']), city: city ?? home.get(from)!, age: age.get(from)! + Math.floor((time - t0) / DAY) } })
  }
  const moment = (lo = 8, hi = 22, day = r.int(0, 28)) => t0 + day * DAY + r.float(lo, hi) * HOUR
  const later = (t: number, lo: number, hi: number) => t + r.float(lo, hi) * 60_000

  for (let i = 0; i < normal; i++) {
    const a = r.pick(people)
    const shop = r.next() < 0.5
    put(r.next() < 0.03 ? moment(0, 6) : moment(), a, shop ? r.pick(shops) : r.pick(friends.get(a)!), Math.max(500, scale.get(a)! * r.logn(shop ? -0.3 : 0, 0.6)))
  }
  // Ловушки
  for (let i = 0; i < 2; i++) {
    const boss = r.pick(people)
    const t = moment(9, 11, r.pick([0, 1, 4, 5, 6, 7, 8, 11, 12]))
    age.set(boss, Math.max(age.get(boss)!, 400))
    for (const p of others(boss, r.int(10, 18))) put(later(t, 0, 70), boss, p, r.float(150e3, 420e3), undefined, undefined, 'web')
  }
  for (let i = 0; i < 3; i++) put(moment(), r.pick(people), r.pick(shops), r.float(3e5, 4e6), undefined, undefined, 'web')
  {
    const org = r.pick(people)
    const t = moment(9, 12)
    for (const p of others(org, r.int(8, 14))) put(later(t, 0, 2000), p, org, 5000)
  }
  for (let i = 0; i < 2; i++) {
    const [a, b, c] = r.sample(people, 3)
    const t = moment(9, 16)
    const x = r.float(120e3, 250e3)
    put(t, a, b, x)
    put(later(t, 20, 400), b, c, x * r.float(0.9, 1))
  }
  for (let i = 0; i < 3; i++) {
    const a = r.pick(people)
    put(moment(), a, r.pick(friends.get(a)!), scale.get(a)! * r.float(5, 14))
  }
  // Схемы
  for (let i = r.int(3, 5); i--; ) {
    let t = moment(9, 19)
    let x = r.float(200e3, 900e3)
    let a = r.pick(people)
    const slow = r.next() < 0.2
    for (let k = r.int(3, 6); k--; ) {
      const b = fresh()
      put(t, a, b, x, 'chain')
      a = b
      x *= r.float(slow ? 0.93 : 0.88, 0.99)
      t = later(t, 8, slow ? 300 : 70)
    }
  }
  for (let i = r.int(1, 3); i--; ) {
    const ring = r.sample(people, r.int(3, 5))
    let t = moment(9, 15)
    let x = r.float(120e3, 500e3)
    ring.forEach((a, k) => {
      put(t, a, ring[(k + 1) % ring.length], x, 'cycle')
      x *= r.float(0.96, 1)
      t = later(t, 15, 280)
    })
  }
  for (let i = 0; i < 2; i++) {
    const hub = fresh()
    const t = moment(9, 12)
    let end = t
    let total = 0
    for (const p of r.sample(people, r.int(6, 14))) {
      const at = later(t, 0, 1800)
      const x = r.float(12e3, 60e3)
      put(at, p, hub, x, 'fanin')
      end = Math.max(end, at)
      total += x
    }
    if (r.next() < 0.8) put(later(end, 30, 300), hub, fresh(), total * r.float(0.85, 0.98), 'fanin')
  }
  for (let i = r.int(2, 3); i--; ) {
    const a = r.pick(people)
    const lvl = r.pick([50_000, 100_000, 200_000])
    const to = others(a, r.pick([1, 1, 2]))
    let t = moment(9, 14)
    for (let k = r.int(3, 7); k--; ) {
      put(t, a, r.pick(to), lvl * r.float(0.965, 0.999), 'structuring')
      t = later(t, 10, 120)
    }
  }
  for (let i = r.int(2, 3); i--; ) {
    const a = r.pick(people)
    let t = moment(0.5, 4.5)
    for (const b of others(a, r.int(3, 7))) {
      put(t, a, b, scale.get(a)! * r.float(1, 6), 'night_burst')
      t = later(t, 0.5, 6)
    }
  }
  for (let i = 0; i < 4; i++) {
    const a = r.pick(people)
    const t = moment(9, 20)
    put(t, a, r.pick(shops), scale.get(a)! * r.float(0.4, 1.2))
    put(later(t, 12, 100), a, r.pick(shops), scale.get(a)! * r.float(1.2, 5), 'travel', r.pick(CITIES.filter((c) => c !== home.get(a))), 'card')
  }
  for (let i = 0; i < 5; i++) {
    const [a, b] = r.sample(people, 2)
    put(moment(), a, b, Math.max(9e4, scale.get(a)! * r.float(6, 40)), 'spike')
  }
  rows.sort((a, b) => a.tx.time - b.tx.time)
  rows.forEach((x, i) => (x.tx.id = 'S' + String(i + 1).padStart(6, '0')))
  return { tx: rows.map((x) => x.tx), truth: new Map(rows.filter((x) => x.label).map((x) => [x.tx.id, x.label!])) }
}
