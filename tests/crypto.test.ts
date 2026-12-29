/** Блокчейн-модуль: загрузка крипто-CSV, мосты «банк-счёт ↔ кошелёк», свои оценки. */
import { readFileSync } from 'node:fs'
import { decode, loadTransactions, LoadError } from '../src/engine/csv'
import { analyze } from '../src/engine/engine'
import { analyzeCrypto, loadCrypto } from '../src/engine/crypto'
import { describe, expect, it } from 'vitest'

const file = (p: string) => decode(new Uint8Array(readFileSync(p)))
const res = analyze(loadTransactions(file('public/transactions.csv')).tx)
const c = analyzeCrypto(res, loadCrypto(file('public/crypto_sample.csv')).tx)

describe('loadCrypto', () => {
  it('загружает пример: 25 переводов без замечаний', () => {
    const { tx, problems } = loadCrypto(file('public/crypto_sample.csv'))
    expect(tx).toHaveLength(25)
    expect(problems).toHaveLength(0)
    expect(tx[0]).toMatchObject({ id: 'C000001', from: 'ACC0127', to: 'WLT0003', amount: 700000 })
  })

  it('отклоняет файл без обязательных колонок', () => {
    expect(() => loadCrypto('tx_id,timestamp\nC000001,2026-11-01 00:00:00')).toThrow(LoadError)
  })

  it('пропускает кривые строки, но не падает', () => {
    const { tx, problems } = loadCrypto('tx_id,timestamp,from_wallet,to_wallet,amount\nC1,2026-11-01 00:00:00,W1,W2,-5\nC2,2026-11-01 01:00:00,W2,W3,100')
    expect(tx).toHaveLength(1)
    expect(problems).toHaveLength(1)
  })
})

describe('analyzeCrypto', () => {
  it('находит 17 кошельков и 5 мостов, все мосты ведут на счёт с риском 70+', () => {
    expect(c.wallets).toHaveLength(17)
    expect(c.bridges).toHaveLength(5)
    for (const b of c.bridges) expect(b.bankScore).toBeGreaterThanOrEqual(70)
    const banks = new Set(c.bridges.map((b) => b.bank))
    expect(banks).toEqual(new Set(['ACC0127', 'ACC0108', 'ACC0141', 'ACC0197', 'ACC0076']))
  })

  it('банковские оценки не меняются: ACC0127 в обоих файлах по-прежнему 99', () => {
    expect(res.accountById.get('ACC0127')!.score).toBe(99)
    expect(c.walletById.get('ACC0127')!.bankScore).toBe(99)
  })

  it('кошелёк у моста с рассылкой — высокий риск с причиной про мост', () => {
    const w = c.walletById.get('WLT0001')!
    expect(w.score).toBeGreaterThanOrEqual(70)
    expect(w.reasons[0]).toContain('ACC0076')
    expect(w.reasons.some((r) => r.includes('C000008'))).toBe(true)
  })

  it('транзитные кошельки у мостов — высокий риск', () => {
    for (const id of ['WLT0003', 'WLT0004', 'WLT0006'])
      expect(c.walletById.get(id)!.score).toBeGreaterThanOrEqual(70)
  })

  it('круг денег: 300 000 вернулся в WLT0010 через двух других', () => {
    const w = c.walletById.get('WLT0010')!
    expect(w.score).toBeGreaterThanOrEqual(70)
    // В деньгах разделитель — неразрывный пробел (см. money() в format.ts).
    expect(w.reasons[0]).toContain('300\u00a0000')
    expect(w.reasons[0]).toContain('2 других счёта')
  })

  it('звено цепи между кошельками у моста поднимает WLT0005', () => {
    const w = c.walletById.get('WLT0005')!
    expect(w.score).toBeGreaterThanOrEqual(70)
    expect(w.reasons.some((r) => r.includes('C000004'))).toBe(true)
  })

  it('обычные кошельки без признаков — низкий риск', () => {
    for (const id of ['WLT0008', 'WLT0009', 'WLT0011'])
      expect(c.walletById.get(id)!.score).toBeLessThan(40)
    expect(c.wallets.every((w) => w.score >= 0 && w.score <= 99)).toBe(true)
  })

  it('у каждого кошелька с риском 70+ есть хотя бы одна причина', () => {
    for (const w of c.wallets.filter((x) => x.score >= 70)) expect(w.reasons.length).toBeGreaterThanOrEqual(1)
  })
})
