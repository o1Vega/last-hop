/**
 * Isolation Forest — независимая ML-оценка аномальности операции (0–1).
 *
 * Модель обучается на самом файле и ищет то, что правила не умеют: редкие
 * сочетания признаков. Она НЕ меняет риск-скор на экране и в results.csv —
 * это отдельный слой-сигнал, который показывается рядом с правилами
 * («Данные», «Точность»: сравнение precision/recall).
 *
 * Реализация — классическая (Liu et al., 2008): дерево режет случайный признак
 * в случайной точке; аномалии изолируются быстрее, то есть дают короткий путь.
 */
import { hour } from './format'
import type { Tx } from './types'

/** Детерминированный ГПСЧ (mulberry32): модель стабильна между запусками. */
function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (s >>> 7), 61 | t)) ^ s
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Признаки операции: масштаб суммы, время, связь счетов, поведение счёта. */
function features(tx: Tx[]): number[][] {
  const amounts = tx.map((t) => t.amount).sort((a, b) => a - b)
  const median = amounts.length ? amounts[amounts.length >> 1] : 1
  const sendSum = new Map<string, number>()
  const recvSum = new Map<string, number>()
  const sendN = new Map<string, number>()
  const recvN = new Map<string, number>()
  const knownTo = new Map<string, Set<string>>()
  const knownFrom = new Map<string, Set<string>>()
  const firstSeen = new Map<string, number>()
  for (const t of tx) {
    sendSum.set(t.from, (sendSum.get(t.from) ?? 0) + t.amount)
    recvSum.set(t.to, (recvSum.get(t.to) ?? 0) + t.amount)
    sendN.set(t.from, (sendN.get(t.from) ?? 0) + 1)
    recvN.set(t.to, (recvN.get(t.to) ?? 0) + 1)
    ;(knownTo.get(t.from) ?? knownTo.set(t.from, new Set()).get(t.from)!).add(t.to)
    ;(knownFrom.get(t.to) ?? knownFrom.set(t.to, new Set()).get(t.to)!).add(t.from)
    if (!firstSeen.has(t.from)) firstSeen.set(t.from, t.time)
    if (!firstSeen.has(t.to)) firstSeen.set(t.to, t.time)
  }
  return tx.map((t) => {
    const h = hour(t.time)
    const night = h >= 0 && h < 6
    const sendTotal = sendSum.get(t.from) ?? 0
    const recvTotal = recvSum.get(t.to) ?? 0
    return [
      Math.log1p(t.amount / Math.max(1, median)), // отклонение суммы от медианы файла
      night ? 1 : 0, // ночь
      t.age !== null ? Math.min(1, t.age / 365) : 0.5, // возраст счёта отправителя
      sendTotal > 0 ? t.amount / sendTotal : 0, // доля операции в всех отправлениях счёта
      recvTotal > 0 ? t.amount / recvTotal : 0, // доля операции во всех поступлениях
      Math.min(1, (knownTo.get(t.from)?.size ?? 0) / 12), // сколько разных получателей у отправителя
      Math.min(1, (knownFrom.get(t.to)?.size ?? 0) / 12), // сколько разных отправителей у получателя
      Math.min(1, (t.time - (firstSeen.get(t.from) ?? t.time)) / (48 * 3_600_000)), // сколько счёт «живёт» в файле
    ]
  })
}

const N_FEATURES = 8

/** Порог, при котором ML «замечает» операцию: подбрано на размеченных файлах (см. quality.ts). */
export const FLAGGED = 0.55

interface Node {
  split?: { f: number; lo: number; hi: number }
  left?: Node
  right?: Node
  size: number
}

function buildTree(data: number[][], rand: () => number, limit: number, size: number): Node {
  if (limit <= 1 || size <= 1) return { size }
  let f = -1, lo = 0, hi = 0, ok = false
  for (let tries = 0; tries < 8 && !ok; tries++) {
    f = Math.floor(rand() * N_FEATURES)
    lo = Infinity
    hi = -Infinity
    for (const row of data) {
      if (row[f] < lo) lo = row[f]
      if (row[f] > hi) hi = row[f]
    }
    ok = hi > lo
  }
  if (!ok) return { size }
  const c = lo + (hi - lo) * rand()
  return {
    split: { f, lo: c, hi: c },
    left: buildTree(data.filter((r) => r[f] < c), rand, limit - 1, data.length),
    right: buildTree(data.filter((r) => r[f] >= c), rand, limit - 1, data.length),
    size: data.length,
  }
}

/** Средняя длина пути в несбалансированном BST (таблица из статьи). */
const avgPath = (n: number) => {
  if (n <= 1) return 0
  const h = Math.log(n - 1) + 0.5772156649
  return 2 * h - (2 * (n - 1)) / n
}

const EPS = 1e-9

function depth(node: Node, row: number[], limit: number, size: number): number {
  if (!node.split || limit <= 0) return avgPath(node.size)
  const { f, lo } = node.split
  return row[f] < lo ? 1 + depth(node.left!, row, limit - 1, size) : 1 + depth(node.right!, row, limit - 1, size)
}

export interface MlResult {
  /** Аномальность 0–1: 1 — очень отклоняется от остального файла. */
  anomaly: Map<string, number>
  /** Медианная аномальность файла: для наглядности и порогов. */
  median: number
  /** Сколько операций выше порога 0.62 — «ML заметил». */
  flagged: number
}

/**
 * @param tx операции файла
 * @param seed фиксирован: одна и та же модель для одних данных
 * @param trees количество деревьев
 */
export function isolationForest(tx: Tx[], seed = 20261129, trees = 100): MlResult {
  if (tx.length < 8) return { anomaly: new Map(tx.map((t) => [t.id, 0])), median: 0, flagged: 0 }
  const X = features(tx)
  const n = Math.min(256, tx.length)
  const limit = Math.ceil(Math.log2(n))
  const rand = rng(seed)
  const forest: Node[] = []
  for (let i = 0; i < trees; i++) {
    const sample: number[][] = []
    const pool = X.slice()
    while (sample.length < n && pool.length)
      sample.push(pool.splice(Math.floor(rand() * pool.length), 1)[0])
    forest.push(buildTree(sample, rand, limit, sample.length))
  }
  const c = avgPath(n)
  const anomaly = new Map<string, number>()
  const all: number[] = []
  for (let i = 0; i < tx.length; i++) {
    const row = X[i]
    const d = forest.reduce((s, tree) => s + depth(tree, row, limit, n), 0) / trees
    const score = Math.pow(2, -d / c)
    anomaly.set(tx[i].id, score)
    all.push(score)
  }
  all.sort((a, b) => a - b)
  const flagged = all.filter((s) => s >= FLAGGED).length
  return { anomaly, median: all[all.length >> 1], flagged }
}
