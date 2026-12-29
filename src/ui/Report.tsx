import { brief } from '../engine/brief'
import { toCsv } from '../engine/csv'
import { level, levelName, money, stamp, upper } from '../engine/format'
import { tr } from '../engine/lang'
import type { Result } from '../engine/types'
import type { Mark } from '../App'
import { neighbours } from './Accounts'
import { Graph } from './Graph'
import { save } from './save'

/** Отчёт по счёту: печать или «Сохранить как PDF» из браузера. */
export function Report({ res, id, file, mark, onClose }: { res: Result; id: string; file: string; mark?: Mark; onClose: () => void }) {
  const acc = res.accountById.get(id)!
  const tx = res.tx.filter((t) => t.from === id || t.to === id).sort((a, b) => b.score - a.score || b.amount - a.amount)
  const g = neighbours(res, id, acc.cases.length ? 2 : 1, acc.cases.length > 0)
  const inside = !!window.claude?.use
  return (
    <article className="report">
      <div className="report-bar row">
        <button className="quiet" onClick={onClose}>{tr('Назад к счёту', 'Шотқа қайту', 'Back to the account')}</button>
        {!inside && <button onClick={() => window.print()}>{tr('Печать или PDF', 'Басып шығару немесе PDF', 'Print or PDF')}</button>}
        <button className={inside ? '' : 'quiet'} onClick={() => save(`${id.replace(/[^\p{L}\p{N}_-]/gu, '_')}.csv`, toCsv([[tr('операция', 'операция', 'transaction'), tr('время', 'уақыты', 'time'), tr('откуда', 'қайдан', 'from'), tr('куда', 'қайда', 'to'), tr('сумма', 'сома', 'amount'), tr('риск', 'тәуекел', 'risk'), tr('причины', 'себептері', 'reasons')], ...tx.map((t) => [t.id, stamp(t.time), t.from, t.to, t.amount, t.score, t.reasons.join('; ')])]))}>{tr('Скачать CSV', 'CSV жүктеу', 'Download CSV')}</button>
      </div>
      <h1>{tr('Справка по счёту', 'Шот анықтамасы', 'Account summary')} {id}</h1>
      <p><span className={`score ${level(acc.score)}`}>{acc.score}</span> / 100, {tr(`${levelName(level(acc.score))} риск`, `${levelName(level(acc.score))} тәуекел`, `${levelName(level(acc.score))} risk`)}. {upper(acc.role)}. {mark?.status === 'check' ? tr('Отмечен для проверки.', 'Тексеруге белгіленген.', 'Marked for review.') : ''}</p>
      <p className="note">{tr('Черновик для аналитика. Оценка подсказывает, что проверить, и не доказывает вину владельца.', 'Аналитикке арналған жоба. Баға нені тексеруді көрсетеді, бірақ иесінің кінәсін дәлелдемейді.', 'A draft for the analyst. The score suggests what to check and does not prove the owner’s guilt.')} {file}</p>
      <h2>{tr('Коротко', 'Қысқаша', 'In short')}</h2>
      <p>{brief(res, acc)}</p>
      {g.edges.length > 0 && <>
        <h2>{acc.cases.length ? tr('Подозрительные связи', 'Күмәнді байланыстар', 'Suspicious links') : tr('Связи счёта', 'Шот байланыстары', 'Account links')}</h2>
        <div className="report-graph"><Graph res={res} nodes={g.nodes} edges={g.edges} center={id} /></div>
      </>}
      <h2>{tr('Операции', 'Операциялар', 'Transactions')}</h2>
      <table>
        <thead><tr><th>{tr('Операция', 'Операция', 'Transaction')}</th><th>{tr('Время', 'Уақыты', 'Time')}</th><th>{tr('Откуда', 'Қайдан', 'From')}</th><th>{tr('Куда', 'Қайда', 'To')}</th><th className="r">{tr('Сумма', 'Сома', 'Amount')}</th><th className="r">{tr('Риск', 'Тәуекел', 'Risk')}</th><th>{tr('Причины', 'Себептері', 'Reasons')}</th></tr></thead>
        <tbody>{tx.slice(0, 25).map((t) => <tr key={t.id}><td>{t.id}</td><td>{stamp(t.time)}</td><td>{t.from}</td><td>{t.to}</td><td className="r">{money(t.amount)}</td><td className="r">{t.score}</td><td className="long">{t.reasons.slice(0, 2).join('; ')}</td></tr>)}</tbody>
      </table>
      {tx.length > 25 && <p className="note">{tr(`Показаны 25 самых рискованных из ${tx.length}. Полный список есть в CSV.`, `${tx.length} ішінен ең тәуекелді 25 көрсетілді. Толық тізім CSV файлында.`, `Showing the 25 riskiest of ${tx.length}. The full list is in the CSV.`)}</p>}
      {/* Ссылки: видны только на печати/PDF отчёта. */}
      <p className="report-links">
        {tr('Сайт', 'Сайт', 'Site')}: <a href="https://lift-plain-beatles-intelligent.trycloudflare.com/">https://lift-plain-beatles-intelligent.trycloudflare.com/</a> ·
        {tr('Демо-видео', 'Демо-видео', 'Demo video')}: <a href="https://youtu.be/nFXd9faB3IA?si=jLoR6O83_JesBQpI">https://youtu.be/nFXd9faB3IA</a>
      </p>
    </article>
  )
}
