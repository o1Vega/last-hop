/** Точность и полнота на размеченных файлах, которых правила раньше не видели. */
import { analyze } from './engine'
import { hour } from './format'
import { FLAGGED, isolationForest } from './ml'
import { generate, type Label } from './synth'

export interface Score { found: number; wrong: number; missed: number; precision: number; recall: number }
export interface Quality {
  files: number
  operations: number
  ours: Score
  simple: Score
  ml: Score
  byKind: { kind: Label; found: number; total: number }[]
}
const finish = (found: number, wrong: number, missed: number): Score =>
  ({ found, wrong, missed, precision: found / Math.max(1, found + wrong), recall: found / Math.max(1, found + missed) })

export function evaluate(seeds: number[]): Quality {
  const ours = [0, 0, 0]
  const simple = [0, 0, 0]
  const ml = [0, 0, 0]
  const kinds = new Map<Label, { found: number; total: number }>()
  let operations = 0
  for (const seed of seeds) {
    const { tx, truth } = generate(seed)
    operations += tx.length
    const amounts = tx.map((t) => t.amount).sort((a, b) => a - b)
    const median = amounts[amounts.length >> 1]
    const forest = isolationForest(tx, seed)
    for (const t of analyze(tx).tx) {
      const kind = truth.get(t.id)
      const flags: [number[], boolean][] = [
        [ours, t.score >= 70],
        [simple, t.amount > 10 * median || hour(t.time) < 6],
        [ml, (forest.anomaly.get(t.id) ?? 0) >= FLAGGED],
      ]
      for (const [s, hit] of flags) if (hit) s[kind ? 0 : 1]++
        else if (kind) s[2]++
      if (kind) {
        const k = kinds.get(kind) ?? { found: 0, total: 0 }
        k.total++
        if (t.score >= 70) k.found++
        kinds.set(kind, k)
      }
    }
  }
  return {
    files: seeds.length, operations,
    ours: finish(ours[0], ours[1], ours[2]), simple: finish(simple[0], simple[1], simple[2]), ml: finish(ml[0], ml[1], ml[2]),
    byKind: [...kinds].map(([kind, k]) => ({ kind, ...k })).sort((a, b) => b.found / b.total - a.found / a.total),
  }
}
