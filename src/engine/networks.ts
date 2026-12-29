/**
 * Сети: случаи, у которых есть общий счёт. Это связные компоненты графа подозрительных переводов.
 * Магазины не учитываются, иначе они связали бы всех со всеми.
 */
import type { Case, Result } from './types'

export interface Network {
  accounts: string[]
  cases: Case[]
  tx: string[]
  amount: number
  /** Счета, которые встречаются в нескольких случаях. */
  bridges: { id: string; cases: number[] }[]
}

export function findNetworks(res: Result): Network[] {
  const root = new Map<string, string>()
  const find = (x: string): string => {
    while (root.get(x) !== x) x = root.get(x)!
    return x
  }
  const members = (c: Case) => Object.keys(c.roles).filter((a) => !res.shops.has(a))
  for (const c of res.cases) {
    const ids = members(c)
    for (const a of ids) if (!root.has(a)) root.set(a, a)
    for (const a of ids) root.set(find(a), find(ids[0]))
  }
  const groups = new Map<string, Case[]>()
  for (const c of res.cases) {
    const k = find(members(c)[0])
    groups.get(k)?.push(c) ?? groups.set(k, [c])
  }
  return [...groups.values()].map((cases) => {
    const seen = new Map<string, number[]>()
    for (const c of cases) for (const a of members(c)) seen.get(a)?.push(c.no) ?? seen.set(a, [c.no])
    return {
      cases, accounts: [...seen.keys()], tx: [...new Set(cases.flatMap((c) => c.tx))],
      amount: cases.reduce((s, c) => s + c.amount, 0),
      bridges: [...seen].filter(([, n]) => n.length > 1).map(([id, n]) => ({ id, cases: n })).sort((a, b) => b.cases.length - a.cases.length),
    }
  }).sort((a, b) => b.cases.length - a.cases.length || b.amount - a.amount)
}
