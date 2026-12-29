/**
 * Follow the money: какой перевод продолжает какой.
 * Перевод A продолжается переводом B, если счёт получил A и вскоре отправил дальше
 * почти ту же сумму: одним переводом или несколькими. Группы связей дают транзит, цепочки и круги.
 */
import * as C from './config'
import type { Tx } from './types'

export interface Flow {
  kind: 'transit' | 'chain' | 'cycle'
  ops: Tx[]
  main: Tx[] // самый длинный путь
  path: string[] // счета на этом пути
  depth: Map<string, number>
  branched: boolean
}

function links(ops: Tx[]): [number, number][] {
  const out = new Map<string, number[]>()
  ops.forEach((t, i) => out.get(t.from)?.push(i) ?? out.set(t.from, [i]))
  const res: [number, number][] = []
  const taken = new Set<number>()
  ops.forEach((a, i) => {
    const next: { gap: number; j: number }[] = []
    for (const j of out.get(a.to) ?? []) {
      if (j <= i || taken.has(j)) continue
      const gap = (ops[j].time - a.time) / 60000
      if (gap > C.SLOW_MIN) break
      next.push({ gap, j })
    }
    const one = next.find(({ gap, j }) =>
      ops[j].amount <= a.amount && ops[j].amount >= (gap <= C.FAST_MIN ? C.KEEP_FAST : C.KEEP_SLOW) * a.amount)
    if (one) {
      res.push([i, one.j])
      taken.add(one.j)
      return
    }
    // Дробление: несколько переводов за полтора часа, вместе не меньше 80 %.
    const part: number[] = []
    let total = 0
    for (const { gap, j } of next)
      if (gap <= C.FAST_MIN && total + ops[j].amount <= a.amount && ops[j].amount >= 0.1 * a.amount) {
        part.push(j)
        total += ops[j].amount
      }
    if (part.length >= 2 && total >= C.KEEP_FAST * a.amount)
      for (const j of part) {
        res.push([i, j])
        taken.add(j)
      }
  })
  return res
}

export function buildFlows(ops: Tx[]): Flow[] {
  const pairs = links(ops)
  const root = new Map<number, number>()
  const find = (i: number): number => {
    while (root.get(i) !== i) i = root.get(i)!
    return i
  }
  for (const [a, b] of pairs) {
    for (const i of [a, b]) if (!root.has(i)) root.set(i, i)
    const [ra, rb] = [find(a), find(b)]
    if (ra !== rb) root.set(rb, ra)
  }
  const groups = new Map<number, number[]>()
  for (const i of root.keys()) {
    const r = find(i)
    groups.get(r)?.push(i) ?? groups.set(r, [i])
  }
  const next = new Map<number, number[]>()
  for (const [a, b] of pairs) next.get(a)?.push(b) ?? next.set(a, [b])

  return [...groups.values()].map((part) => {
    part.sort((a, b) => a - b) // операции уже упорядочены по времени, это и есть топологический порядок
    const depth = new Map(part.map((i) => [i, 1]))
    const prev = new Map<number, number>()
    for (const i of part)
      for (const j of next.get(i) ?? [])
        if (depth.get(i)! + 1 > depth.get(j)!) {
          depth.set(j, depth.get(i)! + 1)
          prev.set(j, i)
        }
    let last = part[0]
    for (const i of part) if (depth.get(i)! > depth.get(last)!) last = i
    let main: number[] = []
    for (let i: number | undefined = last; i !== undefined; i = prev.get(i)) main.unshift(i)
    let path = [ops[main[0]].from, ...main.map((i) => ops[i].to)]
    // Круг: путь вернулся на счёт, где уже был, минимум через два чужих счёта.
    let kind: Flow['kind'] = main.length >= 3 ? 'chain' : 'transit'
    search: for (let i = 0; i < path.length; i++)
      for (let j = i + 3; j < path.length; j++)
        if (path[i] === path[j]) {
          kind = 'cycle'
          path = path.slice(i, j + 1)
          main = main.slice(i, j)
          break search
        }
    return {
      kind, path,
      ops: part.map((i) => ops[i]),
      main: main.map((i) => ops[i]),
      depth: new Map([...depth].map(([i, d]) => [ops[i].id, d])),
      branched: part.some((i) => (next.get(i)?.length ?? 0) > 1),
    }
  })
}
