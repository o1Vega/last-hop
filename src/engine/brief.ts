/** Справка по счёту. Собирается по шаблону из посчитанных признаков и ссылается на операции. */
import { level, levelName, lower, money, various } from './format'
import { pick, tr, type Tri } from './lang'
import type { Account, CaseKind, Result } from './types'

const USUAL: Record<CaseKind, Tri> = {
  chain: ['владелец мог передать доступ к счёту или не знать, что через него идут чужие деньги', 'иесі шотқа қолжетімділік беріп қойған немесе ол арқылы бөтен ақша өтіп жатқанын білмеуі мүмкін', 'the owner may have given away access or not know that other people’s money goes through the account'],
  cycle: ['это могут быть взаимный займ или расчёты внутри семьи или фирмы', 'бұл өзара қарыз немесе отбасы не фирма ішіндегі есеп айырысу болуы мүмкін', 'it may be a mutual loan or payments within a family or company'],
  transit: ['человек мог получить деньги за другого и сразу их передать', 'адам ақшаны басқа біреу үшін алып, бірден беруі мүмкін', 'the person may have received money for someone else and passed it on'],
  fanin: ['это может быть сбор на общее дело, где собранное сразу оплатили', 'бұл ортақ іске жиналған, бірден төленген ақша болуы мүмкін', 'it may be a collection for a shared purpose that was paid out at once'],
  structuring: ['у клиента мог быть лимит на один перевод', 'клиентте бір аударымға шектеу болуы мүмкін', 'the customer may have a limit per transfer'],
  night_burst: ['владелец мог быть в другом часовом поясе', 'иесі басқа уақыт белдеуінде болуы мүмкін', 'the owner may have been in another time zone'],
  travel: ['дополнительная карта могла быть у члена семьи', 'қосымша карта отбасы мүшесінде болуы мүмкін', 'a family member may have an extra card'],
  spike: ['это может быть разовая трата: ремонт, возврат долга, покупка с рук', 'бұл бір реттік шығын болуы мүмкін: жөндеу, қарыз қайтару, қолдан сатып алу', 'it may be a one-off expense: repairs, paying back a debt, a private purchase'],
}
const casesOf = (res: Result, a: string) => res.cases.filter((c) => c.roles[a])
const opsOf = (res: Result, a: string) => res.tx.filter((t) => t.from === a || t.to === a).sort((x, y) => y.score - x.score || y.amount - x.amount)

export function brief(res: Result, acc: Account): string {
  const cases = casesOf(res, acc.id)
  const text = [tr(`${acc.id}: риск ${acc.score} из 100, ${levelName(level(acc.score))}. Роль: ${acc.role}. Получил ${money(acc.gotSum)}, отправил ${money(acc.sentSum)}.`, `${acc.id}: тәуекел 100-ден ${acc.score}, ${levelName(level(acc.score))}. Рөлі: ${acc.role}. Алды ${money(acc.gotSum)}, жіберді ${money(acc.sentSum)}.`, `${acc.id}: risk ${acc.score} of 100, ${levelName(level(acc.score))}. Role: ${acc.role}. Received ${money(acc.gotSum)}, sent ${money(acc.sentSum)}.`)]
  for (const c of cases.slice(0, 2)) {
    const own = c.tx.filter((id) => [res.byId.get(id)!.from, res.byId.get(id)!.to].includes(acc.id)).slice(0, 4)
    text.push(tr(`${c.title}. ${c.story} Операции этого счёта: ${own.join(', ')}.`, `${c.title}. ${c.story} Осы шоттың операциялары: ${own.join(', ')}.`, `${c.title}. ${c.story} Transactions of this account: ${own.join(', ')}.`))
  }
  if (cases.length) text.push(tr(`Обычное объяснение тоже возможно: ${pick(USUAL[cases[0].kind])}.`, `Қарапайым түсіндірме де болуы мүмкін: ${pick(USUAL[cases[0].kind])}.`, `There may be an ordinary reason: ${pick(USUAL[cases[0].kind])}.`), tr(`Первый шаг: ${lower(cases[0].checks[0])}.`, `Бірінші қадам: ${lower(cases[0].checks[0])}.`, `First step: ${lower(cases[0].checks[0])}.`))
  else if (res.shops.has(acc.id)) {
    const n = new Set(res.tx.filter((t) => t.to === acc.id).map((t) => t.from)).size
    text.push(tr(`Счёту платят ${various(n, 'client')} равномерно весь период, это похоже на магазин или организацию.`, `Шотқа ${various(n, 'client')} бүкіл кезең бойы біркелкі төлейді, бұл дүкенге немесе ұйымға ұқсайды.`, `${various(n, 'client')} pay this account evenly over the whole period, which looks like a shop or a company.`))
  } else {
    const top = opsOf(res, acc.id).find((t) => t.from === acc.id)
    text.push(top && top.score >= 40 ? tr(`Самая заметная операция ${top.id}: ${top.reasons[0]}. Стоит уточнить её смысл у клиента.`, `Ең көзге түсетін операция ${top.id}: ${top.reasons[0]}. Мәнін клиенттен нақтылаған жөн.`, `The most notable transaction is ${top.id}: ${top.reasons[0]}. It is worth asking the customer about it.`) : tr('Участия в подозрительных схемах не найдено, срочная проверка не нужна.', 'Күмәнді схемаларға қатысқаны табылмады, шұғыл тексеру қажет емес.', 'No part in suspicious schemes was found, so no urgent check is needed.'))
  }
  return text.join(' ')
}
