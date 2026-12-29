/**
 * Блокчейн-модуль: второй CSV с крипто-переводами и связь «банк-счёт ↔ кошелёк».
 *
 * Модуль считает СВОИ оценки кошельков — банковские оценки и results.csv не меняются,
 * поэтому экран и results.csv остаются совпадающими. Мост — это одно и то же имя
 * (например ACC0127) в обоих файлах, либо перевод между кошельком и таким счётом.
 *
 * Данные учебные: в файлах только имена кошельков и суммы, никаких реальных адресов.
 */
import { LoadError, parseNumber, parseRows, parseTime } from './csv'
import { money, num } from './format'
import { pick, tr, type Tri } from './lang'
import type { Result } from './types'

const COLUMNS: Record<string, Tri> = {
  tx_id: ['номер перевода', 'аударым нөмірі', 'transfer number'],
  timestamp: ['дата и время', 'күні мен уақыты', 'date and time'],
  from_wallet: ['кошелёк отправителя', 'жіберуші әмиян', 'sender wallet'],
  to_wallet: ['кошелёк получателя', 'алушы әмиян', 'recipient wallet'],
  amount: ['сумма, тенге', 'сома, теңге', 'amount in tenge'],
}
const OPTIONAL: Record<string, Tri> = {
  wallet_age_days: ['возраст кошелька, дней', 'әмиян жасы, күн', 'wallet age in days'],
  note: ['комментарий', 'түсініктеме', 'comment'],
}

export interface CryptoTx {
  id: string
  time: number
  from: string
  to: string
  amount: number
  /** Возраст отправляющего кошелька в днях; null, если в файле не указан. */
  age: number | null
  note: string
}

export function loadCrypto(text: string): { tx: CryptoTx[]; problems: string[] } {
  if (!text.trim())
    throw new LoadError(tr('Файл пустой. Выберите CSV с крипто-переводами.', 'Файл бос. Крипто-аударымдары бар CSV таңдаңыз.', 'The file is empty. Choose a CSV with crypto transfers.'))
  const rows = parseRows(text)
  const head = rows[0].map((c) => c.trim().toLowerCase())
  const missing = Object.keys(COLUMNS).filter((c) => !head.includes(c))
  if (missing.length)
    throw new LoadError(tr('В файле не хватает колонок', 'Файлда бағандар жетіспейді', 'The file is missing columns') + `: ${missing.map((c) => `${c} (${pick(COLUMNS[c])})`).join(', ')}.`)
  const at = Object.fromEntries([...Object.keys(COLUMNS), ...Object.keys(OPTIONAL)].map((c) => [c, head.indexOf(c)]))
  const opt = (row: string[], c: string) => (at[c] >= 0 ? (row[at[c]] ?? '').trim() : '')

  const seen = new Set<string>()
  const problems: string[] = []
  const tx: CryptoTx[] = []
  for (const row of rows.slice(1)) {
    const get = (c: string) => (row[at[c]] ?? '').trim()
    const id = get('tx_id')
    const time = parseTime(get('timestamp'))
    const amount = parseNumber(get('amount'))
    const from = get('from_wallet')
    const to = get('to_wallet')
    if (!id || time === null || amount === null || amount <= 0 || !from || !to) {
      problems.push(tr('Строка пропущена: не распознаны номер, время, сумма или кошельки', 'Жол өткізілді: нөмір, уақыт, сома немесе әмияндар танылмады', 'Row skipped: number, time, amount or wallets are unreadable') + ` (${id || get('timestamp') || '?'})`)
      continue
    }
    if (seen.has(id)) { problems.push(tr(`Повтор номера перевода: ${id}`, `Аударым нөмірі қайталанған: ${id}`, `Repeated transfer number: ${id}`)); continue }
    seen.add(id)
    const age = parseNumber(opt(row, 'wallet_age_days'))
    tx.push({ id, time: time!, from, to, amount: amount!, age, note: opt(row, 'note') })
  }
  if (!tx.length)
    throw new LoadError(tr('В файле нет ни одного корректного крипто-перевода.', 'Файлда бірде-бір дұрыс крипто-аударым жоқ.', 'The file has no valid crypto transfers.'))
  tx.sort((a, b) => a.time - b.time || a.id.localeCompare(b.id))
  return { tx, problems }
}

export interface CryptoWallet {
  id: string
  score: number
  role: string
  reasons: string[]
  sentN: number
  sentSum: number
  gotN: number
  gotSum: number
  first: number
  last: number
  /** Кошелёк, который есть и в банковском файле. */
  isBank: boolean
  bankScore: number | null
}

/** Мост: как банк-счёт связан с крипто-кошельком. */
export interface Bridge {
  wallet: string
  bank: string
  bankScore: number
  tx: string[]
}

export interface CryptoResult {
  tx: CryptoTx[]
  byId: Map<string, CryptoTx>
  wallets: CryptoWallet[]
  walletById: Map<string, CryptoWallet>
  bridges: Bridge[]
  /** Медиана сумм файла: веса настраиваются под масштаб, как в банковском движке. */
  median: number
}

/** Вес признака: насколько вероятно, что кошелёк стоит проверить (0–1). */
const W = {
  is_bank: 0.85, // это банк-счёт: деньги вышли из банковской системы
  cycle: 0.8, // сумма вернулась в кошелёк по кругу
  bridge_bank: 0.7, // перевод со счётным риском 70+ из банковского файла
  transit: 0.55, // принял и почти всё ушёл дальше быстро
  chain_mid: 0.5, // звено цепи: принял у кошелька у моста и почти всё ушло дальше
  from_bridge: 0.25, // принял у кошелька у моста, но дальше почти не ушло
  burst: 0.35, // несколько получателей подряд за короткое время
  fanin: 0.3, // много разных отправителей за двое суток
  new: 0.3, // молодой кошелёк и сразу движение денег
  big: 0.25, // сумма сильно выше медианы файла
}
const HIGH = 70
const TRANSIT_MIN = 120
const KEEP = 0.8
const BURST_COUNT = 3
const BURST_MIN = 20
const FANIN_SENDERS = 5
const FANIN_MIN = 48 * 60
const NEW_DAYS = 31
const BIG_MID = 5

export function analyzeCrypto(res: Result, tx: CryptoTx[]): CryptoResult {
  const amounts = tx.map((t) => t.amount).sort((a, b) => a - b)
  const m = amounts.length
  const median = m % 2 ? amounts[(m - 1) / 2] : (amounts[m / 2 - 1] + amounts[m / 2]) / 2

  const incoming = new Map<string, CryptoTx[]>()
  const outgoing = new Map<string, CryptoTx[]>()
  for (const t of tx) {
    ;(incoming.get(t.to) ?? incoming.set(t.to, []).get(t.to)!).push(t)
    ;(outgoing.get(t.from) ?? outgoing.set(t.from, []).get(t.from)!).push(t)
  }
  const ids = [...new Set(tx.flatMap((t) => [t.from, t.to]))]

  /** Вернулась ли сумма от медианы в исходный кошелёк через два и более других. */
  const cycleOf = (id: string): { amount: number; via: number; id: string } | null => {
    const found: { best: { amount: number; via: number; id: string } | null } = { best: null }
    const walk = (cur: string, edge: CryptoTx, depth: number, seen: Set<string>) => {
      if (cur === id) {
        if (depth >= 3 && edge.amount >= median && (!found.best || edge.amount > found.best.amount)) found.best = { amount: edge.amount, via: depth - 1, id: edge.id }
        return
      }
      if (depth >= 8 || seen.has(cur)) return
      seen.add(cur)
      for (const e of outgoing.get(cur) ?? []) if (e.id !== edge.id) walk(e.to, e, depth + 1, new Set(seen))
    }
    for (const e of outgoing.get(id) ?? []) walk(e.to, e, 1, new Set([id]))
    return found.best
  }

  // Кошельки, рядом с которыми в переводах был банк-счёт с высоким риском.
  const bridgeAdj = new Set<string>()
  for (const t of tx)
    for (const [a, b] of [[t.from, t.to], [t.to, t.from]] as const) {
      const bank = res.accountById.get(a)
      if (bank && bank.score >= HIGH) bridgeAdj.add(b)
    }

  /** «через 2 других счёта», «через 7 других счетов», «через 21 другой счёт». */
  const otherAccounts = (n: number) => {
    const d = n % 10, h = n % 100
    const one = d === 1 && h !== 11
    const few = d >= 2 && d <= 4 && !(h >= 12 && h <= 14)
    return `${n} ${one ? 'другой счёт' : few ? 'других счёта' : 'других счетов'}`
  }

  /** Лучший «принял A, за два часа ушло 80% и больше A». */
  const transitOf = (id: string): { ratio: number; inId: string; amount: number } | null => {
    let best: { ratio: number; inId: string; amount: number } | null = null
    for (const t of incoming.get(id) ?? []) {
      const out = (outgoing.get(id) ?? []).filter((e) => e.time > t.time && e.time - t.time <= TRANSIT_MIN * 60000)
      const sum = out.reduce((s, e) => s + e.amount, 0)
      const ratio = sum / t.amount
      if (ratio >= KEEP && (!best || ratio > best.ratio)) best = { ratio, inId: t.id, amount: t.amount }
    }
    return best
  }

  const wallets: CryptoWallet[] = ids.map((id) => {
    const inTx = incoming.get(id) ?? []
    const outTx = outgoing.get(id) ?? []
    const gotSum = inTx.reduce((s, t) => s + t.amount, 0)
    const sentSum = outTx.reduce((s, t) => s + t.amount, 0)
    const bank = res.accountById.get(id)
    const isBank = !!bank

    const cycle = cycleOf(id)
    const transit = transitOf(id)
    // Серия: N разных получателей за короткое окно.
    let burst: { n: number; id: string } | null = null
    for (const t of outTx) {
      const to = new Set(outTx.filter((e) => e.time >= t.time && e.time - t.time <= BURST_MIN * 60000).map((e) => e.to))
      if (to.size >= BURST_COUNT && (!burst || to.size > burst.n)) burst = { n: to.size, id: t.id }
    }
    // Сбор: много разных отправителей за двое суток.
    let fanin: { n: number; sum: number } | null = null
    for (const t of inTx) {
      const senders = new Set(inTx.filter((e) => Math.abs(e.time - t.time) <= FANIN_MIN * 60000).map((e) => e.from))
      const sum = inTx.filter((e) => Math.abs(e.time - t.time) <= FANIN_MIN * 60000).reduce((s, e) => s + e.amount, 0)
      if (senders.size >= FANIN_SENDERS && (!fanin || senders.size > fanin.n)) fanin = { n: senders.size, sum }
    }
    const age = Math.min(...outTx.map((t) => t.age ?? Number.MAX_SAFE_INTEGER), Number.MAX_SAFE_INTEGER)
    const isNew = age <= NEW_DAYS && gotSum + sentSum >= median
    const maxAmount = Math.max(0, ...inTx.map((t) => t.amount), ...outTx.map((t) => t.amount))
    const isBig = maxAmount >= BIG_MID * median
    // Мост: перевод с банк-счётом, у которого высокий риск в банковском файле.
    const bridgeTx = tx.filter((t) => (t.from === id || t.to === id) && (() => {
      const other = t.from === id ? t.to : t.from
      const b = res.accountById.get(other)
      return !!b && b.score >= HIGH
    })())
    const bridge = bridgeTx[0]
    // Звено цепи от моста: деньги пришли от кошелька, который рядом с рисковым банк-счётом.
    let chainMid: { inId: string; fromId: string; amount: number; ratio: number } | null = null
    let fromBridge: { inId: string; fromId: string; amount: number } | null = null
    for (const t of inTx) {
      if (!bridgeAdj.has(t.from) || t.amount < median) continue
      const out = (outgoing.get(id) ?? []).filter((e) => e.time > t.time && e.time - t.time <= TRANSIT_MIN * 60000)
      const sum = out.reduce((s, e) => s + e.amount, 0)
      const ratio = sum / t.amount
      if (ratio >= KEEP) {
        if (!chainMid || t.amount > chainMid.amount) chainMid = { inId: t.id, fromId: t.from, amount: t.amount, ratio }
      } else if (!fromBridge || t.amount > fromBridge.amount) fromBridge = { inId: t.id, fromId: t.from, amount: t.amount }
    }

    type Sig = { w: number; reason: string }
    const sigs: Sig[] = []
    if (isBank) {
      const via = (bridgeTx[0] ?? outTx[0] ?? inTx[0])!.id
      sigs.push({ w: W.is_bank, reason: tr(`Это банк-счёт: риск ${bank!.score} из 100 в банковском файле. Деньги вышли из банковской системы (${via}).`, `Бұл банк шоты: банктік файлда тәуекел 100-ден ${bank!.score}. Ақша банктік жүйеден шықты (${via}).`, `This is a bank account: risk ${bank!.score} of 100 in the bank file. Money left the bank system (${via}).`) })
    }
    if (cycle) sigs.push({ w: W.cycle, reason: tr(`Сумма ${money(cycle.amount)} вернулась в кошелёк через ${otherAccounts(cycle.via)} (${cycle.id}).`, `${money(cycle.amount)} сома ${num(cycle.via, 'account')} бас әмиян арқылы қайта оралды (${cycle.id}).`, `Money worth ${money(cycle.amount)} came back through ${num(cycle.via, 'account')} other wallets (${cycle.id}).`) })
    if (bridge) {
      const other = bridge.from === id ? bridge.to : bridge.from
      sigs.push({ w: W.bridge_bank, reason: tr(`Перевод с банк-счётом ${other}, у которого риск ${res.accountById.get(other)!.score} (${bridge.id}).`, `${other} банк шотымен аударым, оның тәуекелі ${res.accountById.get(other)!.score} (${bridge.id}).`, `Transfer with bank account ${other}, risk ${res.accountById.get(other)!.score} (${bridge.id}).`) })
    }
    if (transit) sigs.push({ w: W.transit, reason: tr(`Принял ${money(transit.amount)} (${transit.inId}) и за ${TRANSIT_MIN} мин ушло ${Math.round(transit.ratio * 100)}%.`, `${money(transit.amount)} алды (${transit.inId}) және ${TRANSIT_MIN} мин ішінде ${Math.round(transit.ratio * 100)}% кетті.`, `Received ${money(transit.amount)} (${transit.inId}) and ${Math.round(transit.ratio * 100)}% left within ${TRANSIT_MIN} min.`) })
    if (chainMid) sigs.push({ w: W.chain_mid, reason: tr(`Принял ${money(chainMid.amount)} (${chainMid.inId}) от ${chainMid.fromId}, который связан с рисковым банк-счётом, и ${Math.round(chainMid.ratio * 100)}% ушло дальше.`, `${money(chainMid.amount)} алды (${chainMid.inId}) ${chainMid.fromId} арқылы — ол күмәнді банк шотымен байланысты — және ${Math.round(chainMid.ratio * 100)}% әрі қарай кетті.`, `Received ${money(chainMid.amount)} (${chainMid.inId}) from ${chainMid.fromId}, which is tied to a risky bank account, and ${Math.round(chainMid.ratio * 100)}% moved on.`) })
    else if (fromBridge) sigs.push({ w: W.from_bridge, reason: tr(`Принял ${money(fromBridge.amount)} (${fromBridge.inId}) от ${fromBridge.fromId}, который связан с рисковым банк-счётом; деньги дальше почти не ушли.`, `${money(fromBridge.amount)} алды (${fromBridge.inId}) ${fromBridge.fromId} арқылы — ол күмәнді банк шотымен байланысты; ақша әрі қарай ішінара ғана кетті.`, `Received ${money(fromBridge.amount)} (${fromBridge.inId}) from ${fromBridge.fromId}, which is tied to a risky bank account; the money has not moved on.`) })
    if (burst) sigs.push({ w: W.burst, reason: tr(`${num(burst.n, 'receiver')} за ${BURST_MIN} минут подряд (${burst.id}).`, `${BURST_MIN} минут ішінде ${num(burst.n, 'receiver')} қатарынан (${burst.id}).`, `${num(burst.n, 'receiver')} in a row within ${BURST_MIN} minutes (${burst.id}).`) })
    if (fanin) sigs.push({ w: W.fanin, reason: tr(`${num(fanin.n, 'sender')} за двое суток, всего ${money(fanin.sum)}.`, `Екі тәулікте ${num(fanin.n, 'sender')} барлығы ${money(fanin.sum)}.`, `${num(fanin.n, 'sender')} within two days, ${money(fanin.sum)} in total.`) })
    if (isNew) sigs.push({ w: W.new, reason: tr(`Кошелёку всего ${age} дн., а движение уже ${money(gotSum + sentSum)}.`, `Әмиянның жасы ${age} күн ғана, ал ақша ${money(gotSum + sentSum)} көлемінде қозғалды.`, `The wallet is only ${age} days old, yet it already moved ${money(gotSum + sentSum)}.`) })
    if (isBig) sigs.push({ w: W.big, reason: tr(`Самый крупный перевод ${money(maxAmount)} — в ${BIG_MID} раз выше медианы файла.`, `Ең ірі аударым ${money(maxAmount)} — файл медианасынан ${BIG_MID} есе жоғары.`, `Largest transfer ${money(maxAmount)} is ${BIG_MID}× the file median.`) })

    sigs.sort((a, b) => b.w - a.w)
    const score = sigs.length ? Math.min(99, Math.round(100 * (1 - sigs.reduce((p, s) => p * (1 - s.w), 1)))) : 0
    const role = isBank
      ? tr('банк-счёт в крипто-файле', 'крипто-файлдағы банк шоты', 'bank account in the crypto file')
      : cycle ? tr('деньги по кругу', 'ақша шеңбер бойынша', 'money in a circle')
      : transit ? tr('транзитный кошелёк', 'транзит әмиян', 'transit wallet')
      : chainMid ? tr('звено цепи от моста', 'көпірден тізбек буыны', 'link in a chain from the bridge')
      : bridge ? tr('связан с подозрительным счётом', 'күмәнді шотпен байланысты', 'linked to a suspicious account')
      : fromBridge ? tr('принял у кошелька у моста', 'көпір маңындағы әмияннан алды', 'received from a wallet by the bridge')
      : burst ? tr('рассылает дальше', 'әрі қарай таратады', 'spreads the money on')
      : fanin ? tr('собирает от многих', 'көптен жинайды', 'collects from many')
      : isNew ? tr('новый кошелёк', 'жаңа әмиян', 'new wallet')
      : isBig ? tr('крупные суммы', 'ірі сомалар', 'large amounts')
      : tr('признаков не найдено', 'белгілер табылмады', 'no signs found')

    return {
      id, score, role, reasons: sigs.map((s) => s.reason),
      sentN: outTx.length, sentSum, gotN: inTx.length, gotSum,
      first: Math.min(...tx.filter((t) => t.from === id || t.to === id).map((t) => t.time)),
      last: 0, isBank, bankScore: bank?.score ?? null,
    }
  })
  for (const w of wallets) w.last = Math.max(...(incoming.get(w.id) ?? []).map((t) => t.time), ...(outgoing.get(w.id) ?? []).map((t) => t.time), w.first)

  const walletById = new Map(wallets.map((w) => [w.id, w]))

  // Мосты: каждый банк-счёт с высоким риском, участвующий в крипто-переводах.
  const byKey = new Map<string, Bridge>()
  for (const t of tx)
    for (const [a, b] of [[t.from, t.to], [t.to, t.from]] as const) {
      const bank = res.accountById.get(a)
      if (!bank || bank.score < HIGH) continue
      const wallet = a === b ? a : b
      const key = `${wallet}\n${a}`
      const br = byKey.get(key)
      if (br) br.tx.push(t.id)
      else byKey.set(key, { wallet, bank: a, bankScore: bank.score, tx: [t.id] })
    }
  const bridges = [...byKey.values()].sort((x, y) => y.bankScore - x.bankScore || x.wallet.localeCompare(y.wallet))
  for (const br of bridges) br.tx = br.tx.slice(0, 6)

  return { tx, byId: new Map(tx.map((t) => [t.id, t])), wallets, walletById, bridges, median }
}
