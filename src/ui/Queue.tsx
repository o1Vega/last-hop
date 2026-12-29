import { useEffect, useState } from 'react'
import { decimal } from '../engine/format'
import { findIntercept, type Intercept } from '../engine/intercept'
import { tr } from '../engine/lang'
import type { Case, Result } from '../engine/types'

export type Sort = 'risk' | 'time' | 'sum'

/** Поиск точки сигнала пересчитывает движок на части файла, поэтому результат запоминаем. */
const cache = new WeakMap<Result, Map<Case, Intercept | null>>()
export function spotOf(res: Result, c: Case): Intercept | null {
  let known = cache.get(res)
  if (!known) cache.set(res, (known = new Map()))
  if (!known.has(c)) known.set(c, findIntercept(res, c))
  return known.get(c)!
}

/** Минуты на реакцию: undefined, пока считаем; 0, если замечено на последней операции. */
export function useWindows(res: Result): (c: Case) => number | undefined {
  const [, tick] = useState(0)
  useEffect(() => {
    if (res.tx.length > 5000) return
    let i = 0
    let id = setTimeout(function step() {
      if (i >= res.cases.length) return
      spotOf(res, res.cases[i++])
      tick((n) => n + 1)
      id = setTimeout(step, 0) // по одному случаю за раз, чтобы экран не замирал
    }, 60)
    return () => clearTimeout(id)
  }, [res])
  return (c) => {
    const known = cache.get(res)
    if (!known?.has(c)) return undefined
    const left = known.get(c)?.leftMin ?? 0
    return left >= 1 ? left : 0
  }
}

/** «Время»: сначала те, где на реакцию меньше всего минут. Замеченные в последний момент стоят в конце. */
export function sortCases(list: Case[], sort: Sort, left: (c: Case) => number | undefined): Case[] {
  if (sort === 'sum') return [...list].sort((a, b) => b.amount - a.amount)
  if (sort === 'time') return [...list].sort((a, b) => (left(a) || 1e9) - (left(b) || 1e9) || b.score - a.score || a.no - b.no)
  return list
}

export function TimeLeft({ min }: { min: number | undefined }) {
  if (min === undefined) return null
  if (!min) return <span className="win none-left">{tr('сразу', 'бірден', 'at once')}</span>
  return <span className="win">{min < 120
    ? `${Math.round(min)} ${tr('мин', 'мин', 'min')}`
    : `${decimal(min / 60).replace(/[.,]0$/, '')} ${tr('ч', 'сағ', 'h')}`}</span>
}

export function QueueHead({ done, total, sort, setSort }: { done: number; total: number; sort: Sort; setSort: (s: Sort) => void }) {
  const options: [Sort, string][] = [['risk', tr('Риск', 'Тәуекел', 'Risk')], ['time', tr('Время', 'Уақыт', 'Time')], ['sum', tr('Сумма', 'Сома', 'Amount')]]
  return (
    <>
      <div className="progress">
        <span>{tr(`Разобрано ${done} из ${total}`, `${total} ішінен ${done} қаралды`, `${done} of ${total} reviewed`)}</span>
        <i aria-hidden="true"><b style={{ width: `${total ? (done / total) * 100 : 0}%` }} /></i>
      </div>
      <div className="sorts" role="group" aria-label={tr('Порядок', 'Реті', 'Order')}>
        {options.map(([k, name]) => <button key={k} aria-pressed={sort === k} onClick={() => setSort(k)}>{name}</button>)}
      </div>
    </>
  )
}
