/** Isolation Forest: детерминизм, диапазон, и что модель действительно находит аномалии. */
import { readFileSync } from 'node:fs'
import { decode, loadTransactions } from '../src/engine/csv'
import { FLAGGED, isolationForest } from '../src/engine/ml'
import { generate } from '../src/engine/synth'
import { describe, expect, it } from 'vitest'

const loadDemo = () => loadTransactions(decode(new Uint8Array(readFileSync('public/transactions.csv')))).tx

const SEEDS = [1000, 1001, 1002, 1003, 1004]

describe('isolationForest', () => {
  it('детерминирован: одна и та же модель для одних данных и seed', () => {
    const { tx } = generate(1000)
    const a = isolationForest(tx)
    const b = isolationForest(tx)
    expect([...a.anomaly]).toEqual([...b.anomaly])
    expect(a.median).toBe(b.median)
  })

  it('меняется при другом seed, но остаётся в допустимых пределах', () => {
    const { tx } = generate(1000)
    const a = isolationForest(tx, 1)
    const b = isolationForest(tx, 2)
    const va = [...a.anomaly.values()]
    const vb = [...b.anomaly.values()]
    const diff = va.filter((v, i) => Math.abs(v - vb[i]!) > 1e-9).length
    expect(diff).toBeGreaterThan(0)
    expect(vb.every((v) => v >= 0 && v <= 1)).toBe(true)
  })

  it('все скоры в диапазоне 0–1, медиана посчитана', () => {
    const { tx } = generate(1001)
    const ml = isolationForest(tx)
    for (const v of ml.anomaly.values()) expect(v).toBeGreaterThanOrEqual(0)
    for (const v of ml.anomaly.values()) expect(v).toBeLessThanOrEqual(1)
    expect(ml.median).toBeGreaterThan(0)
    expect(ml.median).toBeLessThan(1)
  })

  it('короткий файл не ломает модель', () => {
    const { tx } = generate(1002)
    const ml = isolationForest(tx.slice(0, 5))
    expect([...ml.anomaly.values()].every((v) => v === 0)).toBe(true)
    expect(ml.flagged).toBe(0)
  })

  it('на размеченных файлах находит часть аномалий (честное сравнение с правилами)', () => {
    // ML — отдельный сигнал: слабее, чем правила (это и показано на экране «Точность»),
    // но и он находит реальные аномалии, а не кричит на всё.
    let found = 0, wrong = 0, missed = 0
    for (const seed of SEEDS) {
      const { tx, truth } = generate(seed)
      const ml = isolationForest(tx, seed)
      for (const t of tx) {
        const hit = (ml.anomaly.get(t.id) ?? 0) >= FLAGGED
        if (hit) truth.has(t.id) ? found++ : wrong++
        else if (truth.has(t.id)) missed++
      }
    }
    expect(found / (found + wrong)).toBeGreaterThanOrEqual(0.5) // не больше половины ложных
    expect(found / (found + missed)).toBeGreaterThanOrEqual(0.2) // находит хотя бы пятую часть
  })

  it('медианный скор обычного файла ниже порога', () => {
    for (const seed of SEEDS) {
      const { tx } = generate(seed)
      const ml = isolationForest(tx, seed)
      expect(ml.median).toBeLessThan(FLAGGED)
    }
  })

  it('на демо-файле: скор для каждой операции, аномальные выше медианных', () => {
    const tx = loadDemo()
    const ml = isolationForest(tx)
    expect(ml.anomaly.size).toBe(tx.length)
    const top = [...ml.anomaly.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10)
    expect(top.every(([, v]) => v > ml.median)).toBe(true)
    expect(ml.flagged).toBeGreaterThanOrEqual(1)
  })
})
