import { useMemo, useState } from 'react'
import { level, money, num } from '../engine/format'
import { tr } from '../engine/lang'
import { findNetworks } from '../engine/networks'
import type { Result } from '../engine/types'
import { Graph } from './Graph'
import type { GEdge } from './layout'

export function NetworksView({ res, openCase, openAccount }: { res: Result; openCase: (n: number) => void; openAccount: (id: string) => void }) {
  const nets = useMemo(() => findNetworks(res), [res])
  const [i, setI] = useState(0)
  const net = nets[Math.min(i, nets.length - 1)]
  const edges: GEdge[] = useMemo(() => {
    const pairs = new Map<string, GEdge & { n: number }>()
    for (const id of net?.tx ?? []) {
      const t = res.byId.get(id)!
      if (res.shops.has(t.to)) continue
      const e = pairs.get(t.from + '\n' + t.to)
      if (e) Object.assign(e, { amount: e.amount + t.amount, n: e.n + 1, label: num(e.n + 1, 'transfer') })
      else pairs.set(t.from + '\n' + t.to, { id: t.id, from: t.from, to: t.to, amount: t.amount, score: t.score, time: t.time, n: 1 })
    }
    return [...pairs.values()]
  }, [net, res])
  if (!net) return <section className="empty"><h2>{tr('Групп нет', 'Топтар жоқ', 'No groups')}</h2><p>{tr('В этом файле не нашлось подозрительных случаев.', 'Бұл файлда күмәнді жағдай табылмады.', 'No suspicious cases were found in this file.')}</p></section>
  const name = (n: typeof net) => n.cases.length > 1 ? tr(`${num(n.cases.length, 'case')} с общими счетами`, `Ортақ шоттары бар ${num(n.cases.length, 'case')}`, `${num(n.cases.length, 'case')} sharing accounts`) : money(n.cases[0].amount)
  return (
    <div className="desk">
      <nav className="cases" aria-label={tr('Связанные случаи', 'Байланысты жағдайлар', 'Linked cases')}>
        <div className="cases-top">
          <h2>{num(nets.length, 'network')}</h2>
        </div>
        <ul>
          {nets.map((n, k) => (
            <li key={n.tx[0]}>
              <button aria-current={n === net} onClick={() => setI(k)}>
                <span className="score low">{n.accounts.length}</span>
                <span className="what"><b>{name(n)}</b><small>{n.cases.length > 1 ? num(n.accounts.length, 'account') : n.cases[0].short}</small></span>
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <section className="stage">
        <div className="stage-top">
          <div className="count small"><strong>{num(net.accounts.length, 'account')}</strong><span>{num(net.cases.length, 'case')}, {num(net.tx.length, 'risky')}</span></div>
        </div>
        <div className="field"><Graph res={res} nodes={net.accounts} edges={edges} kind={net.cases.length === 1 ? net.cases[0].kind : ''} onPick={openAccount} rings={net.bridges.map((b) => b.id)} /></div>
      </section>
      <section className="side">
        <h1>{name(net)}</h1>
        {net.bridges.length > 0 && <>
          <p>{tr('Общие счета обведены. Проверяйте эти случаи вместе.', 'Ортақ шоттар қоршалған. Бұл жағдайларды бірге тексеріңіз.', 'Shared accounts are circled. Check these cases together.')}</p>
          <h3>{tr('Общие счета', 'Ортақ шоттар', 'Shared accounts')}</h3>
          <ul className="reasons">{net.bridges.slice(0, 5).map((b) => <li key={b.id}><button className="link" onClick={() => openAccount(b.id)}>{b.id}</button> {tr('в случаях', 'жағдайларда', 'in cases')} {b.cases.join(', ')}</li>)}</ul>
        </>}
        <h3>{tr('Случаи', 'Жағдайлар', 'Cases')}</h3>
        <ul className="mini">
          {net.cases.map((c) => (
            <li key={c.no}><button className="quiet" onClick={() => openCase(c.no)}><span className={`score ${level(c.score)}`}>{c.score}</span><span>{money(c.amount)}<small>{c.short}</small></span></button></li>
          ))}
        </ul>
      </section>
    </div>
  )
}
