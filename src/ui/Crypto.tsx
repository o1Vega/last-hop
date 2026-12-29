/** Блокчейн-модуль: крипто-переводы и мосты «банк-счёт ↔ кошелёк». Отдельный слой: банковские оценки не меняются. */
import { useMemo, useRef, useState } from 'react'
import cryptoSampleText from '../../public/crypto_sample.csv?raw'
import { decode, LoadError } from '../engine/csv'
import { analyzeCrypto, loadCrypto } from '../engine/crypto'
import { group, level, levelName, money, num, stamp } from '../engine/format'
import { tr } from '../engine/lang'
import type { Account, Result } from '../engine/types'
import type { Mark } from '../App'
import type { Lang } from '../engine/lang'
import { Graph } from './Graph'
import type { GEdge } from './layout'

interface Props {
  res: Result
  text: string
  setText: (t: string) => void
  marks: Record<string, Mark>
  setMark: (key: string, m: Mark | null) => void
  openAccount: (id: string) => void
  lang: Lang
}

const LIMIT = 36

export function CryptoView({ res, text, setText, marks, setMark, openAccount, lang }: Props) {
  const [find, setFind] = useState('')
  const [selId, setSelId] = useState('')
  const [fileErr, setFileErr] = useState('')
  const input = useRef<HTMLInputElement>(null)

  const loaded = useMemo(() => {
    try {
      return { ok: true as const, ...loadCrypto(text) }
    } catch (e) {
      return { ok: false as const, error: e instanceof LoadError ? e.message : tr('Файл не удалось разобрать.', 'Файлды оқу мүмкін болмады.', 'The file could not be read.') }
    }
  }, [text, lang])
  const c = useMemo(() => (loaded.ok ? analyzeCrypto(res, loaded.tx) : null), [res, loaded, lang])

  const top = useMemo(() => (c ? [...c.wallets].sort((a, b) => b.score - a.score)[0] : undefined), [c])
  const sel = c?.walletById.get(selId) ?? top
  const list = useMemo(() => {
    const q = find.trim().toLowerCase()
    return c ? c.wallets.filter((w) => !q || w.id.toLowerCase().includes(q) || w.role.toLowerCase().includes(q)) : []
  }, [c, find])

  /** Graph считает оценки из accountById, поэтому показываем ему кошельки как «счета» с крипто-оценками. */
  const cryptoRes = useMemo(() => {
    if (!c) return res
    const map = new Map<string, Account>(res.accountById)
    for (const w of c.wallets)
      map.set(w.id, { id: w.id, score: w.score, role: w.role, reasons: w.reasons, sentN: w.sentN, sentSum: w.sentSum, gotN: w.gotN, gotSum: w.gotSum, cases: [] })
    return { ...res, accountById: map }
  }, [res, c])

  const g = useMemo(() => {
    if (!c || !sel) return { nodes: [], edges: [] as GEdge[], hidden: 0 }
    const dist = new Map([[sel.id, 0]])
    for (let s = 1; s <= 2; s++)
      for (const t of c.tx)
        for (const [a, b] of [[t.from, t.to], [t.to, t.from]] as const) {
          if (dist.get(a) !== s - 1 || dist.has(b)) continue
          dist.set(b, s)
        }
    const keep = new Set([...dist.keys()].slice(0, LIMIT))
    const pairs = new Map<string, GEdge>()
    for (const t of c.tx) {
      if (!keep.has(t.from) || !keep.has(t.to)) continue
      const k = t.from + '\n' + t.to
      const e = pairs.get(k)
      if (e) Object.assign(e, { amount: e.amount + t.amount, label: `${e.label} + ${t.id}` })
      else pairs.set(k, { id: t.id, from: t.from, to: t.to, amount: t.amount, score: Math.max(cryptoRes.accountById.get(t.from)!.score, cryptoRes.accountById.get(t.to)!.score), time: t.time })
    }
    return { nodes: [...keep], edges: [...pairs.values()], hidden: dist.size - keep.size }
  }, [c, sel, cryptoRes])

  const onFile = async (f: File) => {
    try {
      setText(decode(new Uint8Array(await f.arrayBuffer())))
      setFileErr('')
    } catch (e) {
      setFileErr(e instanceof LoadError ? e.message : tr('Файл не удалось разобрать.', 'Файлды оқу мүмкін болмады.', 'The file could not be read.'))
    }
  }

  if (!c || !sel)
    return <section className="empty"><h2>{tr('Крипто-файл не загружен', 'Крипто-файл жүктелмеді', 'No crypto file')}</h2><p>{loaded.ok ? '' : loaded.error}</p></section>

  const marked = marks[`crypto:${sel.id}`]
  const bridges = c.bridges.filter((b) => b.wallet === sel.id)
  const total = c.tx.reduce((s, t) => s + t.amount, 0)

  return (
    <div className="desk">
      <nav className="cases" aria-label={tr('Кошельки', 'Әмияндар', 'Wallets')}>
        <div className="cases-top">
          <h2>{num(c.wallets.length, 'wallet')}</h2>
          <input id="find-crypto" type="search" placeholder={tr('Найти кошелёк', 'Әмиян іздеу', 'Find wallet')} aria-label={tr('Найти кошелёк', 'Әмиян іздеу', 'Find wallet')} value={find} onChange={(e) => setFind(e.target.value)} />
        </div>
        <ul>
          {list.slice(0, 120).map((w) => (
            <li key={w.id}>
              <button aria-current={w.id === sel.id} onClick={() => setSelId(w.id)}>
                <span className={`score ${level(w.score)}`}>{w.score}</span>
                <span className="what"><b>{w.id}{w.isBank ? ' ⚭' : ''}</b><small>{w.role}</small></span>
              </button>
            </li>
          ))}
          {!list.length && <li className="none">{tr('Такого кошелька нет', 'Мұндай әмиян жоқ', 'No such wallet')}</li>}
        </ul>
      </nav>
      <section className="stage">
        <div className="stage-top">
          <div className="count small"><strong>{sel.id}</strong><span>{tr('соседи на 2 шага', '2 қадамдағы көршілер', '2-hop neighbours')}{g.hidden ? tr(`, не поместилось: ${num(g.hidden, 'wallet')}`, `, сыймады: ${num(g.hidden, 'wallet')}`, `, not shown: ${num(g.hidden, 'wallet')}`) : ''}</span></div>
          <div className="switches">
            <button className="ghost" onClick={() => input.current?.click()}>{tr('Крипто CSV', 'Крипто CSV', 'Crypto CSV')}</button>
            <button className="ghost" onClick={() => { setText(cryptoSampleText); setFileErr('') }}>{tr('Пример', 'Мысал', 'Sample')}</button>
            <input ref={input} type="file" accept=".csv,text/csv,text/plain" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f); e.target.value = '' }} />
          </div>
        </div>
        <div className="field"><Graph res={cryptoRes} nodes={g.nodes} edges={g.edges} center={sel.id} onPick={(id) => { if (c.walletById.has(id)) setSelId(id); else openAccount(id) }} /></div>
      </section>
      <section className="side">
        <h1 className="sumup">{tr('Риск', 'Тәуекел', 'Risk')} {sel.score}<small>{sel.role}</small></h1>
        <dl>
          <div><dt>{tr('Получил', 'Алды', 'Received')}</dt><dd>{money(sel.gotSum)}<small>{num(sel.gotN, 'transfer')}</small></dd></div>
          <div><dt>{tr('Отправил', 'Жіберді', 'Sent')}</dt><dd>{money(sel.sentSum)}<small>{num(sel.sentN, 'transfer')}</small></dd></div>
        </dl>
        {sel.reasons.length > 0 ? <>
          <h3>{tr('Признаки', 'Белгілер', 'Signs')}</h3>
          <ul className="reasons">{sel.reasons.slice(0, 3).map((r) => <li key={r}>{r}</li>)}</ul>
        </> : <p className="note">{tr('Отдельных признаков нет: кошелёк спокоен.', 'Жеке белгі жоқ: әмиян тыныш.', 'No individual signs: the wallet is quiet.')}</p>}
        {sel.isBank && <p className="note">{tr(`В банковском файле этот счёт с риском ${res.accountById.get(sel.id)!.score}.`, `Банктік файлда осы шоттың тәуекелі ${res.accountById.get(sel.id)!.score}.`, `In the bank file this account has risk ${res.accountById.get(sel.id)!.score}.`)}</p>}
        {bridges.length > 0 && <>
          <h3>{tr('Мост в банк', 'Банкқа көпір', 'Bridge to the bank')}</h3>
          <ul className="mini">{bridges.map((b) => (
            <li key={b.bank}><button className="quiet" onClick={() => openAccount(b.bank)}><span className={`score ${level(b.bankScore)}`}>{b.bankScore}</span><span>{b.bank}<small>{tr('банк-счёт', 'банк шоты', 'bank account')} · {b.tx.join(', ')}</small></span></button></li>
          ))}</ul>
        </>}
        <div className="decide row">
          <button className={marked ? 'on' : ''} aria-pressed={!!marked} onClick={() => setMark(`crypto:${sel.id}`, marked ? null : { status: 'check', note: '' })}>{marked ? tr('На проверке', 'Тексеруде', 'Under review') : tr('На проверку', 'Тексеруге', 'Review')}</button>
          {sel.isBank && <button className="quiet" onClick={() => openAccount(sel.id)}>{tr('В счетах', 'Шоттарда', 'In accounts')}</button>}
        </div>
      </section>
      <details className="ops">
        <summary>{tr('Крипто-переводы', 'Крипто-аударымдар', 'Crypto transfers')}: {c.tx.length}</summary>
        <div className="scroll">
          <table>
            <thead><tr><th>{tr('Перевод', 'Аударым', 'Transfer')}</th><th>{tr('Время', 'Уақыты', 'Time')}</th><th>{tr('Откуда', 'Қайдан', 'From')}</th><th>{tr('Куда', 'Қайда', 'To')}</th><th className="r">{tr('Сумма', 'Сома', 'Amount')}</th><th>{tr('Комментарий', 'Түсініктеме', 'Note')}</th></tr></thead>
            <tbody>
              {c.tx.filter((t) => t.from === sel.id || t.to === sel.id).slice(0, 40).map((t) => (
                <tr key={t.id}><td>{t.id}</td><td>{stamp(t.time)}</td><td>{t.from}</td><td>{t.to}</td><td className="r">{money(t.amount)}</td><td className="long">{t.note}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      <p className="note">
        {tr('Данные учебные: имена кошельков вымышлены. Оценка кошелька — это сигнал проверить, а не обвинение.', `Деректер оқулықтық: әмиян атаулары ойдан шығарылған. Әмиян бағасы — айып емес, тексеру белгісі.`, 'Data is synthetic: wallet names are fictional. A wallet score is a hint to check, not an accusation.')}
        {fileErr && <b> {fileErr}</b>}
        {loaded.ok && loaded.problems.length > 0 && <b> {loaded.problems.length} {tr('строк пропущено', 'жол өткізілді', 'rows skipped')}.</b>}
      </p>
    </div>
  )
}
