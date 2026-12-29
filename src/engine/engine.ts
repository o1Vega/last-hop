/**
 * Правила риска, риск-скор и сборка случаев.
 *  1. Контекст: кто здесь магазин, где зарплата, какая сумма обычна для счёта.
 *  2. Правила: каждое добавляет операции признак, то есть вес и причину словами.
 *  3. Скор: признаки складываются как независимые свидетельства.
 *  4. Случаи: операции одной схемы собираются в одну историю для аналитика.
 */
import * as C from './config'
import type { Code } from './config'
import { buildFlows } from './flow'
import { cityName, clock, days, decimal, hour, lower, minutes, money, num, percent, stamp, times, various, word } from './format'
import { pick, tr, type Tri } from './lang'
import type { Account, Benign, Case, Result, Role, ScoredTx, Signal, Tx } from './types'

const ROLE: Record<Role, Tri> = {
  source: ['источник денег, возможно пострадавший', 'ақша көзі, жәбірленуші болуы мүмкін', 'source of the money, possibly a victim'],
  transit: ['транзитный счёт', 'транзиттік шот', 'pass-through account'],
  final: ['конечный получатель', 'соңғы алушы', 'final recipient'],
  loop: ['участник круга', 'айналымға қатысушы', 'part of a loop'],
  collector: ['сборщик переводов', 'аударым жинаушы', 'collector of transfers'],
  victim: ['отправитель, возможно пострадавший', 'жіберуші, жәбірленуші болуы мүмкін', 'sender, possibly a victim'],
  splitter: ['дробит сумму', 'соманы бөлшектейді', 'splits the amount'],
  split_to: ['получает раздробленную сумму', 'бөлшектелген соманы алады', 'receives the split amount'],
  burst: ['владелец мог потерять доступ', 'иесі қолжетімділігін жоғалтқан болуы мүмкін', 'the owner may have lost access'],
  burst_to: ['получатель ночной серии', 'түнгі серияны алушы', 'recipient of a night series'],
  card: ['карта могла попасть к другому', 'карта басқа біреуге түскен болуы мүмкін', 'someone else may have the card'],
  spender: ['совершил нетипичный перевод', 'әдеттен тыс аударым жасады', 'made an unusual transfer'],
  spend_to: ['получил нетипичный перевод', 'әдеттен тыс аударым алды', 'received an unusual transfer'],
}

/** Какая доля риска схемы переходит на счёт. Пострадавший не должен выглядеть как посредник. */
const ROLE_SHARE: Record<Role, number> = {
  transit: 1, collector: 1, loop: 0.95, final: 0.93, splitter: 0.95, split_to: 0.95, burst: 0.92, card: 0.95,
  spender: 0.75, source: 0.6, victim: 0.5, burst_to: 0.5, spend_to: 0.55,
}

const DAY = 86_400_000
const span = (ops: Tx[]) => (ops[ops.length - 1].time - ops[0].time) / 60000
const sum = (ops: Tx[]) => ops.reduce((s, t) => s + t.amount, 0)
const uniq = <T,>(xs: T[]) => new Set(xs).size
const push = <K, V>(m: Map<K, V[]>, k: K, v: V) => void (m.get(k)?.push(v) ?? m.set(k, [v]))

/** Округление половины к чётному: так считает эталонная версия на Python. */
function round(x: number): number {
  const f = Math.floor(x)
  return x - f === 0.5 ? f + (f % 2) : Math.round(x)
}

function median(sorted: number[]): number {
  const m = sorted.length >> 1
  return sorted.length % 2 ? sorted[m] : (sorted[m - 1] + sorted[m]) / 2
}

const ratioText = (x: number) => (x >= 10 ? String(Math.round(x)) : decimal(x).replace(/[.,]0$/, ''))

/** Самое частое значение; при равенстве меньшее. Второй результат: все самые частые. */
function modes<T extends string | number>(xs: T[]): T[] {
  const n = new Map<T, number>()
  for (const x of xs) n.set(x, (n.get(x) ?? 0) + 1)
  const top = Math.max(...n.values())
  return [...n].filter(([, c]) => c === top).map(([x]) => x).sort((a, b) => (a < b ? -1 : 1))
}

/** Для каждой операции: все операции в окне, которое начинается с неё. */
function windows(ops: Tx[], size: number): Tx[][] {
  let end = 0
  return ops.map((t, i) => {
    end = Math.max(end, i)
    while (end < ops.length && ops[end].time - t.time <= size * 60000) end++
    return ops.slice(i, end)
  })
}
const best = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((a, b) => (f(b) > f(a) ? b : a))

class Engine {
  out = new Map<string, Tx[]>()
  inc = new Map<string, Tx[]>()
  opened = new Map<string, number>()
  shops = new Set<string>()
  payroll = new Set<string>()
  employers = new Set<string>()
  usual = new Map<string, number[]>()
  firstPair = new Map<string, string>()
  signals = new Map<string, Signal[]>()
  cases: Case[] = []
  benign: Benign[] = []
  median: number

  constructor(private tx: Tx[]) {
    this.median = median(tx.map((t) => t.amount).sort((a, b) => a - b))
    for (const t of tx) {
      push(this.out, t.from, t)
      push(this.inc, t.to, t)
      this.signals.set(t.id, [])
      const pair = t.from + '\n' + t.to
      if (!this.firstPair.has(pair)) this.firstPair.set(pair, t.id)
      if (t.age !== null && !this.opened.has(t.from)) this.opened.set(t.from, t.time - t.age * DAY)
    }
    for (const a of this.inc.keys()) if (this.isShop(a)) this.shops.add(a)
    for (const a of this.out.keys()) this.findPayroll(a)
    for (const [a, ops] of this.out) this.usual.set(a, ops.map((t) => t.amount).sort((x, y) => x - y))
  }

  // ---------------------------------------------------------------- контекст
  /** Популярный получатель: много разных отправителей, ровно по времени, сам почти не платит. */
  isShop(a: string): boolean {
    const ops = this.inc.get(a)!
    if (uniq(ops.map((t) => t.from)) < 8 || uniq(ops.map((t) => Math.floor(t.time / DAY))) < 7) return false
    if ((this.out.get(a)?.length ?? 0) > 0.05 * ops.length) return false
    return Math.max(...windows(ops, C.FANIN_MIN).map((w) => w.length)) <= 0.5 * ops.length
  }

  /** Массовая выплата: старый счёт днём в будни платит многим активным счетам. */
  findPayroll(a: string) {
    const ops = this.out.get(a)!
    if (ops.length < 8) return
    for (const w of windows(ops, 180)) {
      const to = new Set(w.map((t) => t.to))
      if (to.size < 8 || to.size < 0.9 * w.length) continue
      const first = w[0]
      const known = [...to].filter((x) => this.out.has(x)).length / to.size
      const weekday = new Date(first.time).getUTCDay()
      const workday = weekday >= 1 && weekday <= 5 && hour(first.time) >= 7 && hour(first.time) <= 19
      const total = sum(w)
      const funded = sum((this.inc.get(a) ?? []).filter((t) => first.time >= t.time && first.time - t.time <= DAY / 4))
      if (known < 0.7 || (first.age ?? 0) < 90 || !workday || funded >= 0.5 * total) continue
      const fresh = w.filter((t) => !this.payroll.has(t.id))
      fresh.forEach((t) => this.payroll.add(t.id))
      this.employers.add(a)
      if (fresh.length === w.length)
        this.benign.push({
          kind: 'payroll', title: tr(`Зарплата от ${a}`, `Жалақы: ${a}`, `Payroll from ${a}`), tx: w.map((t) => t.id),
          why: tr(`${a} за ${minutes(span(w))} разослал ${money(total)} на ${various(to.size, 'account')}. Рабочий день, счёту ${days(first.age!)}, получатели давно активны, денег перед этим на счёт не поступало.`, `${a} шоты ${minutes(span(w))} ішінде ${various(to.size, 'account')} бойынша ${money(total)} таратты. Жұмыс күні, шоттың жасы ${days(first.age!)}, алушылар бұрыннан белсенді, алдында шотқа ақша түспеген.`, `${a} sent ${money(total)} to ${various(to.size, 'account')} in ${minutes(span(w))}. It was a working day, the account is ${days(first.age!)} old, the recipients are long active, and no money came in just before.`),
        })
    }
  }

  /** Во сколько раз сумма больше обычной для счёта (без неё самой) и хватает ли истории. */
  ratio(t: Tx): [number, boolean] {
    const all = this.usual.get(t.from)!
    const n = all.length - 1
    if (n < 3) {
      const rest = [...all]
      rest.splice(rest.indexOf(t.amount), 1)
      while (rest.length < 3) rest.push(this.median)
      return [t.amount / median(rest.sort((a, b) => a - b)), false]
    }
    const skip = all.indexOf(t.amount)
    const at = (i: number) => all[i < skip ? i : i + 1]
    const m = n >> 1
    return [t.amount / (n % 2 ? at(m) : (at(m - 1) + at(m)) / 2), true]
  }

  age(a: string, when: number): number | null {
    const o = this.opened.get(a)
    return o === undefined ? null : Math.floor((when - o) / DAY)
  }
  isNewPair = (t: Tx) => this.firstPair.get(t.from + '\n' + t.to) === t.id
  add(id: string, code: Code, reason: string, big: string, small: string, weight = C.WEIGHTS[code]) {
    this.signals.get(id)!.push({ code, weight, reason, short: { big, small } })
  }
  has = (id: string, ...codes: Code[]) => this.signals.get(id)!.some((s) => codes.includes(s.code))
  open(c: Pick<Case, 'kind' | 'title' | 'short' | 'story' | 'roles' | 'checks'>, ops: Tx[]) {
    this.cases.push({
      ...c, no: 0, score: 0, tx: ops.map((t) => t.id), start: ops[0].time, end: ops[ops.length - 1].time,
      // Не складываем одни и те же деньги на каждом шаге цепочки.
      amount: ['chain', 'cycle', 'transit'].includes(c.kind) ? ops[0].amount
        : sum(ops.filter((t) => !(c.kind === 'fanin' && c.roles[t.from] === 'collector'))),
    })
  }

  // ---------------------------------------------------------------- правила
  flows() {
    const usable = this.tx.filter((t) => !this.payroll.has(t.id) && !this.shops.has(t.to) && t.from !== t.to &&
      t.amount >= C.FLOW_MIN * this.median)
    for (const f of buildFlows(usable)) {
      const { ops, main, path } = f
      const took = minutes(span(ops))
      const route = path.join(' → ')
      const last = path[path.length - 1]
      if (f.kind === 'cycle') {
        const share = main[main.length - 1].amount / main[0].amount
        for (const t of ops)
          this.add(t.id, 'cycle', tr(`деньги прошли по кругу и вернулись на ${path[0]}: ${route}, вернулось ${percent(Math.round(share * 100) / 100)} за ${took}`, `ақша айналып, ${path[0]} шотына қайтып келді: ${route}, ${took} ішінде ${percent(Math.round(share * 100) / 100)} қайтты`, `the money went round and came back to ${path[0]}: ${route}, ${percent(Math.round(share * 100) / 100)} returned in ${took}`), percent(Math.round(share * 100) / 100), tr(`вернулось обратно`, `кері қайтты`, `came back`))
        const n = path.length - 2
        this.open({
          kind: 'cycle', short: tr(`вернулись обратно за ${took}`, `${took} ішінде кері қайтты`, `came back in ${took}`), title: tr(`Деньги вернулись на ${path[0]} по кругу`, `Ақша айналып, ${path[0]} шотына қайтты`, `Money came back to ${path[0]} in a loop`),
          story: tr(`${money(ops[0].amount)} вышли с ${path[0]}, прошли через ${num(n, 'account')} и вернулись за ${took}. Так создают видимость оборота или запутывают след.`, `${money(ops[0].amount)} ${path[0]} шотынан шығып, ${num(n, 'account')} арқылы өтіп, ${took} ішінде қайтып келді. Осылай айналым бар сияқты көрсетеді немесе ізді шатастырады.`, `${money(ops[0].amount)} left ${path[0]}, passed through ${num(n, 'account')} and returned in ${took}. This is done to fake turnover or hide the trail.`),
          roles: Object.fromEntries(path.map((a) => [a, 'loop' as Role])),
          checks: [tr(`Спросить про договор`, `Келісімшарт туралы сұрау`, `Ask about a contract`), tr(`Поискать такие же круги раньше`, `Бұрынғы ұқсас айналымдарды іздеу`, `Look for earlier loops`), tr(`Узнать, кто получил разницу`, `Айырманы кім алғанын білу`, `Find who kept the difference`)],
        }, ops)
      } else if (f.kind === 'chain') {
        const hops = main.length
        for (const t of ops)
          this.add(t.id, 'chain', tr(`шаг ${f.depth.get(t.id)} из ${hops} в цепочке посредников ${route}: ${money(ops[0].amount)} прошли её за ${took}${f.branched ? '; сумма дробилась и собиралась снова' : ''}`, `делдалдар тізбегіндегі ${hops} қадамның ${f.depth.get(t.id)}-қадамы ${route}: ${money(ops[0].amount)} одан ${took} ішінде өтті${f.branched ? '; сома бөлініп, қайта жиналды' : ''}`, `step ${f.depth.get(t.id)} of ${hops} in the chain of middlemen ${route}: ${money(ops[0].amount)} passed through it in ${took}${f.branched ? '; the amount was split and gathered again' : ''}`), `${f.depth.get(t.id)}/${hops}`, tr(`шаг в цепочке`, `тізбектегі қадам`, `step in the chain`),
            Math.min(0.9, C.WEIGHTS.chain + 0.02 * (hops - 3)))
        const senders = new Set(ops.map((t) => t.from))
        const receivers = new Set(ops.map((t) => t.to))
        const roles: Record<string, Role> = {}
        for (const a of new Set([...senders, ...receivers]))
          roles[a] = !receivers.has(a) ? 'source' : !senders.has(a) ? 'final' : 'transit'
        const n = Object.values(roles).filter((r) => r === 'transit').length
        this.open({
          kind: 'chain', short: tr(`через ${num(n, 'account')} за ${took}`, `${took} ішінде ${num(n, 'account')} арқылы`, `through ${num(n, 'account')} in ${took}`), title: tr(`${money(ops[0].amount)} прошли через ${num(n, 'account')} за ${took}`, `${money(ops[0].amount)} ${took} ішінде ${num(n, 'account')} арқылы өтті`, `${money(ops[0].amount)} passed through ${num(n, 'account')} in ${took}`),
          story: tr(`Деньги вышли с ${path[0]}${f.branched ? ', по пути сумму дробили и собирали снова' : ''}. До ${last} дошло ${money(sum(ops.filter((t) => t.to === last)))}.`, `Ақша ${path[0]} шотынан шықты${f.branched ? ', жолда сома бөлініп, қайта жиналды' : ''}. ${last} шотына ${money(sum(ops.filter((t) => t.to === last)))} жетті.`, `The money left ${path[0]}${f.branched ? ' and was split and gathered again on the way' : ''}. ${money(sum(ops.filter((t) => t.to === last)))} reached ${last}.`),
          roles,
          checks: [tr(`Спросить владельца ${path[0]}`, `${path[0]} иесінен сұрау`, `Ask the owner of ${path[0]}`), tr(`Узнать, кто открыл счета посредников`, `Делдал шоттарды кім ашқанын білу`, `Find who opened the middle accounts`), tr(`Найти, куда ушли деньги с ${last}`, `${last} ақшасы қайда кеткенін табу`, `Find where the money went from ${last}`)],
        }, ops)
      } else {
        const [a, b] = [main[0], main[main.length - 1]]
        const gap = minutes((b.time - a.time) / 60000)
        if (a.from === b.to) {
          this.benign.push({ kind: 'refund', title: tr(`Возврат ${a.from}`, `Қайтарым: ${a.from}`, `Refund to ${a.from}`), why: tr(`${b.from} вернул деньги ${b.to} через ${gap}.`, `${b.from} ақшаны ${b.to} шотына ${gap} өткенде қайтарды.`, `${b.from} returned the money to ${b.to} after ${gap}.`), tx: ops.map((t) => t.id) })
          continue
        }
        const moved = sum(ops.filter((t) => t.from === a.to)) / a.amount
        for (const t of ops)
          this.add(t.id, 'transit', tr(`деньги не задержались на ${a.to}: ${percent(Math.round(moved * 100) / 100)} ушло дальше через ${gap}`, `ақша ${a.to} шотында кідірмеді: ${percent(Math.round(moved * 100) / 100)} бөлігі ${gap} өткенде әрі қарай кетті`, `the money did not stay on ${a.to}: ${percent(Math.round(moved * 100) / 100)} moved on after ${gap}`), percent(Math.round(moved * 100) / 100), tr(`сразу ушло дальше`, `бірден әрі кетті`, `moved on at once`))
        this.open({
          kind: 'transit', short: tr(`сразу ушли дальше`, `бірден әрі кетті`, `moved on at once`), title: tr(`${money(a.amount)} не задержались на ${a.to}`, `${money(a.amount)} ${a.to} шотында кідірмеді`, `${money(a.amount)} did not stay on ${a.to}`),
          story: tr(`Деньги пришли на ${a.to} и через ${gap} почти полностью ушли дальше.`, `Ақша ${a.to} шотына түсіп, ${gap} өткенде толықтай дерлік әрі қарай кетті.`, `The money reached ${a.to} and almost all of it moved on after ${gap}.`),
          roles: { [a.from]: 'source', [b.to]: 'final', [a.to]: 'transit' },
          checks: [tr(`Спросить, знаком ли отправитель`, `Жіберушіні тани ма, сұрау`, `Ask if the sender is known`), tr(`Узнать, за что платили`, `Не үшін төленгенін білу`, `Find out what it was for`)],
        }, ops)
      }
    }
  }

  fanin() {
    for (const [a, all] of this.inc) {
      if (this.shops.has(a)) continue
      const ops = all.filter((t) => !this.payroll.has(t.id))
      if (uniq(ops.map((t) => t.from)) < C.FANIN_SENDERS) continue
      let w = best(windows(ops, C.FANIN_MIN), (x) => uniq(x.map((t) => t.from)))
      // Складчина: основная масса переводов на одну и ту же сумму.
      const common = modes(w.map((t) => t.amount))[0]
      const same = w.filter((t) => t.amount === common)
      const equal = same.length >= 0.7 * w.length
      if (equal) w = same
      const people = [...new Set(w.map((t) => t.from))]
      if (people.length < C.FANIN_SENDERS) continue
      const total = sum(w)
      const end = w[w.length - 1].time
      const cash = (this.out.get(a) ?? []).find((t) => t.time >= end - DAY / 24 && t.time <= end + DAY && t.amount >= C.KEEP_FAST * total * 0.75)
      const text = tr(`${various(people.length, 'sender')} перевели на ${a} ${money(total)} за ${minutes(span(w))}`, `${various(people.length, 'sender')} ${minutes(span(w))} ішінде ${a} шотына ${money(total)} аударды`, `${various(people.length, 'sender')} sent ${money(total)} to ${a} in ${minutes(span(w))}`)
      if (equal && !cash) {
        for (const t of w) this.add(t.id, 'collection', tr(`${text}, все по ${money(common)}: похоже на складчину`, `${text}, бәрі ${money(common)}: ортаға жинауға ұқсайды`, `${text}, each ${money(common)}: looks like chipping in`), money(common), tr(`одинаковые суммы`, `бірдей сомалар`, `same amounts`))
        this.benign.push({ kind: 'collection', title: tr(`Складчина на ${a}`, `Ортаға жинау: ${a}`, `Chipping in to ${a}`), why: tr(`${text}. Все суммы одинаковы, по ${money(common)}, и деньги не ушли сразу дальше.`, `${text}. Барлық сома бірдей, ${money(common)}, ақша бірден әрі қарай кетпеген.`, `${text}. All amounts are the same, ${money(common)}, and the money did not move on at once.`), tx: w.map((t) => t.id) })
        continue
      }
      for (const t of w) this.add(t.id, 'fanin', text, String(people.length), tr(`${word(people.length, 'sender')} за ${minutes(span(w))}`, `жіберуші, ${minutes(span(w))}`, `senders in ${minutes(span(w))}`))
      let story = `${text}.`
      const list = [...w]
      const roles: Record<string, Role> = Object.fromEntries(people.map((p) => [p, 'victim' as Role]))
      roles[a] = 'collector'
      if (cash) {
        const gap = minutes(Math.max(0, cash.time - end) / 60000)
        for (const t of [...w, cash])
          this.add(t.id, 'fanin_cashout', tr(`собранное ушло одним переводом ${money(cash.amount)} на ${cash.to} через ${gap}`, `жиналған ақша ${gap} өткенде бір аударыммен ${cash.to} шотына кетті: ${money(cash.amount)}`, `the collected money left in one transfer of ${money(cash.amount)} to ${cash.to} after ${gap}`), money(cash.amount), tr(`собрали и вывели`, `жинап, шығарды`, `collected and moved out`))
        this.add(cash.id, 'fanin', text, String(people.length), tr(`${word(people.length, 'sender')} за ${minutes(span(w))}`, `жіберуші, ${minutes(span(w))}`, `senders in ${minutes(span(w))}`))
        if (!list.includes(cash)) list.push(cash)
        story += ' ' + tr(`Через ${gap} после последнего поступления ${money(cash.amount)} ушли на ${cash.to}.`, `Соңғы түсімнен кейін ${gap} өткенде ${money(cash.amount)} ${cash.to} шотына кетті.`, `${money(cash.amount)} left for ${cash.to} ${gap} after the last payment came in.`)
        roles[cash.to] = 'final'
      }
      const age = this.age(a, w[0].time)
      if (age !== null && age <= C.NEW_ACCOUNT_DAYS) story += ' ' + tr(`Счёту тогда было ${days(Math.max(0, age))}`, `Ол кезде шоттың жасы ${days(Math.max(0, age))} еді.`, `The account was ${days(Math.max(0, age))} old then.`)
      list.sort((x, y) => x.time - y.time)
      this.open({
        kind: 'fanin', short: tr(`собрали с ${people.length} человек`, `${num(people.length, 'person')} жіберді`, `collected from ${num(people.length, 'person')}`), title: tr(`${num(people.length, 'person')} перевели деньги на ${a}`, `${num(people.length, 'person')} ${a} шотына ақша аударды`, `${num(people.length, 'person')} sent money to ${a}`), story, roles,
        checks: [tr(`Спросить двух отправителей, за что платили`, `Екі жіберушіден не үшін төлегенін сұрау`, `Ask two senders what they paid for`), tr(`Поискать жалобы`, `Шағымдарды іздеу`, `Look for complaints`), tr(`Узнать, чей счёт-сборщик`, `Жинаушы шот кімдікі екенін білу`, `Find who owns the collecting account`)],
      }, list)
    }
  }

  structuring() {
    const under = (x: number) => C.STRUCT_LEVELS.find((l) => l * (1 - C.STRUCT_GAP) <= x && x < l)
    const groups = new Map<string, { lvl: number; ops: Tx[] }>()
    const near = new Map<string, number>()
    const put = (k: string, lvl: number, t: Tx) => void (groups.get(k)?.ops.push(t) ?? groups.set(k, { lvl, ops: [t] }))
    for (const t of this.tx) {
      const lvl = under(t.amount)
      if (!lvl || this.payroll.has(t.id)) continue
      near.set(t.id, lvl)
      put(`s\n${t.from}\n${lvl}`, lvl, t)
      if (!this.shops.has(t.to)) put(`r\n${t.to}\n${lvl}`, lvl, t)
    }
    const found = new Set<string>()
    for (const { lvl, ops } of groups.values()) {
      const w = best(windows(ops, C.STRUCT_MIN), (x) => x.length)
      if (w.length < C.STRUCT_COUNT || w.some((t) => found.has(t.id))) continue
      w.forEach((t) => found.add(t.id))
      const givers = [...new Set(w.map((t) => t.from))].sort()
      const takers = [...new Set(w.map((t) => t.to))].sort()
      const src = givers.length === 1 ? givers[0] : various(givers.length, 'sender')
      const dst = takers.length === 1 ? takers[0] : various(takers.length, 'receiver')
      const n = w.length
      const text = tr(`${num(n, 'transfer')} за ${minutes(span(w))} (${src} → ${dst}), каждый чуть меньше ${money(lvl)}, вместе ${money(sum(w))}`, `${minutes(span(w))} ішінде ${num(n, 'transfer')} (${src} → ${dst}), әрқайсысы ${money(lvl)} сомасынан сәл аз, барлығы ${money(sum(w))}`, `${num(n, 'transfer')} in ${minutes(span(w))} (${src} → ${dst}), each just under ${money(lvl)}, ${money(sum(w))} in total`)
      for (const t of w) this.add(t.id, 'structuring', text, num(n, 'part'), tr(`чуть меньше ${money(lvl)}`, `${money(lvl)} сәл аз`, `just under ${money(lvl)}`))
      this.open({
        kind: 'structuring', short: tr(`разбили на ${num(n, 'part')}`, `${num(n, 'part')} болып бөлінді`, `split into ${num(n, 'part')}`), title: tr(`${money(sum(w))} разбили на ${num(n, 'part')}`, `${money(sum(w))} ${num(n, 'part')} болып бөлінді`, `${money(sum(w))} was split into ${num(n, 'part')}`),
        story: tr(`${text}. Похоже на попытку не попасть под порог проверки.`, `${text}. Тексеру шегіне ілінбеу әрекетіне ұқсайды.`, `${text}. This looks like an attempt to stay under a checking limit.`),
        roles: { ...Object.fromEntries(givers.map((a) => [a, 'splitter' as Role])), ...Object.fromEntries(takers.map((a) => [a, 'split_to' as Role])) },
        checks: [tr(`Спросить, почему не одним переводом`, `Неге бір аударым емес, сұрау`, `Ask why not one transfer`), tr(`Попросить договор на всю сумму`, `Жалпы сомаға келісімшарт сұрау`, `Ask for a contract for the full amount`), tr(`Поискать такие серии раньше`, `Бұрынғы серияларды іздеу`, `Look for earlier series`)],
      }, w)
    }
    for (const [id, lvl] of near) if (!found.has(id)) this.add(id, 'near_round', tr(`сумма чуть меньше круглого порога ${money(lvl)}`, `сома дөңгелек шектен сәл аз: ${money(lvl)}`, `the amount is just under the round limit of ${money(lvl)}`), money(lvl), tr(`чуть ниже порога`, `шектен сәл төмен`, `just under the limit`))
  }

  bursts() {
    for (const [a, all] of this.out) {
      const ops = all.filter((t) => !this.payroll.has(t.id))
      if (ops.length < C.BURST_COUNT) continue
      const used = new Set<string>()
      for (const w of windows(ops, C.BURST_MIN).sort((x, y) => y.length - x.length)) {
        if (uniq(w.map((t) => t.to)) < C.BURST_COUNT || w.some((t) => used.has(t.id))) continue
        w.forEach((t) => used.add(t.id))
        const n = w.length
        const night = w.filter((t) => hour(t.time) < C.NIGHT_END).length >= 0.5 * n
        const fresh = w.filter(this.isNewPair).length
        const text = tr(`${num(n, 'transfer')} разным людям за ${minutes(span(w))}, начало в ${clock(w[0].time)}, всего ${money(sum(w))}`, `${minutes(span(w))} ішінде әртүрлі адамға ${num(n, 'transfer')}, басталуы ${clock(w[0].time)}, барлығы ${money(sum(w))}`, `${num(n, 'transfer')} to different people in ${minutes(span(w))}, starting at ${clock(w[0].time)}, ${money(sum(w))} in total`)
        const code = night && fresh >= 0.6 * n ? 'night_burst' : 'day_burst'
        for (const t of w) this.add(t.id, code, text + (night ? tr(', ночью', ', түнде', ', at night') : ''), String(n), night ? tr(`${word(n, 'transfer')} ночью за ${minutes(span(w))}`, `түнгі аударым, ${minutes(span(w))}`, `transfers at night in ${minutes(span(w))}`) : tr(`${word(n, 'transfer')} за ${minutes(span(w))}`, `аударым, ${minutes(span(w))}`, `transfers in ${minutes(span(w))}`))
        if (code === 'night_burst')
          this.open({
            kind: 'night_burst', short: tr(`${num(n, 'transfer')} ночью за ${minutes(span(w))}`, `түнде ${minutes(span(w))} ішінде ${num(n, 'transfer')}`, `${num(n, 'transfer')} at night in ${minutes(span(w))}`), title: tr(`${num(n, 'transfer')} ночью за ${minutes(span(w))} с ${a}`, `${a} шотынан түнде ${minutes(span(w))} ішінде ${num(n, 'transfer')}`, `${num(n, 'transfer')} from ${a} in ${minutes(span(w))} at night`),
            story: tr(`Начало в ${clock(w[0].time)}, всего ${money(sum(w))}. Новых получателей: ${fresh} из ${n}. Возможно, счётом управляет не владелец.`, `Басталуы ${clock(w[0].time)}, барлығы ${money(sum(w))}. Жаңа алушылар: ${n} ішінен ${fresh}. Шотты иесі емес, басқа біреу басқаруы мүмкін.`, `It started at ${clock(w[0].time)}, ${money(sum(w))} in total. New recipients: ${fresh} of ${n}. Someone other than the owner may be using the account.`),
            roles: { ...Object.fromEntries(w.map((t) => [t.to, 'burst_to' as Role])), [a]: 'burst' },
            checks: [tr(`Позвонить на номер из договора`, `Келісімшарттағы нөмірге қоңырау шалу`, `Call the number in the contract`), tr(`Проверить смену пароля и телефона`, `Құпиясөз бен телефон ауысқанын тексеру`, `Check for a new password or phone`), tr(`Спросить, знакомы ли получатели`, `Алушыларды тани ма, сұрау`, `Ask if the recipients are known`)],
          }, w)
      }
    }
  }

  /** Свой признак: один счёт платит в двух городах, между которыми не успеть доехать. */
  travel() {
    for (const [a, all] of this.out) {
      const ops = all.filter((t) => t.city)
      if (ops.length < 2) continue
      const home = modes(ops.map((t) => t.city))
      for (let i = 1; i < ops.length; i++) {
        const [prev, t] = [ops[i - 1], ops[i]]
        const gap = (t.time - prev.time) / 60000
        if (prev.city === t.city || gap > C.TRAVEL_MIN) continue
        // Необычна операция не в родном городе.
        const [odd, other] = !home.includes(prev.city) && home.includes(t.city) ? [prev, t] : [t, prev]
        if (this.has(odd.id, 'travel')) continue
        this.add(odd.id, 'travel', tr(`операция в городе ${cityName(odd.city)}, а с разницей в ${minutes(gap)} тот же счёт платил в городе ${cityName(other.city)} (${other.id})`, `операция ${cityName(odd.city)} қаласында, ал ${minutes(gap)} айырмамен сол шот ${cityName(other.city)} қаласында төлеген (${other.id})`, `the payment was in ${cityName(odd.city)}, but within ${minutes(gap)} the same account paid in ${cityName(other.city)} (${other.id})`), `${Math.round(gap)}\u00a0${tr('мин', 'мин', 'min')}`, tr(`${cityName(other.city)} и ${cityName(odd.city)}: не доехать`, `${cityName(other.city)} мен ${cityName(odd.city)}: жету мүмкін емес`, `${cityName(other.city)} and ${cityName(odd.city)}: too far`))
        const [x] = this.ratio(odd)
        if (x >= 2) this.add(odd.id, 'travel_amount', tr(`сумма в ${times(x)} выше обычной для этого счёта`, `сома осы шот үшін әдеттегіден ${times(x)} көп`, `the amount is ${times(x)} the usual for this account`), '×' + ratioText(x), tr(`больше обычного`, `әдеттегіден көп`, `the usual amount`))
        if (this.has(odd.id, 'chain')) continue
        this.open({
          kind: 'travel', short: tr(`в двух городах за ${minutes(gap)}`, `${minutes(gap)} ішінде екі қалада`, `in two cities within ${minutes(gap)}`), title: tr(`${a} платит в двух городах с разницей ${minutes(gap)}`, `${a} екі қалада ${minutes(gap)} айырмамен төлейді`, `${a} pays in two cities within ${minutes(gap)}`),
          story: tr(`${other.id}: ${cityName(other.city)}, ${stamp(other.time)}. ${odd.id}: ${cityName(odd.city)}, ${clock(odd.time)}, ${money(odd.amount)}. Доехать за это время нельзя. Возможно, картой пользуется кто-то ещё.`, `${other.id}: ${cityName(other.city)}, ${stamp(other.time)}. ${odd.id}: ${cityName(odd.city)}, ${clock(odd.time)}, ${money(odd.amount)}. Бұл уақытта жетіп үлгеру мүмкін емес. Картаны басқа біреу қолдануы мүмкін.`, `${other.id}: ${cityName(other.city)}, ${stamp(other.time)}. ${odd.id}: ${cityName(odd.city)}, ${clock(odd.time)}, ${money(odd.amount)}. Nobody can travel that fast. Someone else may be using the card.`),
          roles: { [a]: 'card' },
          checks: [tr(`Спросить, где карта`, `Карта қайда, сұрау`, `Ask where the card is`), tr(`Узнать про дополнительную карту`, `Қосымша карта туралы білу`, `Ask about an extra card`), tr(`Проверить город терминала`, `Терминал қаласын тексеру`, `Check the terminal city`)],
        }, [odd])
      }
    }
  }

  spikes() {
    for (const t of this.tx) {
      if (this.payroll.has(t.id) || t.amount < 2 * this.median) continue
      const [x, enough] = this.ratio(t)
      if (x < C.SPIKE_MID) continue
            const text = enough
        ? tr(`сумма ${money(t.amount)} в ${times(x)} выше обычной для этого счёта`, `${money(t.amount)} сомасы осы шот үшін әдеттегіден ${times(x)} көп`, `${money(t.amount)} is ${times(x)} the usual amount for this account`)
        : tr(`сумма ${money(t.amount)} в ${times(x)} выше типичной: у счёта мало операций, сравнили и с медианой файла`, `${money(t.amount)} сомасы әдеттегіден ${times(x)} көп: шотта операция аз, файлдың медианасымен де салыстырдық`, `${money(t.amount)} is ${times(x)} the typical amount: the account has few transactions, so the file median was used too`)
      const big = x >= C.SPIKE_HIGH && t.amount >= C.BIG * this.median
      if (big && this.shops.has(t.to)) {
        const payers = various(uniq(this.inc.get(t.to)!.map((q) => q.from)), 'account')
        this.add(t.id, 'spike_shop', tr(`${text}; получателю платят ${payers}, похоже на крупную покупку`, `${text}; алушыға ${payers} төлейді, ірі сатып алуға ұқсайды`, `${text}; ${payers} pay this recipient, so it looks like a big purchase`), '×' + ratioText(x), tr(`больше обычного, но это магазин`, `әдеттегіден көп, бірақ бұл дүкен`, `the usual amount, but it is a shop`))
        this.benign.push({
          kind: 'purchase', title: tr(`Покупка на ${money(t.amount)}`, `Сатып алу: ${money(t.amount)}`, `Purchase of ${money(t.amount)}`), tx: [t.id],
          why: tr(`${t.from} заплатил ${t.to}. Этому получателю платят ${payers}, похоже на магазин или организацию. Риск оставили средним: покупку стоит подтвердить, но это не похоже на схему.`, `${t.from} ${t.to} шотына төледі. Бұл алушыға ${payers} төлейді, дүкенге немесе ұйымға ұқсайды. Тәуекелді орташа қалдырдық: сатып алуды растаған жөн, бірақ схемаға ұқсамайды.`, `${t.from} paid ${t.to}. ${payers} pay this recipient, so it looks like a shop or a company. The risk stays medium: the purchase is worth confirming, but it does not look like a scheme.`),
        })
      } else if (big && this.isNewPair(t)) {
        this.add(t.id, 'spike_high', text, '×' + ratioText(x), tr(`больше обычного`, `әдеттегіден көп`, `the usual amount`))
        if (!this.has(t.id, 'chain', 'cycle', 'transit', 'fanin', 'fanin_cashout', 'structuring', 'night_burst'))
          this.open({
            kind: 'spike', short: tr(`в ${times(x)} больше обычного`, `әдеттегіден ${times(x)} көп`, `${times(x)} the usual amount`), title: tr(`${t.from} отправил в ${times(x)} больше обычного`, `${t.from} әдеттегіден ${times(x)} көп жіберді`, `${t.from} sent ${times(x)} the usual amount`),
            story: tr(`${money(t.amount)} ушли на ${t.to}. Раньше этому получателю счёт не платил.${enough ? '' : ' У счёта мало операций, поэтому сравнили и с медианой файла.'}`, `${money(t.amount)} ${t.to} шотына кетті. Бұрын бұл алушыға төлем болмаған.${enough ? '' : ' Шотта операция аз, сондықтан файлдың медианасымен де салыстырдық.'}`, `${money(t.amount)} went to ${t.to}. The account never paid this recipient before.${enough ? '' : ' It has few transactions, so the file median was used too.'}`),
            roles: { [t.to]: 'spend_to', [t.from]: 'spender' },
            checks: [tr(`Спросить, сам ли он перевёл`, `Өзі аударды ма, сұрау`, `Ask if they sent it themselves`), tr(`Узнать, не звонили ли «из банка»`, `«Банктен» қоңырау болды ма, білу`, `Ask about calls “from the bank”`), tr(`Спросить, на что деньги`, `Ақша неге керек, сұрау`, `Ask what the money is for`)],
          }, [t])
      } else this.add(t.id, 'spike_mid', text, '×' + ratioText(x), tr(`больше обычного`, `әдеттегіден көп`, `the usual amount`))
    }
  }

  newAccounts() {
    for (const t of this.tx) {
      if (this.payroll.has(t.id) || t.amount < C.BIG * this.median) continue
      for (const [a, verb] of [[t.from, tr('отправляет', 'жіберіп жатыр', 'sends')], [t.to, tr('получает', 'алып жатыр', 'receives')]]) {
        const age = this.age(a, t.time)
        if (age !== null && age <= C.NEW_ACCOUNT_DAYS) {
          this.add(t.id, 'new_account', tr(`счёту ${a} всего ${days(Math.max(0, age))}, а он уже ${verb} ${money(t.amount)}`, `${a} шотына небәрі ${days(Math.max(0, age))}, ал ол ${money(t.amount)} ${verb}`, `${a} is only ${days(Math.max(0, age))} old and already ${verb} ${money(t.amount)}`), days(Math.max(0, age)), tr(`возраст счёта`, `шоттың жасы`, `account age`))
          break
        }
      }
    }
  }

  /** Слабые признаки: сами по себе ничего не значат, но уточняют порядок в списке. */
  context() {
    for (const t of this.tx) {
      if (hour(t.time) < C.NIGHT_END) this.add(t.id, 'night', tr(`операция ночью, в ${clock(t.time)}`, `түнгі операция, ${clock(t.time)}`, `a night transaction, at ${clock(t.time)}`), clock(t.time), tr(`ночью`, `түнде`, `at night`))
      if (this.isNewPair(t) && !this.shops.has(t.to) && !this.payroll.has(t.id))
        this.add(t.id, 'new_receiver', tr(`новый получатель для этого счёта`, `бұл шот үшін жаңа алушы`, `a new recipient for this account`), tr(`Новый`, `Жаңа`, `New`), tr(`получатель`, `алушы`, `recipient`))
    }
  }

  // ---------------------------------------------------------------- оценка
  scoreTx(t: Tx): ScoredTx {
    const found = new Map<Code, Signal>()
    for (const s of this.signals.get(t.id)!) if (s.weight > (found.get(s.code)?.weight ?? -1)) found.set(s.code, s)
    const signals = [...found.values()].sort((a, b) => b.weight - a.weight)
    const [x, enough] = this.ratio(t)
    let miss = 1 - 0.02 - Math.min(0.12, 0.03 * Math.max(0, x - 1))
    for (const s of found.values()) miss *= 1 - s.weight
    let score = round(100 * (1 - miss))
    // Этика: чувствительные признаки без независимого подтверждения не дают высокий риск.
    if (!signals.some((s) => !C.SENSITIVE.has(s.code) && s.weight >= 0.25)) score = Math.min(score, C.MEDIUM_MAX)
    score = Math.max(1, Math.min(99, score))
    // «Сумма выше обычной» не повторяем дважды.
    const spike = signals.some((s) => s.code.startsWith('spike'))
    const shown = signals.filter((s) => s.weight >= 0.05 && !(spike && s.code === 'travel_amount'))
    let reasons = shown.map((s) => s.reason).slice(0, 3)
    if (this.payroll.has(t.id)) reasons = [tr(`часть массовой выплаты в рабочее время, похоже на зарплату`, `жұмыс уақытындағы жаппай төлемнің бөлігі, жалақыға ұқсайды`, `part of a mass payout in working hours, looks like payroll`)]
    else if (score <= C.LOW_MAX && reasons.length < 2) {
      if (x <= 2) reasons.push(enough ? tr(`сумма обычная для этого счёта`, `сома осы шот үшін қалыпты`, `a usual amount for this account`) : tr(`сумма обычная для этого файла`, `сома осы файл үшін қалыпты`, `a usual amount for this file`))
      if (this.shops.has(t.to)) reasons.push(tr(`получатель популярный, похоже на магазин`, `алушы танымал, дүкенге ұқсайды`, `a popular recipient, looks like a shop`))
    }
    if (!reasons.length) reasons = [tr(`сумма в ${times(x)} выше обычной, других признаков нет`, `сома әдеттегіден ${times(x)} көп, басқа белгі жоқ`, `the amount is ${times(x)} the usual, nothing else stands out`)]
    return { ...t, score, reasons: reasons.slice(0, 3), shorts: shown.map((s) => s.short).slice(0, 3), signals, cases: [] }
  }

  scoreAccounts(byId: Map<string, ScoredTx>): Account[] {
    const involved = new Map<string, { value: number; role: Role; c: Case }[]>()
    for (const c of this.cases)
      for (const [a, role] of Object.entries(c.roles)) push(involved, a, { value: c.score * ROLE_SHARE[role], role, c })
    const ids = [...new Set([...this.out.keys(), ...this.inc.keys()])].sort()
    return ids.map((id) => {
      const sent = this.out.get(id) ?? []
      const got = this.inc.get(id) ?? []
      const hits = (involved.get(id) ?? []).sort((a, b) => b.value - a.value)
      let score: number
      let role: string
      let reasons: string[]
      if (hits.length) {
        // Второй и третий случаи добавляют риск, но не превращают пострадавшего в посредника.
        const miss = hits.slice(0, 3).reduce((m, h) => m * (1 - h.value / 100), 1)
        const top = hits[0].value
        score = round(top + 0.3 * (100 * (1 - miss) - top))
        role = pick(ROLE[hits[0].role])
        reasons = hits.slice(0, 3).map((h) => `${pick(ROLE[h.role])}: ${lower(h.c.title)} (${tr('случай', 'жағдай', 'case')} ${h.c.no})`)
      } else {
        const own = sent.length ? sent.map((t) => byId.get(t.id)!.score) : [5]
        score = Math.min(C.MEDIUM_MAX, round(0.6 * Math.max(...own) + (0.4 * own.reduce((a, b) => a + b, 0)) / own.length))
        role = this.employers.has(id) ? tr(`массовые выплаты, похоже на работодателя`, `жаппай төлемдер, жұмыс берушіге ұқсайды`, `mass payouts, looks like an employer`) : this.shops.has(id) ? tr(`магазин или организация`, `дүкен немесе ұйым`, `shop or company`) : tr(`обычный счёт`, `қарапайым шот`, `ordinary account`)
        if (this.shops.has(id)) reasons = [tr(`платят ${various(uniq(got.map((t) => t.from)), 'account')}, равномерно весь период`, `${various(uniq(got.map((t) => t.from)), 'account')} бүкіл кезең бойы біркелкі төлейді`, `${various(uniq(got.map((t) => t.from)), 'account')} pay it evenly over the whole period`)]
        else if (score > C.LOW_MAX) {
          const t = best(sent, (q) => byId.get(q.id)!.score)
          reasons = [`${t.id}: ${byId.get(t.id)!.reasons[0]}`]
        } else reasons = [tr(`участия в схемах не найдено`, `схемаларға қатысқаны табылмады`, `no part in any scheme was found`)]
      }
      return { id, score: Math.max(1, Math.min(99, score)), role, reasons, sentN: sent.length, sentSum: sum(sent), gotN: got.length, gotSum: sum(got), cases: hits.map((h) => h.c.no) }
    }).sort((a, b) => b.score - a.score || b.gotSum - a.gotSum)
  }

  run(): Result {
    this.flows()
    this.fanin()
    this.structuring()
    this.bursts()
    this.travel()
    this.spikes()
    this.newAccounts()
    this.context()
    const tx = this.tx.map((t) => this.scoreTx(t))
    const byId = new Map(tx.map((t) => [t.id, t]))
    for (const c of this.cases) c.score = Math.max(...c.tx.map((id) => byId.get(id)!.score))
    this.cases.sort((a, b) => b.score - a.score || b.amount - a.amount)
    this.cases.forEach((c, i) => {
      c.no = i + 1
      c.tx.forEach((id) => byId.get(id)!.cases.push(c.no))
    })
    const accounts = this.scoreAccounts(byId)
    return { tx, byId, accounts, accountById: new Map(accounts.map((a) => [a.id, a])), cases: this.cases, benign: this.benign, shops: this.shops, employers: this.employers }
  }
}

export const analyze = (tx: Tx[]): Result => new Engine(tx).run()
