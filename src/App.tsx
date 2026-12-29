import { Component, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { loadMarks, saveMarks } from './api'
import demoText from '../public/transactions.csv?raw'
import cryptoSampleText from '../public/crypto_sample.csv?raw'
import { decode, LoadError, loadTransactions, toCsv } from './engine/csv'
import { analyze } from './engine/engine'
import { lang, LANGS, setLang, tr, type Lang } from './engine/lang'
import { generate } from './engine/synth'
import type { Result } from './engine/types'
import { AccountsView } from './ui/Accounts'
import { ClearedView } from './ui/Cleared'
import { DataView } from './ui/Data'
import { InterceptView } from './ui/Intercept'
import { Intro } from './ui/Intro'
import { NetworksView } from './ui/Networks'
import { CryptoView } from './ui/Crypto'
import { QualityView } from './ui/Quality'
import { StartView } from './ui/Start'
import { Report } from './ui/Report'

export interface Mark { status: 'check' | 'clear' | ''; note: string; done?: number[] }
export interface FileInfo { name: string; problems: string[]; demo: boolean }
interface Work { res: Result; info: FileInfo; key: string; text: string; crypto: string }

function open(text: string, name: string, demo: boolean): Work {
  const { tx, problems } = loadTransactions(text)
  // Решения хранятся отдельно для каждого файла.
  const key = `78:${tx.length}:${tx[0].id}:${tx[tx.length - 1].id}:${tx.reduce((s, t) => s + t.amount, 0)}`
  return { res: analyze(tx), info: { name, problems, demo }, key, text, crypto: '' }
}
function readMarks(key: string): Record<string, Mark> {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '{}')
  } catch {
    return {}
  }
}

type Tab = 'start' | 'intercept' | 'accounts' | 'networks' | 'report' | 'quality' | 'cleared' | 'data' | 'crypto'
/** Четыре раздела; внутри двух из них есть по два экрана. */
const nav = (): { name: string; tabs: [Tab, string][] }[] => [
  { name: tr('Случаи', 'Жағдайлар', 'Cases'), tabs: [['intercept', '']] },
  { name: tr('Счета', 'Шоттар', 'Accounts'), tabs: [['accounts', tr('Все счета', 'Барлық шоттар', 'All accounts')], ['networks', tr('Связанные случаи', 'Байланысты жағдайлар', 'Linked cases')]] },
  { name: tr('Точность', 'Дәлдік', 'Accuracy'), tabs: [['quality', tr('Проверка', 'Тексеру', 'Test')], ['cleared', tr('Ложные тревоги', 'Жалған дабылдар', 'False alarms')]] },
  { name: tr('Данные', 'Деректер', 'Data'), tabs: [['data', '']] },
  { name: tr('Крипто', 'Крипто', 'Crypto'), tabs: [['crypto', '']] },
]
function readLang(): Lang {
  try {
    const l = localStorage.getItem('lang')
    return LANGS.some(([x]) => x === l) ? (l as Lang) : 'ru'
  } catch {
    return 'ru'
  }
}
setLang(readLang())

/** Ошибка на одном экране не должна уронить всё приложение. */
class Guard extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false }
  static getDerivedStateFromError = () => ({ broken: true })
  render() {
    if (!this.state.broken) return this.props.children
    return <section className="empty"><h2>{tr('Этот экран не открылся', 'Бұл экран ашылмады', 'This screen did not open')}</h2><p>{tr('Остальные разделы работают. Попробуйте открыть его снова или загрузить другой файл.', 'Қалған бөлімдер жұмыс істейді. Оны қайта ашып көріңіз немесе басқа файл жүктеңіз.', 'The other sections work. Try again or load another file.')}</p></section>
  }
}

export function App() {
  const [language, setLanguage] = useState<Lang>(lang)
  const demo = useMemo(() => open(demoText, 'transactions.csv', true), [language])
  const [work, setWork] = useState(demo)
  const [cryptoText, setCryptoText] = useState(cryptoSampleText)
  const [tab, setTab] = useState<Tab>('start')
  const [no, setNo] = useState(1)
  const [acc, setAcc] = useState(demo.res.accounts[0].id)
  const [error, setError] = useState('')
  const [marks, setMarks] = useState(() => readMarks(demo.key))
  const [over, setOver] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => { document.documentElement.lang = language }, [language])

  // Решения с сервера. Если аналитик уже успел что-то отметить, его отметку не затираем.
  useEffect(() => {
    let live = true
    const before = readMarks(work.key)
    loadMarks(work.key).then((got) => {
      if (live && got) setMarks((now) => (JSON.stringify(now) === JSON.stringify(before) ? got : now))
    })
    return () => { live = false }
  }, [work.key])

  const go = useCallback((t: Tab) => { setTab(t); window.scrollTo(0, 0) }, [])
  const use = useCallback((w: Work) => {
    setWork(w)
    setNo(1)
    setAcc(w.res.accounts[0].id)
    setMarks(readMarks(w.key))
    setError('')
  }, [])
  const onFile = useCallback(async (f: File) => {
    try {
      use(open(decode(new Uint8Array(await f.arrayBuffer())), f.name, false))
    } catch (e) {
      if (!(e instanceof LoadError)) console.error(e)
      setError(e instanceof LoadError ? e.message : tr('Файл не удалось разобрать. Проверьте, что это CSV с операциями.', 'Файлды оқу мүмкін болмады. Бұл операциялары бар CSV екенін тексеріңіз.', 'The file could not be read. Check that it is a CSV with transactions.'))
    }
    go('data')
  }, [use, go])

  // Файл можно бросить в любое место страницы.
  useEffect(() => {
    const files = (e: DragEvent) => e.dataTransfer?.types.includes('Files')
    const drag = (e: DragEvent) => { if (files(e)) { e.preventDefault(); setOver(true) } }
    const leave = (e: DragEvent) => { if (!e.relatedTarget) setOver(false) }
    const drop = (e: DragEvent) => {
      if (!files(e)) return
      e.preventDefault()
      setOver(false)
      const f = e.dataTransfer!.files[0]
      if (f) onFile(f)
    }
    window.addEventListener('dragover', drag)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragover', drag)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
    }
  }, [onFile])

  const setMark = (key: string, m: Mark | null) => {
    const next = { ...marks }
    if (m && (m.status || m.note || m.done?.length)) next[key] = m
    else delete next[key]
    setMarks(next)
    try {
      localStorage.setItem(work.key, JSON.stringify(next))
    } catch { /* без хранилища решения живут до перезагрузки */ }
    saveMarks(work.key, next)
  }
  const openCase = (n: number) => { setNo(n); go('intercept') }
  const openAccount = (id: string) => { setAcc(id); go('accounts') }
  const openSample = (seed: number) => {
    const { tx } = generate(seed)
    const time = (t: number) => new Date(t).toISOString().slice(0, 19).replace('T', ' ')
    use(open(toCsv([['transaction_id', 'timestamp', 'sender_account', 'receiver_account', 'amount', 'channel', 'city', 'sender_account_age_days'],
      ...tx.map((t) => [t.id, time(t.time), t.from, t.to, t.amount, t.channel, t.city, t.age!])]), `sample-${seed}.csv`, false))
    go('intercept')
  }
  // Тексты причин создаёт движок, поэтому при смене языка файл анализируется заново.
  const switchLang = (l: Lang) => {
    setLang(l)
    setLanguage(l)
    setWork(open(work.text, work.info.name, work.info.demo))
    setCryptoText(work.crypto || cryptoSampleText)
    setError('')
    try {
      localStorage.setItem('lang', l)
    } catch { /* язык просто не запомнится */ }
  }
  const pickFile = () => input.current!.click()

  const sections = nav()
  const section = sections.find((n) => n.tabs.some(([t]) => t === (tab === 'report' ? 'accounts' : tab)))
  const useCrypto = (t: string) => { setCryptoText(t); setWork((w) => ({ ...w, crypto: t })) }

  return (
    <>
      <Intro />
      <div className="page">
      <header className="top">
        <button className="logo" onClick={() => go('start')}>Last Hop</button>
        <select id="lang" className="lang" aria-label="Язык, Тіл, Language" value={language} onChange={(e) => switchLang(e.target.value as Lang)}>
          {LANGS.map(([l, name]) => <option key={l} value={l}>{name}</option>)}
        </select>
        <button className="quiet" onClick={pickFile}>{tr('Загрузить CSV', 'CSV жүктеу', 'Upload CSV')}</button>
        <input ref={input} id="file" type="file" accept=".csv,text/csv,text/plain" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = '' }} />
      </header>
      <nav className="tabs" aria-label={tr('Разделы', 'Бөлімдер', 'Sections')}>
        {sections.map((n) => <button key={n.name} aria-current={n === section ? 'page' : undefined} onClick={() => go(n.tabs[0][0])}>{n.name}</button>)}
      </nav>
      <main>
        {section && section.tabs.length > 1 && tab !== 'report' && <div className="sub">{section.tabs.map(([t, name]) => <button key={t} aria-current={t === tab ? 'page' : undefined} onClick={() => go(t)}>{name}</button>)}</div>}
        <Guard key={tab + work.key}>
          {tab === 'start' && <StartView res={work.res} openCase={openCase} go={go} />}
          {tab === 'intercept' && <InterceptView res={work.res} no={no} setNo={setNo} marks={marks} setMark={setMark} openAccount={openAccount} />}
          {tab === 'networks' && <NetworksView res={work.res} openCase={openCase} openAccount={openAccount} />}
          {tab === 'accounts' && <AccountsView res={work.res} id={acc} setId={setAcc} marks={marks} setMark={setMark} openCase={openCase} openReport={() => go('report')} />}
          {tab === 'cleared' && <ClearedView res={work.res} />}
          {tab === 'quality' && <QualityView openSample={openSample} />}
          {tab === 'data' && <DataView res={work.res} info={work.info} error={error} marks={marks} pickFile={pickFile} onDemo={() => use(demo)} openCase={openCase} openAccount={openAccount} />}
          {tab === 'crypto' && <CryptoView res={work.res} text={cryptoText} setText={useCrypto} marks={marks} setMark={setMark} openAccount={openAccount} lang={language} />}
          {tab === 'report' && <Report res={work.res} id={acc} file={work.info.name} mark={marks[`acc:${acc}`]} onClose={() => go('accounts')} />}
        </Guard>
      </main>
      <footer>{tr('Это подсказка, а не обвинение. Решает аналитик. Данные вымышлены.', 'Бұл кеңес, айып емес. Аналитик шешеді. Деректер ойдан шығарылған.', 'A hint, not an accusation. The analyst decides. The data is made up.')}</footer>
      </div>
      {over && <div className="dropping">{tr('Отпустите CSV, чтобы открыть его', 'Ашу үшін CSV файлын жіберіңіз', 'Drop the CSV to open it')}</div>}
    </>
  )
}
