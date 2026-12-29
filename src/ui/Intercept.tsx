import { useEffect, useMemo, useRef, useState } from 'react'
import { brief, clock, day, level, minutes, money, num } from '../engine/format'
import { pick, tr, type Tri } from '../engine/lang'
import type { Intercept } from '../engine/intercept'
import { buildSurvey } from '../engine/questions'
import type { Case, CaseKind, Result, Tx } from '../engine/types'
import type { Mark } from '../App'
import { Graph } from './Graph'
import type { GEdge } from './layout'
import { calm, Minutes, Roll } from './live'
import { Phone } from './Phone'
import { QueueHead, sortCases, spotOf, TimeLeft, useWindows, type Sort } from './Queue'

const KIND: Record<CaseKind, Tri> = {
  chain: ['Цепочка посредников', 'Делдалдар тізбегі', 'Chain of middlemen'], cycle: ['Деньги по кругу', 'Айналған ақша', 'Money in a loop'],
  transit: ['Быстрый транзит', 'Жылдам транзит', 'Fast pass-through'], fanin: ['Сбор от многих', 'Көп адамнан жинау', 'Collected from many'],
  structuring: ['Дробление суммы', 'Соманы бөлшектеу', 'Split amount'], night_burst: ['Ночная серия', 'Түнгі серия', 'Night series'],
  travel: ['Два города сразу', 'Бірден екі қала', 'Two cities at once'], spike: ['Нетипичная сумма', 'Әдеттен тыс сома', 'Unusual amount'],
}
/** «Показать, как это было» открывает случай и сразу запускает историю. */
export const autoplay = { on: false }

export const kindName = (k: CaseKind) => pick(KIND[k])
const FLIGHT = 0.07 // доля шкалы, пока деньги летят по стрелке

/** Прокручивает список к выбранному случаю, не двигая саму страницу. */
function reveal(li: HTMLLIElement | null) {
  const ul = li?.parentElement
  if (!li || !ul) return
  const [a, b] = [li.getBoundingClientRect(), ul.getBoundingClientRect()]
  if (a.top < b.top || a.bottom > b.bottom) ul.scrollTop += a.top - b.top
  if (a.left < b.left || a.right > b.right) ul.scrollLeft += a.left - b.left - 16
}

interface Props {
  res: Result
  no: number
  setNo: (n: number) => void
  marks: Record<string, Mark>
  setMark: (key: string, m: Mark | null) => void
  openAccount: (id: string) => void
}

export function InterceptView({ res, no, setNo, marks, setMark, openAccount }: Props) {
  const [kind, setKind] = useState('')
  const [sort, setSort] = useState<Sort>('risk')
  const left = useWindows(res)
  const markOf = (c: Case) => marks[`case:${c.tx[0]}:${c.kind}`]
  // Стрелки вверх и вниз переключают случаи, если фокус не в поле ввода.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || e.ctrlKey || e.metaKey || e.altKey) return
      if ((e.target as HTMLElement).closest('input, textarea, select, .side')) return
      const i = list.findIndex((c) => c.no === current?.no) + (e.key === 'ArrowDown' ? 1 : -1)
      if (!list[i]) return
      e.preventDefault()
      setNo(list[i].no)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const kinds = [...new Set(res.cases.map((c) => c.kind))]
  const list = sortCases(res.cases.filter((c) => !kind || c.kind === kind), sort, left)
  const current = res.cases.find((c) => c.no === no) ?? res.cases[0]
  const at = list.findIndex((c) => c.no === current?.no)
  const next = [...list.slice(at + 1), ...list.slice(0, at + 1)].find((c) => c.no !== current?.no && !markOf(c)?.status)
  if (!current)
    return (
      <section className="empty">
        <h2>{tr('Подозрительных случаев нет', 'Күмәнді жағдайлар жоқ', 'No suspicious cases')}</h2>
        <p>{tr('Все операции с оценками лежат в разделе «Данные».', 'Бағасы бар барлық операциялар «Деректер» бөлімінде орналасқан.', 'All transactions with their scores are in the Data section.')}</p>
      </section>
    )
  return (
    <div className="desk">
      <nav className="cases" aria-label={tr('Случаи', 'Жағдайлар', 'Cases')}>
        <div className="cases-top">
          <h2>{num(list.length, 'case')}</h2>
          <select id="kind" aria-label={tr('Вид схемы', 'Схема түрі', 'Type of scheme')} value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="">{tr('Все схемы', 'Барлық схемалар', 'All schemes')}</option>
            {kinds.map((k) => <option key={k} value={k}>{kindName(k)}</option>)}
          </select>
          <QueueHead done={list.filter((c) => markOf(c)?.status).length} total={list.length} sort={sort} setSort={setSort} />
        </div>
        <ul>
          {list.map((c) => (
            <li key={c.no} ref={c.no === current.no ? (el) => reveal(el) : undefined}>
              <button className={markOf(c)?.status ? 'decided' : undefined} aria-current={c.no === current.no} onClick={() => setNo(c.no)}>
                <span className={`score ${level(c.score)}`}>{c.score}</span>
                <span className="what">
                  <b>{money(c.amount)} <TimeLeft min={left(c)} /></b>
                  <small>{c.short}{marks[`case:${c.tx[0]}:${c.kind}`]?.status ? `. ${marks[`case:${c.tx[0]}:${c.kind}`].status === 'check' ? tr('На проверке', 'Тексеруде', 'Under review') : tr('Всё в порядке', 'Бәрі дұрыс', 'All fine')}` : ''}</small>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <CaseDesk key={current.no + ':' + current.tx[0]} res={res} c={current} mark={marks[`case:${current.tx[0]}:${current.kind}`]}
        setMark={(m) => setMark(`case:${current.tx[0]}:${current.kind}`, m)} openAccount={openAccount} onNext={next && (() => setNo(next.no))} />
    </div>
  )
}

const VIA: Record<string, Tri> = {
  atm: [' через банкомат', ' банкомат арқылы', ' through an ATM'], mobile: [' через приложение', ' қосымша арқылы', ' through the app'],
  card: [' картой', ' картамен', ' by card'], web: [' через сайт', ' сайт арқылы', ' through the website'],
}

/** Две ветки: где деньги в момент сигнала и что случилось без проверки. */
function Fork({ c, spot, edges, final, last }: { c: Case; spot: Intercept; edges: GEdge[]; final: number; last: Tx }) {
  const flow = c.kind === 'chain' || c.kind === 'cycle' || c.kind === 'transit'
  const sofar = edges.slice(0, spot.step)
  const total = edges.filter((e) => c.kind !== 'fanin' || c.roles[e.from] !== 'collector').reduce((s, e) => s + e.amount, 0)
  const sent = sofar.reduce((s, e) => s + e.amount, 0)
  const via = VIA[last.channel] ? pick(VIA[last.channel]) : ''
  const [t0, t1] = [clock(spot.tx.time), clock(c.end)]
  const out = c.kind === 'fanin' && c.roles[last.from] === 'collector'
  return (
    <div className="fork">
      <div>
        <b>{tr(`Проверить в ${t0}`, `${t0} тексерсе`, `Check at ${t0}`)}</b>
        <p><strong>{money(flow ? spot.tx.amount : c.kind === 'fanin' ? sent : total - sent)}</strong> {flow || c.kind === 'fanin'
          ? tr(`ещё на ${spot.tx.to}`, `әлі ${spot.tx.to} шотында`, `still on ${spot.tx.to}`)
          : tr('ещё не ушли', 'әлі кетпеген', 'not gone yet')}</p>
      </div>
      <div className="late">
        <b>{tr('Не проверить', 'Тексерусіз қалдыру', 'Do nothing')}</b>
        <p><strong>{money(flow || out ? final : total)}</strong> {c.kind === 'cycle'
          ? tr(`вернулись в ${t1}`, `${t1} қайтты`, `came back at ${t1}`)
          : tr(`ушли в ${t1}${flow || out ? via : ''}`, `${t1} кетті${(flow || out) && via ? ',' + via : ''}`, `gone at ${t1}${flow || out ? via : ''}`)}</p>
      </div>
    </div>
  )
}

function CaseDesk({ res, c, mark, setMark, openAccount, onNext }: { onNext?: () => void; res: Result; c: Case; mark?: Mark; setMark: (m: Mark | null) => void; openAccount: (id: string) => void }) {
  const edges: GEdge[] = useMemo(() => c.tx.map((id) => {
    const t = res.byId.get(id)!
    return { id, from: t.from, to: t.to, amount: t.amount, score: t.score, time: t.time }
  }), [c, res])
  const nodes = useMemo(() => [...new Set(edges.flatMap((e) => [e.from, e.to]))], [edges])
  const spot = useMemo(() => spotOf(res, c), [c, res])
  const span = c.end - c.start
  const norm = (t: number) => (span ? (t - c.start) / span : 0)
  const max = (span ? 1 : 0) + FLIGHT
  const alertAt = spot ? norm(spot.tx.time) + FLIGHT : max

  const [auto] = useState(() => autoplay.on && !calm())
  const [watched, setWatched] = useState(auto)
  const [at, setAt] = useState(auto ? 0 : alertAt)
  const [run, setRun] = useState(auto)
  useEffect(() => { autoplay.on = false }, [])
  const [phone, setPhone] = useState(false)
  const [answers, setAnswers] = useState<string[]>([])
  const now = useRef(at)
  now.current = at

  useEffect(() => {
    if (!run) return
    const speed = max / (span ? 13_000 : 1_600)
    const stop = now.current < alertAt - 1e-9 ? alertAt : max // у точки перехвата всё замирает
    let last = performance.now()
    let id = requestAnimationFrame(function tick(t) {
      const next = Math.min(stop, now.current + (t - last) * speed)
      last = t
      setAt(next)
      if (next >= stop) setRun(false)
      else id = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(id)
  }, [run, max, alertAt, span])

  // Пробел запускает и останавливает время.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== ' ' || (e.target as HTMLElement).closest('button, input, textarea, select, summary, a, [role=button]')) return
      e.preventDefault()
      play()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const play = () => {
    if (run) return setRun(false)
    if (at >= max - 1e-9) setAt(0)
    setWatched(true)
    setRun(true)
  }
  // Перевод отмечен на шкале в момент, когда деньги долетели, поэтому часы отстают на время полёта.
  const time = c.start + Math.min(1, Math.max(0, at - FLIGHT)) * span
  const own: Mark = mark ?? { status: '', note: '' }
  const done = own.done ?? []
  const passed = at >= alertAt - 1e-9
  const over = at >= max - 1e-9
  const left = Math.max(0, (c.end - time) / 60000)
  const countdown = spot && spot.leftMin >= 1
  const survey = useMemo(() => buildSurvey(c, spot?.tx ?? res.byId.get(c.tx[0])!, res), [c, res, spot])
  // Причины берём на момент сигнала. Если операция одна, ждать нечего и берём полный анализ.
  const why = spot && c.tx.length > 1 ? spot : res.byId.get(c.tx[0])!
  // Три шага ведут аналитика по случаю. Нажать можно на любой в любом порядке.
  const box = useRef<HTMLDivElement>(null)
  const steps = [
    { name: tr('Путь денег', 'Ақша жолы', 'Money path'), done: over || phone || answers.length > 0 || (watched && passed && !run), act: play },
    { name: survey.how === 'call' ? tr('Позвонить', 'Қоңырау шалу', 'Call') : tr('Спросить', 'Сұрау', 'Ask'), done: answers.length >= survey.questions.length, act: () => { setRun(false); if (!passed) setAt(alertAt); setPhone(true) } },
    { name: tr('Решить', 'Шешу', 'Decide'), done: !!own.status, act: () => { setPhone(false); box.current?.scrollIntoView({ block: matchMedia('(max-width: 980px)').matches ? 'center' : 'nearest', behavior: calm() ? 'auto' : 'smooth' }); box.current?.querySelector('button')?.focus({ preventScroll: true }) } },
  ]
  const stepNow = steps.findIndex((x) => !x.done)
  const lastTx = res.byId.get(c.tx[c.tx.length - 1])!
  const reached = c.kind === 'chain' || c.kind === 'transit'
    ? edges.filter((e) => c.roles[e.to] === 'final').reduce((s, e) => s + e.amount, 0) : lastTx.amount

  return (
    <>
      <section className={['stage', phone && 'asking', countdown && over ? 'lost' : countdown && passed && left <= 0.25 * spot.leftMin && 'hurry'].filter(Boolean).join(' ')} aria-label={tr('Движение денег', 'Ақша қозғалысы', 'Money movement')}>
        <ol className="guide" aria-label={tr('Шаги проверки', 'Тексеру қадамдары', 'Steps')}>
          {steps.map((x, i) => (
            <li key={i} className={x.done ? 'done' : i === stepNow ? 'now' : ''}>
              <button aria-current={i === stepNow ? 'step' : undefined} onClick={x.act}><i>{x.done ? '✓' : i + 1}</i>{x.name}</button>
            </li>
          ))}
        </ol>
        <div className="stage-top">
          <div className={passed && countdown && !over && left >= 90 ? 'count long' : 'count'} aria-live="off">
            {!passed ? <><Roll text={clock(time)} /><span>{tr('система ещё ничего не заметила', 'жүйе әлі ештеңе байқамады', 'nothing noticed yet')}</span></>
              : !countdown ? <><strong>{tr('Сразу', 'Бірден', 'At once')}</strong><span>{tr('замечено на этой же операции', 'осы операцияда байқалды', 'noticed on this very transaction')}, {day(c.end)} {clock(c.end)}</span></>
              : over ? <><Roll text={'0\u00a0' + tr('мин', 'мин', 'min')} /><span>{tr('деньги ушли', 'ақша кетті', 'the money is gone')}: {money(reached)}, {lastTx.to}, {clock(c.end)}</span></>
              : <><Roll text={minutes(left)} /><span>{tr('осталось до последнего перевода, сейчас', 'соңғы аударымға дейін қалды, қазір', 'left before the last transfer, now')} {clock(time)}</span></>}
          </div>
        </div>
        {countdown && <Minutes total={span / 60000} left={passed ? left : span / 60000 - (time - c.start) / 60000} />}
        <div className={phone ? 'field with-phone' : 'field'}>
          <Graph res={res} nodes={nodes} edges={edges} kind={c.kind} roles={c.roles} onPick={openAccount} pulse={passed && !over && !run ? spot?.tx.to : undefined}
            progress={(e) => (at - norm(e.time)) / FLIGHT >= 1 - 1e-6 ? 1 : at < norm(e.time) - 1e-9 || (at === 0) ? -1 : (at - norm(e.time)) / FLIGHT} />
          {phone && <Phone survey={survey} answers={answers} onAnswer={setAnswers} onClose={() => setPhone(false)} onDecide={steps[2].act} />}
        </div>
        {countdown && spot && passed && <Fork c={c} spot={spot} edges={edges} final={reached} last={lastTx} />}
        <div className="player">
          <button className="play" onClick={play}>{run ? tr('Пауза', 'Кідірту', 'Pause') : over ? tr('Сначала', 'Басынан', 'Restart') : tr('Запустить', 'Іске қосу', 'Play')}</button>
          <div className="track">
            <input type="range" id="clock" min={0} max={1000} value={Math.round((at / max) * 1000)} aria-label={tr('Время', 'Уақыт', 'Time')}
              aria-valuetext={clock(time)} onChange={(e) => { setRun(false); setAt((Number(e.target.value) / 1000) * max) }} />
            <div className="ticks" aria-hidden="true">
              {edges.map((e) => <i key={e.id} style={{ left: `${((norm(e.time) + FLIGHT) / max) * 100}%` }} />)}
            </div>
          </div>
          {passed && !over && countdown && !run && <button className="ghost" onClick={() => { setAt(0); setRun(true) }}>{tr('С начала', 'Басынан', 'From start')}</button>}
          {over && countdown && <button className="ghost" onClick={() => { setRun(false); setAt(alertAt) }}>{tr('К сигналу', 'Сигналға', 'To the alert')}</button>}
        </div>
      </section>

      <section className="side">
        <h1 className="sumup">{money(c.amount)}<small>{c.short}</small></h1>
        <h3>{tr('Почему странно', 'Неге күмәнді', 'Why it is strange')}</h3>
        <ul className="why">
          {why.shorts.map((r) => <li key={r.big + r.small}><b>{r.big}</b><span>{r.small}</span></li>)}
        </ul>
        <h3>{tr('Что сделать', 'Не істеу керек', 'What to do')}</h3>
        <ul className="checks">{c.checks.map((x, i) => (
          <li key={x}><label><input type="checkbox" checked={done.includes(i)} onChange={() => setMark({ ...own, done: done.includes(i) ? done.filter((k) => k !== i) : [...done, i] })} />{x}</label></li>
        ))}</ul>
        <div className="decide" ref={box}>
          <div className="row">
            <button className={mark?.status === 'check' ? 'on' : ''} aria-pressed={mark?.status === 'check'} onClick={() => setMark({ ...own, status: own.status === 'check' ? '' : 'check' })}>{tr('На проверку', 'Тексеруге', 'Review')}</button>
            <button className={mark?.status === 'clear' ? 'quiet on' : 'quiet'} aria-pressed={mark?.status === 'clear'} onClick={() => setMark({ ...own, status: own.status === 'clear' ? '' : 'clear' })}>{tr('Всё в порядке', 'Бәрі дұрыс', 'All fine')}</button>
          </div>
          {mark?.status && <textarea id="note" rows={2} placeholder={tr('Почему вы так решили', 'Неге бұлай шештіңіз', 'Why you decided so')} aria-label={tr('Комментарий', 'Түсініктеме', 'Comment')} value={mark.note} onChange={(e) => setMark({ ...mark, note: e.target.value })} />}
          {mark?.status && (onNext
            ? <button className="next" onClick={onNext}>{tr('Следующий случай', 'Келесі жағдай', 'Next case')}</button>
            : <p className="alldone">{tr('Все случаи в списке разобраны', 'Тізімдегі барлық жағдай қаралды', 'All cases in the list are reviewed')}</p>)}
        </div>
        <details>
          <summary>{tr('Подробнее', 'Толығырақ', 'Details')}</summary>
          <p>{kindName(c.kind)}, {day(c.start)}. {c.story}</p>
          <ul className="reasons">{why.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
        </details>
      </section>

      <details className="ops">
        <summary>{tr('Переводы', 'Аударымдар', 'Transfers')}: {edges.length}</summary>
        <div className="scroll">
          <table>
            <thead><tr><th>{tr('Операция', 'Операция', 'Transaction')}</th><th>{tr('Время', 'Уақыты', 'Time')}</th><th>{tr('Откуда', 'Қайдан', 'From')}</th><th>{tr('Куда', 'Қайда', 'To')}</th><th className="r">{tr('Сумма', 'Сома', 'Amount')}</th><th className="r">{tr('Риск', 'Тәуекел', 'Risk')}</th><th>{tr('Причины', 'Себептері', 'Reasons')}</th></tr></thead>
            <tbody>
              {edges.map((e) => (
                <tr key={e.id}>
                  <td>{e.id}</td><td>{day(e.time)} {clock(e.time)}</td><td>{e.from}</td><td>{e.to}</td><td className="r">{money(e.amount)}</td>
                  <td className="r"><span className={`score ${level(e.score)}`}>{e.score}</span></td><td className="long">{brief(res.byId.get(e.id)!)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  )
}
