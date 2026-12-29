import { useEffect, useRef, useState, type FormEvent } from 'react'
import { checkIds } from '../engine/ask'
import { brief } from '../engine/brief'
import { tr } from '../engine/lang'
import type { Account, Result } from '../engine/types'
import { ask, AskError, hasKey, needsKey, setKey, type Problem } from './ai'

const problemText = (p: Problem) => ({
  key: tr('Ключ не подошёл', 'Кілт жарамсыз', 'The key did not work'),
  limit: tr('Лимит исчерпан, попробуйте позже', 'Лимит бітті, кейінірек көріңіз', 'Limit reached, try later'),
  denied: tr('Нет доступа к ИИ', 'ЖИ-ге рұқсат жоқ', 'No access to AI'),
  net: tr('ИИ не ответил, попробуйте ещё раз', 'ЖИ жауап бермеді, қайта көріңіз', 'AI did not answer, try again'),
})[p]

type State = { at: 'idle' | 'key' | 'wait' } | { at: 'error'; problem: Problem } | { at: 'done'; text: string }

/** Показывает справку по правилам. Ответ ИИ становится на её место, чтобы на экране был один текст. */
function Answer({ res, acc }: { res: Result; acc: Account }) {
  const [s, setS] = useState<State>({ at: 'idle' })
  const live = useRef(true)
  useEffect(() => { live.current = true; return () => { live.current = false } }, [])

  const run = async () => {
    if (needsKey()) return setS({ at: 'key' })
    setS({ at: 'wait' })
    let next: State
    try { next = { at: 'done', text: await ask(res, acc) } } catch (e) { next = { at: 'error', problem: e instanceof AskError ? e.problem : 'net' } }
    if (live.current) setS(next)
  }
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setKey(String(new FormData(e.currentTarget).get('key') ?? ''))
    if (hasKey()) run()
  }

  if (s.at === 'done') {
    const { found, wrong } = checkIds(res, acc, s.text)
    return (
      <div className="answer ai" role="status">
        <b>{tr('Ответ ИИ', 'ЖИ жауабы', 'AI answer')}</b>
        <p>{s.text}</p>
        {wrong.length > 0
          ? <p className="warn">{tr('Нет в данных счёта', 'Шот деректерінде жоқ', 'Not in the account data')}: {wrong.join(', ')}</p>
          : <p className="note">{found > 0 && <>✓ {tr('Номера сверены с файлом', 'Нөмірлер файлмен салыстырылды', 'Ids checked against the file')}. </>}{tr('Решаете вы', 'Шешім сізде', 'You decide')}</p>}
      </div>
    )
  }
  const base = <p className="answer">{brief(res, acc)}</p>
  if (s.at === 'key') return <>
    {base}
    <form className="key" onSubmit={submit}>
      <label htmlFor="ai-key">{tr('Ключ Gemini или Claude', 'Gemini немесе Claude кілті', 'Gemini or Claude key')}</label>
      <div><input id="ai-key" name="key" type="password" autoComplete="off" autoFocus /><button>{tr('Спросить', 'Сұрау', 'Ask')}</button></div>
      <p className="note">{tr('Ключ не сохраняется. Данные счёта уйдут в этот сервис', 'Кілт сақталмайды. Шот деректері осы сервиске жіберіледі', 'The key is not saved. Account data goes to this service')}</p>
    </form>
  </>
  return <>
    {base}
    {s.at === 'error' && <p className="warn" role="alert">{problemText(s.problem)}</p>}
    <button className="quiet" disabled={s.at === 'wait'} onClick={run}>{s.at === 'wait' ? tr('ИИ думает…', 'ЖИ ойлануда…', 'AI is thinking…') : tr('Спросить ИИ', 'ЖИ-ден сұрау', 'Ask AI')}</button>
  </>
}

export function Brief({ res, acc }: { res: Result; acc: Account }) {
  const [open, setOpen] = useState(false)
  useEffect(() => setOpen(false), [acc.id, res])
  return (
    <div className="brief">
      <button className={open ? 'quiet' : ''} aria-expanded={open} onClick={() => setOpen(!open)}>{open ? tr('Скрыть объяснение', 'Түсіндірмені жасыру', 'Hide explanation') : tr('Объясни этот счёт', 'Осы шотты түсіндір', 'Explain this account')}</button>
      {open && <Answer key={acc.id} res={res} acc={acc} />}
    </div>
  )
}
