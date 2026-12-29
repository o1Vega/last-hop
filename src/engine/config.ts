/**
 * Все пороги и веса в одном месте.
 * Суммы заданы в «медианах файла» (на демо-данных медиана 10 000 ₸),
 * поэтому правила подстраиваются под файл с другим масштабом сумм.
 */
export const LOW_MAX = 39
export const MEDIUM_MAX = 69

export const BIG = 10 // «крупная» сумма: 10 медиан
export const FLOW_MIN = 5 // меньше этой суммы движение денег не прослеживаем

export const FAST_MIN = 90 // быстрый транзит, минут
export const SLOW_MIN = 360 // медленный транзит: только если ушло почти всё
export const KEEP_FAST = 0.8
export const KEEP_SLOW = 0.95

export const NEW_ACCOUNT_DAYS = 31
export const SPIKE_MID = 5
export const SPIKE_HIGH = 10
export const FANIN_SENDERS = 6
export const FANIN_MIN = 48 * 60
export const NIGHT_END = 6
export const BURST_COUNT = 3
export const BURST_MIN = 20
export const STRUCT_COUNT = 3
export const STRUCT_MIN = 24 * 60
export const STRUCT_GAP = 0.03 // не больше 3 % ниже круглого порога
export const STRUCT_LEVELS = [50_000, 100_000, 200_000, 300_000, 500_000, 1_000_000, 2_000_000, 5_000_000]
export const TRAVEL_MIN = 120

/** Вес признака: насколько вероятно, что операцию стоит проверить (0–1). */
export const WEIGHTS = {
  chain: 0.8, // звено цепочки из трёх и более переводов
  cycle: 0.84, // свой признак: деньги вернулись по кругу
  transit: 0.55,
  fanin: 0.5,
  fanin_cashout: 0.55,
  collection: 0.33, // одинаковые суммы и деньги остались: складчина
  structuring: 0.78,
  night_burst: 0.77,
  day_burst: 0.3,
  travel: 0.6, // свой признак: один счёт в двух городах сразу
  travel_amount: 0.35,
  spike_high: 0.74,
  spike_mid: 0.28,
  spike_shop: 0.45, // крупная сумма популярному получателю: похоже на покупку
  new_account: 0.35,
  night: 0.08,
  new_receiver: 0.05,
  near_round: 0.1,
}
export type Code = keyof typeof WEIGHTS

/** Город и возраст счёта не могут быть единственной причиной высокого риска. */
export const SENSITIVE = new Set<Code>(['travel', 'new_account'])
