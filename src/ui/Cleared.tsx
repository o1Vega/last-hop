import { useMemo } from 'react'
import { money, num } from '../engine/format'
import { tr } from '../engine/lang'
import { scoreAtArrival } from '../engine/intercept'
import type { Result } from '../engine/types'

/** Операции, похожие на аномалию, у которых нашлось обычное объяснение. */
export function ClearedView({ res }: { res: Result }) {
  const items = useMemo(() => res.benign.map((b) => {
    const tx = b.tx.map((id) => res.byId.get(id)!)
    // Честно показываем, сколько ложных сигналов было бы в момент операции.
    const early = res.tx.length > 5000 ? null : b.tx.filter((id) => scoreAtArrival(res.tx, id).score >= 70).length
    return { ...b, sum: tx.reduce((s, t) => s + t.amount, 0), score: Math.max(...tx.map((t) => t.score)), early }
  }).sort((a, b) => b.tx.length - a.tx.length || b.sum - a.sum), [res])
  const n = items.reduce((s, b) => s + b.tx.length, 0)
  const early = items.reduce((s, b) => s + (b.early ?? 0), 0)
  if (!items.length)
    return <section className="empty"><h2>{tr('Ложных тревог нет', 'Жалған дабыл жоқ', 'No false alarms')}</h2><p>{tr('В этом файле не нашлось зарплат, складчин и крупных покупок, похожих на мошенничество.', 'Бұл файлда алаяқтыққа ұқсайтын жалақы, ортақ жинақ және ірі сатып алулар табылмады.', 'This file has no payroll, collections or big purchases that look like fraud.')}</p></section>
  return (
    <div className="cleared">
      <header>
        <h1>{tr(`${num(n, 'operation')} похожи на обман, но всё в порядке`, `${num(n, 'operation')} алдауға ұқсайды, бірақ бәрі дұрыс`, `${num(n, 'operation')} look like fraud but are fine`)}</h1>
        <p>{tr('Это зарплата, складчина и крупные покупки. Система нашла им объяснение.', 'Бұл жалақы, ортақ жинақ және ірі сатып алулар. Жүйе оларға түсініктеме тапты.', 'They are payroll, chipping in and big purchases. The system found an explanation for them.')}{early > 0 && ' ' + tr(`Сначала сигнал сработал бы на ${early} из них.`, `Алдымен олардың ${early} операциясына сигнал берілер еді.`, `At first, ${early} of them would have raised an alert.`)}</p>
      </header>
      <ul>
        {items.map((b) => (
          <li key={b.tx[0]}>
            <div className="big"><b>{money(b.sum)}</b><span>{num(b.tx.length, 'operation')}, {tr('риск до', 'тәуекел, ең көбі', 'risk up to')} {b.score}</span></div>
            <div><h2>{b.title}</h2><p>{b.why}</p>{!!b.early && <p className="note">{tr(`Сначала сигнал сработал бы на ${b.early} из ${b.tx.length}, потом система его сняла.`, `Алдымен ${b.tx.length} ішінен ${b.early} операцияға сигнал берілер еді, кейін жүйе оны алып тастады.`, `At first ${b.early} of ${b.tx.length} would have raised an alert, then the system cleared it.`)}</p>}</div>
          </li>
        ))}
      </ul>
    </div>
  )
}
