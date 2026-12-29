import { useEffect, useRef, useState } from 'react'
import { tr } from '../engine/lang'
import { calm } from './live'
import { verdict, type Survey } from '../engine/questions'

interface Props {
  survey: Survey
  answers: string[]
  onAnswer: (a: string[]) => void
  onClose: () => void
  onDecide: () => void
}

/** Телефон клиента. Симуляция: на вопросы за клиента отвечает тот, кто показывает демо. */
export function Phone({ survey, answers, onAnswer, onClose, onDecide }: Props) {
  const done = answers.length >= survey.questions.length
  const talk = useRef<HTMLDivElement>(null)
  useEffect(() => { talk.current!.scrollTop = answers.length ? talk.current!.scrollHeight : 0 })
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  // Перед следующим вопросом собеседник «печатает».
  const [typing, setTyping] = useState(!calm())
  useEffect(() => {
    if (calm()) return
    setTyping(true)
    const id = setTimeout(() => setTyping(false), 550)
    return () => clearTimeout(id)
  }, [answers.length])
  const v = done && !typing ? verdict(survey, answers) : null
  return (
    <>
    <div className="veil" onClick={onClose} />
    <aside className="phone" aria-label={tr('Телефон клиента, симуляция', 'Клиент телефоны, симуляция', 'Customer phone, simulation')}>
      <header>
        <div>
          <b>{survey.how === 'call' ? tr('Звонок клиенту', 'Клиентке қоңырау', 'Call to customer') : tr('Сообщение клиенту', 'Клиентке хабарлама', 'Message to customer')}</b>
          <span>{survey.who}, {tr('симуляция', 'симуляция', 'simulation')}</span>
        </div>
        <button className="x" onClick={onClose} aria-label={tr('Закрыть', 'Жабу', 'Close')}>×</button>
      </header>
      <div className="talk" ref={talk}>
        {survey.how === 'call' && <p className="note">{survey.why}</p>}
        {survey.questions.slice(0, answers.length + (typing ? 0 : 1)).map((q, i) => (
          <div key={i}>
            <p className="ask">{q.text}</p>
            {answers[i] ? <p className={answers[i] === q.alarm ? 'ans alarm' : 'ans'}>{answers[i] === 'да' ? tr('Да', 'Иә', 'Yes') : tr('Нет', 'Жоқ', 'No')}</p> : (
              <div className="yn">
                {['да', 'нет'].map((a) => <button key={a} onClick={() => onAnswer([...answers, a])}>{a === 'да' ? tr('Да', 'Иә', 'Yes') : tr('Нет', 'Жоқ', 'No')}</button>)}
              </div>
            )}
          </div>
        ))}
        {typing && <p className="ask dots" aria-label={tr('печатает', 'жазып жатыр', 'typing')}><i /><i /><i /></p>}
        {v && (
          <div className={v.alarms ? 'verdict alarm' : 'verdict'}>
            <p>{v.text}</p>
            <div className="row">
              <button onClick={onDecide}>{tr('К решению', 'Шешімге', 'Go to decision')}</button>
              <button className="quiet" onClick={() => onAnswer([])}>{tr('Спросить заново', 'Қайта сұрау', 'Ask again')}</button>
            </div>
          </div>
        )}
      </div>
    </aside>
    </>
  )
}
