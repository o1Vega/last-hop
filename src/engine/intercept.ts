/**
 * Точка перехвата: когда система заметила бы схему, если бы операции приходили по одной.
 * Для каждого шага анализируется только то, что уже произошло. Будущее движку не передаётся.
 */
import { analyze } from './engine'
import type { Case, Result, Short, Tx } from './types'

export interface Intercept {
  step: number // номер перевода в случае, с которого виден высокий риск
  tx: Tx
  score: number
  reasons: string[]
  shorts: Short[]
  leftMin: number // минут до последнего перевода
}

export function scoreAtArrival(all: Tx[], id: string) {
  const i = all.findIndex((t) => t.id === id)
  return analyze(all.slice(0, i + 1)).byId.get(id)!
}

export function findIntercept(res: Result, c: Case): Intercept | null {
  for (let k = 0; k < c.tx.length; k++) {
    const i = res.tx.findIndex((t) => t.id === c.tx[k])
    const then = analyze(res.tx.slice(0, i + 1)).byId
    const seen = c.tx.slice(0, k + 1).map((id) => then.get(id)!)
    const top = seen.reduce((a, b) => (b.score > a.score ? b : a))
    if (top.score >= 70)
      return { step: k + 1, tx: res.tx[i], score: top.score, reasons: top.reasons, shorts: top.shorts, leftMin: (c.end - res.tx[i].time) / 60000 }
  }
  return null
}
