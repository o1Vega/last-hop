import { useMemo, useState } from 'react'
import { resultsCsv, toCsv } from '../engine/csv'
import { brief, channelName, cityName, days, group, level, levelName, money, num, stamp, word } from '../engine/format'
import { tr } from '../engine/lang'
import { FLAGGED, isolationForest } from '../engine/ml'
import type { Result } from '../engine/types'
import type { FileInfo, Mark } from '../App'
import { CountUp } from './live'
import { save } from './save'

interface Props {
  res: Result
  info: FileInfo
  error: string
  marks: Record<string, Mark>
  pickFile: () => void
  onDemo: () => void
  openCase: (no: number) => void
  openAccount: (id: string) => void
}
const PAGE = 50
type Sort = 'score' | 'time' | 'amount'

export function DataView({ res, info, error, marks, pickFile, onDemo, openCase, openAccount }: Props) {
  const [lvl, setLvl] = useState('')
  const [find, setFind] = useState('')
  const [sort, setSort] = useState<Sort>('score')
  const [page, setPage] = useState(0)
  const rows = useMemo(() => {
    const q = find.trim().toLowerCase()
    return res.tx.filter((t) => (!lvl || level(t.score) === lvl) && (!q || [t.id, t.from, t.to, t.city, cityName(t.city)].some((s) => s.toLowerCase().includes(q))))
      .sort((a, b) => (sort === 'time' ? a.time - b.time : b[sort] - a[sort] || b.amount - a.amount))
  }, [res, lvl, find, sort])
  // ML-сигнал рядом с правилами: не меняет риск, только подсвечивает то, что редкость файла.
  const ml = useMemo(() => isolationForest(res.tx), [res])
  const pages = Math.max(1, Math.ceil(rows.length / PAGE))
  const at = Math.min(page, pages - 1)
  const total = res.tx.reduce((s, t) => s + t.amount, 0)
  const high = res.tx.filter((t) => t.score >= 70).length
  const reset = <T,>(f: (v: T) => void) => (v: T) => { f(v); setPage(0) }

  const exportMarks = () => save('decisions.csv', toCsv([[tr('что', 'не', 'what'), tr('номер', 'нөмірі', 'number'), tr('решение', 'шешім', 'decision'), tr('комментарий', 'түсініктеме', 'comment')],
    ...res.cases.filter((c) => marks[`case:${c.tx[0]}:${c.kind}`]?.status).map((c) => {
      const m = marks[`case:${c.tx[0]}:${c.kind}`]
      return [tr('случай', 'жағдай', 'case'), `${c.no}: ${c.title}`, m.status === 'check' ? tr('на проверке', 'тексеруде', 'under review') : tr('сигнал снят', 'сигнал алынды', 'alert cleared'), m.note]
    }),
    ...res.accounts.filter((a) => marks[`acc:${a.id}`]).map((a) => [tr('счёт', 'шот', 'account'), a.id, tr('на проверке', 'тексеруде', 'under review'), ''])]))

  return (
    <div className="data">
      <section className="drop">
        <div>
          <h1>{info.name}</h1>
          <p>{tr('Файл обрабатывается в браузере и никуда не отправляется.', 'Файл браузерде өңделеді, ешқайда жіберілмейді.', 'The file is processed in your browser and is not sent anywhere.')}</p>
        </div>
        <div className="row">
          <button onClick={() => pickFile()}>{tr('Выбрать CSV', 'CSV таңдау', 'Choose CSV')}</button>
          {!info.demo && <button className="quiet" onClick={onDemo}>{tr('Вернуть демо-файл', 'Демо файлға қайту', 'Back to the demo file')}</button>}
        </div>
      </section>
      {error && <p className="error" role="alert"><b>{tr('Файл не загружен.', 'Файл жүктелмеді.', 'The file was not loaded.')}</b> {error} {tr('На экране прежний файл', 'Экранда бұрынғы файл', 'Still showing')}: {info.name}.</p>}
      {info.problems.length > 0 && <div className="warn" role="status"><b>{tr('Файл загружен, но есть замечания', 'Файл жүктелді, бірақ ескертулер бар', 'The file was loaded with some notes')}</b><ul>{info.problems.map((p) => <li key={p}>{p}</li>)}</ul></div>}

      <dl className="totals">
        <div><dt>{word(res.tx.length, 'operation')}</dt><dd><CountUp value={res.tx.length} format={group} /></dd></div>
        <div><dt>{word(res.accounts.length, 'account')}</dt><dd>{group(res.accounts.length)}</dd></div>
        <div><dt>{tr('общая сумма', 'жалпы сома', 'total amount')}</dt><dd><CountUp value={total} format={money} /></dd></div>
        <div className="hot"><dt>{tr('стоит проверить', 'тексерген жөн', 'worth checking')}</dt><dd><CountUp value={high} format={(n) => String(Math.round(n))} /></dd></div>
        {res.cases.length > 0 && <button className="quiet" onClick={() => openCase(1)}>{tr('Открыть случаи', 'Жағдайларды ашу', 'Open cases')} ({res.cases.length})</button>}
      </dl>

      <section>
        <div className="tools">
          <h2>{tr('Все операции', 'Барлық операциялар', 'All transactions')}</h2>
          <input id="find-tx" type="search" placeholder={tr('Операция, счёт, город', 'Операция, шот, қала', 'ID, account or city')} aria-label={tr('Поиск', 'Іздеу', 'Search')} value={find} onChange={(e) => reset(setFind)(e.target.value)} />
          <select id="lvl" aria-label={tr('Уровень риска', 'Тәуекел деңгейі', 'Risk level')} value={lvl} onChange={(e) => reset(setLvl)(e.target.value)}>
            <option value="">{tr('Любой риск', 'Кез келген тәуекел', 'Any risk')}</option>
            {(['high', 'mid', 'low'] as const).map((l) => <option key={l} value={l}>{levelName(l)}</option>)}
          </select>
          <select id="sort" aria-label={tr('Порядок', 'Реті', 'Order')} value={sort} onChange={(e) => reset(setSort)(e.target.value as Sort)}>
            <option value="score">{tr('Сначала рискованные', 'Алдымен тәуекелділер', 'Riskiest first')}</option><option value="amount">{tr('Сначала крупные', 'Алдымен ірілер', 'Largest first')}</option><option value="time">{tr('По времени', 'Уақыты бойынша', 'By time')}</option>
          </select>
          <button onClick={() => save('results.csv', resultsCsv(res.tx))}>{tr('Скачать results.csv', 'results.csv жүктеу', 'Download results.csv')}</button>
          {Object.values(marks).some((m) => m.status) && <button className="quiet" onClick={exportMarks}>{tr('Скачать решения', 'Шешімдерді жүктеу', 'Download decisions')}</button>}
        </div>
        <div className="scroll">
          <table>
            <thead><tr><th>{tr('Операция', 'Операция', 'Transaction')}</th><th>{tr('Риск', 'Тәуекел', 'Risk')}</th><th title={tr('Isolation Forest: 1 — сильно отличается от остального файла', 'Isolation Forest: 1 — файлдың қалғанынан күшті ерекшеленеді', 'Isolation Forest: 1 is very different from the rest of the file')}>ML</th><th>{tr('Причины', 'Себептер', 'Reasons')}</th><th className="r">{tr('Сумма', 'Сома', 'Amount')}</th><th>{tr('Откуда', 'Қайдан', 'From')}</th><th>{tr('Куда', 'Қайда', 'To')}</th><th>{tr('Время', 'Уақыты', 'Time')}</th><th>{tr('Канал', 'Арна', 'Channel')}</th><th>{tr('Город', 'Қала', 'City')}</th><th className="r">{tr('Возраст счёта', 'Шот жасы', 'Account age')}</th></tr></thead>
            <tbody>
              {rows.slice(at * PAGE, (at + 1) * PAGE).map((t) => (
                <tr key={t.id}>
                  <td>{t.id}</td>
                  <td><span className={`score ${level(t.score)}`}>{t.score}</span> {levelName(level(t.score))}</td>
                  <td className="r">{(() => { const a = ml.anomaly.get(t.id) ?? 0; return <span className={a >= FLAGGED ? 'score high' : undefined}>{a.toFixed(2)}</span> })()}</td>
                  <td className="long">{brief(t)}{t.cases.map((n) => <button key={n} className="link" onClick={() => openCase(n)}>{tr('Случай', 'Жағдай', 'Case')} {n}</button>)}</td>
                  <td className="r">{money(t.amount)}</td>
                  <td><button className="link" onClick={() => openAccount(t.from)}>{t.from}</button></td>
                  <td><button className="link" onClick={() => openAccount(t.to)}>{t.to}</button></td>
                  <td>{stamp(t.time)}</td><td>{channelName(t.channel)}</td><td>{cityName(t.city)}</td><td className="r">{t.age === null ? tr('нет', 'жоқ', 'none') : days(t.age)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!rows.length ? <p className="note">{tr('Ничего не найдено. Измените поиск или уровень риска.', 'Ештеңе табылмады. Іздеу параметрлерін немесе тәуекел деңгейін өзгертіп көріңіз.', 'Nothing found. Change the search or the risk level.')}</p> : (
          <div className="pager">
            <button className="quiet" disabled={!at} onClick={() => setPage(at - 1)}>{tr('Назад', 'Артқа', 'Back')}</button>
            <span>{at * PAGE + 1}–{Math.min(rows.length, (at + 1) * PAGE)} / {rows.length}</span>
            <button className="quiet" disabled={at >= pages - 1} onClick={() => setPage(at + 1)}>{tr('Дальше', 'Әрі қарай', 'Next')}</button>
          </div>
        )}
      </section>
    </div>
  )
}
