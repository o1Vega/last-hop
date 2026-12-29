import { useEffect, useState } from 'react'
import { decimal, group, word } from '../engine/format'
import { tr } from '../engine/lang'
import { evaluate, type Quality } from '../engine/quality'
import { kindName } from './Intercept'
import { CountUp } from './live'

const FILES = 20
const pct = (x: number) => `${Math.round(100 * x)}%`
const Bar = ({ x, soft }: { x: number; soft?: boolean }) => <span className={soft ? 'bar soft' : 'bar'}><i style={{ width: pct(x) }} /><b>{pct(x)}</b></span>

export function QualityView({ openSample }: { openSample: (seed: number) => void }) {
  const [first, setFirst] = useState(1000)
  const [q, setQ] = useState<Quality | null>(null)
  useEffect(() => {
    setQ(null)
    const id = setTimeout(() => setQ(evaluate(Array.from({ length: FILES }, (_, i) => first + i))), 30)
    return () => clearTimeout(id)
  }, [first])
  return (
    <div className="quality">
      <header>
        <h1>{tr('Проверили на новых файлах', 'Жаңа файлдарда тексердік', 'Tested on new files')}</h1>
        <p>{tr(`${FILES} вымышленных файлов, где ответ известен заранее. Система его не видит.`, `Жауабы алдын ала белгілі ${FILES} ойдан шығарылған файл. Жүйе жауапты көрмейді.`, `${FILES} made-up files where the answer is known in advance. The system does not see it.`)}</p>
        <div className="row">
          <button disabled={!q} onClick={() => setFirst(1 + Math.floor(Math.random() * 1e9))}>{tr('Проверить ещё раз', 'Қайта тексеру', 'Test again')}</button>
          <button className="quiet" onClick={() => openSample(first)}>{tr('Открыть один из файлов', 'Файлдың бірін ашу', 'Open one of the files')}</button>
        </div>
      </header>
      {!q ? <p className="note" role="status">{tr('Считаем…', 'Есептеп жатырмыз…', 'Counting…')}</p> : <>
        <dl className="totals">
          <div className="hot"><dt>{tr('тревог оказались верными', 'дабылдардың дұрыс болғаны', 'of alerts were right')}</dt><dd><CountUp value={q.ours.precision} format={pct} /></dd></div>
          <div className="hot"><dt>{tr('подозрительных операций найдено', 'күмәнді операциялар табылды', 'of suspicious transactions found')}</dt><dd><CountUp value={q.ours.recall} format={pct} /></dd></div>
          <div><dt>{tr('операций проверено', 'операциялар тексерілді', 'transactions tested')}</dt><dd>{group(q.operations)}</dd></div>
        </dl>
        <section>
          <h2>{tr('Сравнение с простым правилом', 'Қарапайым ережемен салыстыру', 'Compared with a simple rule')}</h2>
          <p className="note">{tr('Простое правило: сумма в 10 раз больше средней по файлу или перевод ночью.', 'Қарапайым ереже: сома файлдағы орташадан 10 есе көп немесе түнгі аударым.', 'Simple rule: an amount 10 times the typical one, or a transfer at night.')}</p>
          <div className="versus">
            <span /><b>{tr('Верные тревоги', 'Дұрыс дабылдар', 'Right alerts')}</b><b>{tr('Найдено', 'Табылды', 'Found')}</b><b className="r">{tr('Ложных на файл', 'Файлға жалған', 'False per file')}</b><b className="r">{tr('Пропущено на файл', 'Файлға жіберілген', 'Missed per file')}</b>
            {([['Last Hop', q.ours], [tr('Простое правило', 'Қарапайым ереже', 'Simple rule'), q.simple], ['ML · Isolation Forest', q.ml]] as const).map(([name, s]) => (
              <div key={name} className="line">
                <b>{name}</b><Bar x={s.precision} soft={s === q.simple} /><Bar x={s.recall} soft={s === q.simple} />
                <span className="r" data-l={tr('ложных на файл', 'жалған, файлға', 'false per file')}>{decimal(s.wrong / q.files)}</span><span className="r" data-l={tr('пропущено на файл', 'жіберілген, файлға', 'missed per file')}>{decimal(s.missed / q.files)}</span>
              </div>
            ))}
          </div>
        </section>
        <details>
          <summary>{tr('По видам схем', 'Схема түрлері бойынша', 'By type of scheme')}</summary>
          <ul className="kinds">{q.byKind.map((k) => <li key={k.kind}><b>{kindName(k.kind)}</b><Bar x={k.found / k.total} /><span className="note">{k.found} / {k.total} {word(k.total, 'operation')}</span></li>)}</ul>
        </details>
        <p className="note">{tr('Файлы и правила придумала одна команда, поэтому на настоящих данных результат может быть ниже.', 'Файлдар мен ережелерді бір команда ойлап тапқандықтан, нақты деректерде нәтиже төмен болуы мүмкін.', 'The same team made the files and the rules, so results on real data may be lower.')}</p>
      </>}
    </div>
  )
}
