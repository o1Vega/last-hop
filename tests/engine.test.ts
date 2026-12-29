import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { decode, LoadError, loadTransactions, parseTime, resultsCsv } from '../src/engine/csv'
import { analyze } from '../src/engine/engine'
import { checkIds, prompt } from '../src/engine/ask'
import { brief } from '../src/engine/brief'
import { setLang } from '../src/engine/lang'
import { findNetworks } from '../src/engine/networks'
import { evaluate } from '../src/engine/quality'
import { findIntercept } from '../src/engine/intercept'

const read = (n: string) => readFileSync(`tests/fixtures/${n}`)
const load = (n: string) => loadTransactions(decode(read(n))).tx
const HEAD = 'transaction_id,timestamp,sender_account,receiver_account,amount,channel,city,sender_account_age_days\n'

describe('совпадение с эталонной версией на Python', () => {
  for (const name of ['demo', 'synth1001', 'synth1002', 'synth1003'])
    it(name, () => {
      const want = JSON.parse(read(`${name}.json`).toString())
      const r = analyze(load(`${name}.csv`))
      expect(Object.fromEntries(r.tx.map((t) => [t.id, t.score]))).toEqual(want.tx)
      expect(Object.fromEntries(r.accounts.map((a) => [a.id, a.score]))).toEqual(want.acc)
      const key = (c: unknown[]) => JSON.stringify(c)
      expect(r.cases.map((c) => key([c.kind, [...c.tx].sort(), c.score])).sort()).toEqual(want.cases.map(key).sort())
    })
})

describe('демо-файл', () => {
  const r = analyze(load('demo.csv'))
  it('results.csv в корне совпадает с движком', () => {
    expect(readFileSync('results.csv', 'utf8')).toBe(resultsCsv(r.tx))
  })
  it('у каждой операции 1–3 причины', () => {
    for (const t of r.tx) expect(t.reasons.length >= 1 && t.reasons.length <= 3 && t.reasons.every(Boolean)).toBe(true)
  })
  it('зарплаты, складчина и покупки не попадают в высокий риск', () => {
    expect(r.benign.length).toBe(7)
    for (const b of r.benign) for (const id of b.tx) expect(r.byId.get(id)!.score).toBeLessThan(70)
  })
  it('все цепочки видны с первого перевода, без знания будущего', () => {
    const left = r.cases.filter((c) => c.kind === 'chain').map((c) => {
      const i = findIntercept(r, c)!
      expect(i.step).toBe(1)
      return Math.round(i.leftMin)
    })
    expect(left).toEqual([78, 76, 83, 81, 76, 47])
  })
  it('город или возраст счёта сами по себе не дают высокий риск', () => {
    for (const t of r.tx.filter((t) => t.score >= 70))
      expect(t.signals.some((s) => !['travel', 'new_account'].includes(s.code) && s.weight >= 0.25)).toBe(true)
  })
})

describe('загрузка', () => {
  const bad = (s: string) => () => loadTransactions(s)
  it('понятные ошибки', () => {
    expect(bad('')).toThrow(LoadError)
    expect(bad('a,b\n1,2')).toThrow(/не хватает колонок/)
    expect(bad(HEAD)).toThrow(/ни одной корректной/)
    expect(() => decode(new Uint8Array([0x50, 0x4b, 3, 4]))).toThrow(/не CSV/)
  })
  it('пропускает плохие строки и говорит о них', () => {
    const r = loadTransactions(HEAD + 'T1,2026-11-01 10:00:00,A,B,100,web,X,5\nT1,2026-11-01 10:00:00,A,B,100,web,X,5\nT2,вчера,A,B,1,web,X,5\nT3,2026-11-01,A,B,-5,web,X,5\nT4,2026-11-01,A\n')
    expect(r.tx.length).toBe(1)
    expect(r.problems.length).toBe(3)
    expect(analyze(r.tx).tx[0].score).toBeLessThan(40)
  })
  it('точка с запятой, BOM, пробелы в суммах, кавычки', () => {
    const r = loadTransactions('\ufeff' + HEAD.replaceAll(',', ';') + 'T1;01.11.2026 09:05;A;"B;1";49 900,50;web;Актобе;\r\n')
    expect(r.tx[0]).toMatchObject({ to: 'B;1', amount: 49900.5, age: null })
    expect(parseTime('2026-02-30')).toBeNull()
  })
})

describe('бонусы', () => {
  const r = analyze(load('demo.csv'))
  it('качество на новых файлах заметно выше простого правила', () => {
    const q = evaluate(Array.from({ length: 10 }, (_, i) => 5000 + i))
    expect(q.ours.precision).toBeGreaterThan(0.85)
    expect(q.ours.recall).toBeGreaterThan(0.8)
    expect(q.ours.precision).toBeGreaterThan(q.simple.precision + 0.2)
  })
  it('сети покрывают все случаи по одному разу', () => {
    const nos = findNetworks(r).flatMap((n) => n.cases.map((c) => c.no)).sort((a, b) => a - b)
    expect(nos).toEqual(r.cases.map((c) => c.no))
  })
  it('справка есть у каждого счёта и ссылается только на настоящие операции', () => {
    for (const a of r.accounts) {
      const text = brief(r, a)
      expect(text.length).toBeGreaterThan(60)
      for (const id of text.match(/T\d{6}/g) ?? []) expect(r.byId.has(id)).toBe(true)
    }
  })
})

describe('вопрос к ИИ', () => {
  const r = analyze(load('demo.csv'))
  it('выдуманный номер операции или счёта замечен', () => {
    const a = r.accountById.get(r.cases[0].tx.map((id) => r.byId.get(id)!.to)[0])!
    const real = r.tx.find((t) => t.to === a.id)!.id
    expect(prompt(r, a)).toContain(a.id)
    expect(checkIds(r, a, `${real}, ${a.id}`)).toEqual({ found: 2, wrong: [] })
    expect(checkIds(r, a, `${real}, T999999, ACC9999`).wrong).toEqual(['T999999', 'ACC9999'])
  })
  it('запрос остаётся коротким для любого счёта', () => {
    for (const a of r.accounts) expect(prompt(r, a).length).toBeLessThan(16000)
  })
})

describe('языки', () => {
  const ru = analyze(load('demo.csv'))
  for (const l of ['kk', 'en'] as const)
    it(`${l}: оценки те же, тексты переведены`, () => {
      setLang(l)
      const r = analyze(load('demo.csv'))
      setLang('ru')
      expect(r.tx.map((t) => t.score)).toEqual(ru.tx.map((t) => t.score))
      const texts = [...r.tx.flatMap((t) => t.reasons), ...r.cases.flatMap((c) => [c.title, c.story, ...c.checks]), ...r.accounts.flatMap((a) => [a.role, ...a.reasons]), ...r.benign.flatMap((b) => [b.title, b.why])]
      const russian = new Set([...ru.tx.flatMap((t) => t.reasons), ...ru.cases.flatMap((c) => [c.title, c.story])])
      for (const s of texts) {
        expect(russian.has(s)).toBe(false)
        if (l === 'en') expect(s).not.toMatch(/[А-Яа-я]/)
      }
    })
})
