import { lang, pick, tr, type Tri } from './lang'

const NB = '\u00a0'

export const group = (x: number) => Math.round(x).toString().replace(/\B(?=(\d{3})+$)/g, NB)
export const money = (x: number) => group(x) + NB + '₸'
export const decimal = (x: number) => (lang() === 'en' ? x.toFixed(1) : x.toFixed(1).replace('.', ','))

function plural(n: number, one: string, few: string, many: string): string {
  if (n % 10 === 1 && n % 100 !== 11) return one
  if (n % 10 >= 2 && n % 10 <= 4 && !(n % 100 >= 12 && n % 100 <= 14)) return few
  return many
}

/** Существительные: русский для 1, 2, 5; казахский не меняется после числа; английский для 1 и многих. */
const NOUN = {
  transfer: ['перевод', 'перевода', 'переводов', 'аударым', 'transfer', 'transfers'],
  risky: ['подозрительный перевод', 'подозрительных перевода', 'подозрительных переводов', 'күмәнді аударым', 'suspicious transfer', 'suspicious transfers'],
  account: ['счёт', 'счёта', 'счетов', 'шот', 'account', 'accounts'],
  case: ['случай', 'случая', 'случаев', 'жағдай', 'case', 'cases'],
  network: ['группа', 'группы', 'групп', 'топ', 'group', 'groups'],
  operation: ['операция', 'операции', 'операций', 'операция', 'transaction', 'transactions'],
  sender: ['отправитель', 'отправителя', 'отправителей', 'жіберуші', 'sender', 'senders'],
  receiver: ['получатель', 'получателя', 'получателей', 'алушы', 'recipient', 'recipients'],
  client: ['клиент', 'клиента', 'клиентов', 'клиент', 'customer', 'customers'],
  person: ['человек', 'человека', 'человек', 'адам', 'person', 'people'],
  wallet: ['кошелёк', 'кошелька', 'кошельков', 'әмиян', 'wallet', 'wallets'],
  part: ['часть', 'части', 'частей', 'бөлік', 'part', 'parts'],
  minute: ['минута', 'минуты', 'минут', 'минут', 'minute', 'minutes'],
  hour: ['час', 'часа', 'часов', 'сағат', 'hour', 'hours'],
  row: ['строка', 'строки', 'строк', 'жол', 'row', 'rows'],
} as const
export type Noun = keyof typeof NOUN

export function word(n: number, noun: Noun): string {
  const w = NOUN[noun]
  return tr(plural(n, w[0], w[1], w[2]), w[3], n === 1 ? w[4] : w[5])
}
export const num = (n: number, noun: Noun) => `${group(n)} ${word(n, noun)}`

/** «25 разных счетов», «25 түрлі шот», «25 different accounts». */
export const various = (n: number, noun: Noun) =>
  `${n} ${tr(n % 10 === 1 && n % 100 !== 11 ? (noun === 'operation' ? 'разная' : 'разный') : 'разных', 'түрлі', 'different')} ${word(n, noun)}`

/** «115 раз», «115 есе», «115 times». */
export function times(x: number): string {
  const n = x >= 10 ? Math.round(x) : Number(x.toFixed(1))
  const whole = Number.isInteger(n)
  return `${whole ? n : decimal(n)} ${tr(whole ? plural(n, 'раз', 'раза', 'раз') : 'раза', 'есе', 'times')}`
}

export const percent = (x: number) => decimal(100 * x).replace(/[.,]0$/, '') + (lang() === 'en' ? '%' : NB + '%')

export function minutes(m: number): string {
  if (m < 1) return tr('меньше минуты', 'бір минуттан аз', 'under a minute')
  const [min, h] = [tr('мин', 'мин', 'min'), tr('ч', 'сағ', 'h')]
  if (m < 90) return `${Math.round(m)}${NB}${min}`
  const all = Math.round(m)
  return all % 60 ? `${Math.floor(all / 60)}${NB}${h} ${all % 60}${NB}${min}` : `${all / 60}${NB}${h}`
}
export const days = (n: number) => tr(`${n} дн.`, `${n} күн`, n === 1 ? '1 day' : `${n} days`)

const two = (n: number) => String(n).padStart(2, '0')
export const clock = (t: number) => {
  const d = new Date(t)
  return `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`
}
export const day = (t: number) => {
  const d = new Date(t)
  return `${two(d.getUTCDate())}.${two(d.getUTCMonth() + 1)}`
}
export const stamp = (t: number) => `${day(t)} ${clock(t)}`
export const hour = (t: number) => new Date(t).getUTCHours()

export const level = (score: number): 'low' | 'mid' | 'high' => (score <= 39 ? 'low' : score <= 69 ? 'mid' : 'high')
const LEVEL: Record<'low' | 'mid' | 'high', Tri> = {
  low: ['низкий', 'төмен', 'low'], mid: ['средний', 'орташа', 'medium'], high: ['высокий', 'жоғары', 'high'],
}
export const levelName = (l: 'low' | 'mid' | 'high') => pick(LEVEL[l])

const CHANNEL: Record<string, Tri> = {
  atm: ['банкомат', 'банкомат', 'ATM'], mobile: ['приложение', 'қосымша', 'mobile app'], card: ['карта', 'карта', 'card'], web: ['сайт', 'сайт', 'website'],
}
export const channelName = (c: string) => (CHANNEL[c] ? pick(CHANNEL[c]) : c)
const CITY: Record<string, Tri> = {
  Актобе: ['Актобе', 'Ақтөбе', 'Aktobe'], Алматы: ['Алматы', 'Алматы', 'Almaty'], Астана: ['Астана', 'Астана', 'Astana'],
  Караганда: ['Караганда', 'Қарағанды', 'Karaganda'], Шымкент: ['Шымкент', 'Шымкент', 'Shymkent'],
  Атырау: ['Атырау', 'Атырау', 'Atyrau'], Уральск: ['Уральск', 'Орал', 'Oral'],
}
export const cityName = (c: string) => (CITY[c] ? pick(CITY[c]) : c)
/** Причины одной короткой строкой: «×115 больше обычного, новый получатель». */
export const brief = (t: { shorts: { big: string; small: string }[]; reasons: string[] }) =>
  t.shorts.length ? t.shorts.map((x) => `${x.big} ${x.small}`).join(', ') : t.reasons.join(', ')
export const upper = (s: string) => s[0].toUpperCase() + s.slice(1)
export const lower = (s: string) => (/^[A-Z]{2,}|^ACC/.test(s) ? s : s[0].toLowerCase() + s.slice(1))
