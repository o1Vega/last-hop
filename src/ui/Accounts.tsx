import { useMemo, useState } from 'react'
import { brief, level, money, num, stamp, upper } from '../engine/format'
import { tr } from '../engine/lang'
import type { Result } from '../engine/types'
import type { Mark } from '../App'
import { Brief } from './Brief'
import { Graph } from './Graph'
import type { GEdge } from './layout'

const LIMIT = 36

/** Соседи на 1–2 шага. Через магазины и работодателей не идём: они связывают всех со всеми. */
export function neighbours(res: Result, id: string, steps: number, risky: boolean) {
  const tx = res.tx.filter((t) => !risky || t.score >= 70)
  const dist = new Map([[id, 0]])
  for (let s = 1; s <= steps; s++)
    for (const t of tx)
      for (const [a, b] of [[t.from, t.to], [t.to, t.from]]) {
        if (dist.get(a) !== s - 1 || dist.has(b)) continue
        if (a !== id && (res.shops.has(a) || res.employers.has(a))) continue
        dist.set(b, s)
      }
  const score = (a: string) => res.accountById.get(a)!.score
  const near = [...dist.keys()].sort((a, b) => dist.get(a)! - dist.get(b)! || score(b) - score(a))
  const keep = new Set(near.slice(0, LIMIT))
  // Несколько переводов между двумя счетами рисуем одной стрелкой.
  const pairs = new Map<string, GEdge & { n: number }>()
  for (const t of tx) {
    if (!keep.has(t.from) || !keep.has(t.to)) continue
    const k = t.from + '\n' + t.to
    const e = pairs.get(k)
    if (!e) pairs.set(k, { id: t.id, from: t.from, to: t.to, amount: t.amount, score: t.score, time: t.time, n: 1 })
    else Object.assign(e, { amount: e.amount + t.amount, n: e.n + 1, ...(t.score > e.score ? { score: t.score, id: t.id, time: t.time } : {}) })
  }
  const edges = [...pairs.values()].map((e) => ({ ...e, label: e.n > 1 ? tr(`${num(e.n, 'transfer')}, самый рискованный ${e.id}`, `${num(e.n, 'transfer')}, ең тәуекелдісі ${e.id}`, `${num(e.n, 'transfer')}, riskiest is ${e.id}`) : e.id }))
  return { nodes: [...keep], edges, hidden: dist.size - keep.size }
}

interface Props {
  res: Result
  id: string
  setId: (id: string) => void
  marks: Record<string, Mark>
  setMark: (key: string, m: Mark | null) => void
  openCase: (no: number) => void
  openReport: () => void
}

export function AccountsView({ res, id, setId, marks, setMark, openCase, openReport }: Props) {
  const [find, setFind] = useState('')
  const [steps, setSteps] = useState(2)
  const [risky, setRisky] = useState(true)
  const acc = res.accountById.get(id) ?? res.accounts[0]
  const list = res.accounts.filter((a) => a.id.toLowerCase().includes(find.trim().toLowerCase()))
  const only = risky && acc.cases.length > 0
  const g = useMemo(() => neighbours(res, acc.id, steps, only), [res, acc.id, steps, only])
  const tx = useMemo(() => res.tx.filter((t) => t.from === acc.id || t.to === acc.id).sort((a, b) => b.score - a.score || b.amount - a.amount), [res, acc.id])
  const marked = marks[`acc:${acc.id}`]
  return (
    <div className="desk">
      <nav className="cases" aria-label={tr('Счета', 'Шоттар', 'Accounts')}>
        <div className="cases-top">
          <h2>{num(res.accounts.length, 'account')}</h2>
          <input id="find-acc" type="search" placeholder={tr('Найти счёт', 'Шот іздеу', 'Find account')} aria-label={tr('Найти счёт', 'Шот іздеу', 'Find account')} value={find} onChange={(e) => setFind(e.target.value)} />
        </div>
        <ul>
          {list.slice(0, 120).map((a) => (
            <li key={a.id}>
              <button aria-current={a.id === acc.id} onClick={() => setId(a.id)}>
                <span className={`score ${level(a.score)}`}>{a.score}</span>
                <span className="what"><b>{a.id}</b><small>{a.role}</small></span>
              </button>
            </li>
          ))}
          {!list.length && <li className="none">{tr('Такого счёта нет в файле', 'Файлда мұндай шот жоқ', 'No such account in this file')}</li>}
          {list.length > 120 && <li className="none">{tr('Показаны первые 120. Найдите нужный по номеру', 'Алғашқы 120 көрсетілді. Керегін нөмірі бойынша іздеңіз', 'Showing the first 120. Search by number')}</li>}
        </ul>
      </nav>
      <section className="stage">
        <div className="stage-top">
          <div className="count small"><strong>{acc.id}</strong><span>{only ? tr('только подозрительные переводы', 'тек күмәнді аударымдар', 'suspicious transfers only') : tr('все переводы', 'барлық аударымдар', 'all transfers')}{g.hidden ? tr(`, не поместилось: ${num(g.hidden, 'account')}`, `, сыймады: ${num(g.hidden, 'account')}`, `, not shown: ${num(g.hidden, 'account')}`) : ''}</span></div>
          <div className="switches">
            <button className="ghost" aria-pressed={steps === 2} onClick={() => setSteps(steps === 1 ? 2 : 1)}>{steps === 1 ? tr('Показать шире', 'Кеңірек көрсету', 'Show wider') : tr('Только соседи', 'Тек көршілер', 'Neighbours only')}</button>
            {acc.cases.length > 0 && <button className="ghost" aria-pressed={!risky} onClick={() => setRisky(!risky)}>{risky ? tr('Все переводы', 'Барлық аударымдар', 'All transfers') : tr('Только подозрительные', 'Тек күмәнділер', 'Suspicious only')}</button>}
          </div>
        </div>
        <div className="field"><Graph res={res} nodes={g.nodes} edges={g.edges} center={acc.id} onPick={setId} /></div>
      </section>
      <section className="side">
        <h1 className="sumup">{tr('Риск', 'Тәуекел', 'Risk')} {acc.score}<small>{upper(acc.role)}</small></h1>
        <dl>
          <div><dt>{tr('Получил', 'Алды', 'Received')}</dt><dd>{money(acc.gotSum)}<small>{num(acc.gotN, 'transfer')}</small></dd></div>
          <div><dt>{tr('Отправил', 'Жіберді', 'Sent')}</dt><dd>{money(acc.sentSum)}<small>{num(acc.sentN, 'transfer')}</small></dd></div>
        </dl>
        {acc.cases.length ? <>
          <h3>{tr('Где участвует', 'Қайда қатысады', 'Takes part in')}</h3>
          <ul className="mini">{acc.cases.map((n) => {
            const c = res.cases[n - 1]
            return <li key={n}><button className="quiet" onClick={() => openCase(n)}><span className={`score ${level(c.score)}`}>{c.score}</span><span>{money(c.amount)}<small>{c.short}</small></span></button></li>
          })}</ul>
        </> : <p className="note">{upper(acc.reasons[0])}</p>}
        <Brief res={res} acc={acc} />
        <div className="decide row">
          <button className={marked ? 'on' : ''} aria-pressed={!!marked} onClick={() => setMark(`acc:${acc.id}`, marked ? null : { status: 'check', note: '' })}>{marked ? tr('На проверке', 'Тексеруде', 'Under review') : tr('На проверку', 'Тексеруге', 'Review')}</button>
          <button className="quiet" onClick={openReport}>{tr('Отчёт', 'Есеп', 'Report')}</button>
        </div>
      </section>
      <details className="ops">
        <summary>{tr('Переводы счёта', 'Шот аударымдары', 'Account transfers')}: {tx.length}</summary>
        <div className="scroll">
          <table>
            <thead><tr><th>{tr('Операция', 'Операция', 'Transaction')}</th><th>{tr('Время', 'Уақыты', 'Time')}</th><th>{tr('Откуда', 'Қайдан', 'From')}</th><th>{tr('Куда', 'Қайда', 'To')}</th><th className="r">{tr('Сумма', 'Сома', 'Amount')}</th><th className="r">{tr('Риск', 'Тәуекел', 'Risk')}</th><th>{tr('Причины', 'Себептері', 'Reasons')}</th></tr></thead>
            <tbody>
              {tx.slice(0, 40).map((t) => (
                <tr key={t.id}><td>{t.id}</td><td>{stamp(t.time)}</td><td>{t.from}</td><td>{t.to}</td><td className="r">{money(t.amount)}</td>
                  <td className="r"><span className={`score ${level(t.score)}`}>{t.score}</span></td><td className="long">{brief(t)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        {tx.length > 40 && <p className="note">{tr(`Показаны 40 самых рискованных из ${tx.length}.`, `${tx.length} ішінен ең тәуекелді 40 көрсетілді.`, `Showing the 40 riskiest of ${tx.length}.`)}</p>}
      </details>
    </div>
  )
}
