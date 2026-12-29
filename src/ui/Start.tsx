import { useEffect, useMemo, useRef, useState } from 'react'
import { clock, money, num } from '../engine/format'
import { lang, tr } from '../engine/lang'
import type { Case, Result } from '../engine/types'
import { autoplay } from './Intercept'
import { calm } from './live'
import { spotOf } from './Queue'

interface Props { res: Result; openCase: (n: number) => void; go: (t: 'intercept' | 'data') => void }

export function StartView({ res, openCase, go }: Props) {
  // Главная история: первый случай, где после сигнала ещё оставалось время.
  const lead = useMemo(() => {
    for (const c of res.cases.slice(0, 12)) {
      const spot = spotOf(res, c)
      if (spot && spot.leftMin >= 1) return { c, spot }
    }
    return null
  }, [res])
  if (!lead)
    return (
      <section className="start">
        <h1>{res.cases.length ? tr(`Найдено случаев: ${res.cases.length}`, `Табылған жағдайлар: ${res.cases.length}`, `Cases found: ${res.cases.length}`) : tr('Схем не найдено', 'Схема табылмады', 'No schemes found')}</h1>
        <p>{res.cases.length ? tr('Каждый замечен сразу, на самой операции.', 'Әрқайсысы операцияның өзінде бірден байқалды.', 'Each was noticed at once, on the transaction itself.') : tr('В этом файле нет подозрительных случаев.', 'Бұл файлда күмәнді жағдай жоқ.', 'There are no suspicious cases in this file.')}</p>
        <button onClick={() => go(res.cases.length ? 'intercept' : 'data')}>{res.cases.length ? tr('Открыть случаи', 'Жағдайларды ашу', 'Open cases') : tr('Открыть операции', 'Операцияларды ашу', 'Open transactions')}</button>
      </section>
    )
  const m = Math.round(lead.spot.leftMin)
  const long = m >= 120
  const n = long ? Math.round(m / 60) : m
  const noun = long ? 'hour' : 'minute'
  return (
    <section className="start">
      <p className="lead"><b>Last Hop</b> {tr('находит цепочки подозрительных переводов и показывает, сколько времени есть на проверку', 'күмәнді аударымдар тізбегін тауып, тексеруге қанша уақыт барын көрсетеді', 'finds chains of suspicious transfers and shows how much time there is to check them')}</p>
      {lang() === 'kk' ? <h1>Аналитикте<br /><b>{num(n, noun)}</b> болды</h1> : <h1>{tr('У аналитика', '', 'The analyst')}<br />{tr('было', '', 'had')} <b>{num(n, noun)}</b></h1>}
      <p>{money(lead.c.amount)} {lead.c.short}. {tr(`Last Hop заметил на ${lead.spot.step}-м переводе.`, `Last Hop ${lead.spot.step}-аударымда байқады.`, `Last Hop noticed it on transfer ${lead.spot.step}.`)}</p>
      <button onClick={() => { autoplay.on = true; openCase(lead.c.no) }}>{tr('Показать, как это было', 'Қалай болғанын көрсету', 'Show how it happened')}</button>
      <Road res={res} c={lead.c} step={lead.spot.step} />
      <ol className="steps">
        <li><b>{tr('Заметить', 'Байқау', 'Notice')}</b><span>{tr(`${num(res.cases.length, 'case')} на ${num(res.tx.length, 'transfer')}`, `${num(res.tx.length, 'transfer')} ішінен ${num(res.cases.length, 'case')}`, `${num(res.cases.length, 'case')} in ${num(res.tx.length, 'transfer')}`)}</span></li>
        <li><b>{tr('Спросить', 'Сұрау', 'Ask')}</b><span>{tr('Вопросы владельцу вместо кода из SMS', 'SMS кодының орнына иесіне сұрақтар', 'Questions to the owner instead of an SMS code')}</span></li>
        <li><b>{tr('Успеть', 'Үлгеру', 'Be in time')}</b><span>{tr('Решает аналитик, пока деньги в пути', 'Ақша жолда жатқанда аналитик шешеді', 'The analyst decides while the money is moving')}</span></li>
      </ol>
    </section>
  )
}

/** Путь денег: счета по порядку, между ними едет одна точка. */
function Road({ res, c, step }: { res: Result; c: Case; step: number }) {
  const box = useRef<HTMLDivElement>(null)
  const way = useRef<SVGPathElement>(null)
  const cash = useRef<SVGCircleElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }))
    ro.observe(box.current!)
    return () => ro.disconnect()
  }, [])
  const { w, h } = size
  const stops = useMemo(() => {
    const ops = c.tx.map((id) => res.byId.get(id)!)
    const all = [{ top: ops[0].from, mark: '', sub: clock(ops[0].time) }, ...ops.map((t, i) => {
      const last = i === ops.length - 1
      const seen = i === step - 1
      return { top: t.to, mark: last ? 'last' : seen ? 'seen' : '', sub: clock(t.time) + (last ? tr(', ушли', ', кетті', ', gone') : seen ? tr(', замечено', ', байқалды', ', noticed') : '') }
    })]
    const max = w < 560 ? 4 : 7 // длинный путь показываем началом и концом
    const show = all.length <= max ? all : [...all.slice(0, max - 1), all[all.length - 1]]
    return show.map((s, i) => ({ ...s, x: 48 + (i * (w - 96)) / (show.length - 1), y: h * (i % 2 ? 0.62 : 0.24) }))
  }, [c, res, w, h, step])
  const d = stops.map((s, i) => {
    if (!i) return `M${s.x} ${s.y}`
    const p = stops[i - 1]
    const mid = (p.x + s.x) / 2
    return `C${mid} ${p.y} ${mid} ${s.y} ${s.x} ${s.y}`
  }).join('')
  useEffect(() => {
    if (!w || calm()) return
    const length = way.current!.getTotalLength()
    let id = requestAnimationFrame(function tick(t) {
      const p = Math.max(0, ((t / 5200) % 1.15))
      const at = way.current!.getPointAtLength(length * Math.min(1, p))
      cash.current!.setAttribute('transform', `translate(${at.x} ${at.y})`)
      cash.current!.style.opacity = p > 1 ? '0' : '1'
      id = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(id)
  }, [w, h, d])
  const total = res.byId.get(c.tx[0])!.amount
  return (
    <div className="road" ref={box}>
      {w > 0 && <svg role="img" aria-label={`${stops.map((s) => s.top).join(' → ')}, ${money(total)}`}>
        <defs>
          <linearGradient id="way" gradientUnits="userSpaceOnUse" x1={0} x2={w}>
            <stop offset="55%" stopColor="var(--accent)" /><stop offset="96%" stopColor="var(--high)" />
          </linearGradient>
        </defs>
        <path ref={way} d={d} className="way" pathLength={1} />
        {stops.map((s) => (
          <g key={s.x} className={s.mark} transform={`translate(${s.x} ${s.y})`}>
            <circle r={11} />
            <text y={37}>{s.top.slice(0, 10)}</text>
            <text y={57} className="small">{s.sub}</text>
          </g>
        ))}
        <circle ref={cash} r={8} className="cash" style={{ opacity: 0 }} />
      </svg>}
    </div>
  )
}
