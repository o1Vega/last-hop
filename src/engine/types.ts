import type { Code } from './config'

export interface Tx {
  id: string
  time: number // миллисекунды, время из файла без часового пояса
  from: string
  to: string
  amount: number
  channel: string
  city: string
  age: number | null
}

export interface Signal {
  code: Code
  weight: number
  reason: string
  /** Коротко для экрана: крупная цифра и два-три слова. */
  short: Short
}

export interface Short { big: string; small: string }

export interface ScoredTx extends Tx {
  score: number
  reasons: string[]
  shorts: Short[]
  signals: Signal[]
  cases: number[]
}

export type CaseKind = 'chain' | 'cycle' | 'transit' | 'fanin' | 'structuring' | 'night_burst' | 'travel' | 'spike'
export type Role =
  | 'source' | 'transit' | 'final' | 'loop' | 'collector' | 'victim' | 'splitter' | 'split_to'
  | 'burst' | 'burst_to' | 'card' | 'spender' | 'spend_to'

export interface Case {
  no: number
  kind: CaseKind
  title: string
  /** Продолжение суммы: «752 000 ₸» + «через 3 счёта за 78 мин». */
  short: string
  story: string
  tx: string[]
  roles: Record<string, Role>
  checks: string[]
  score: number
  amount: number
  start: number
  end: number
}

/** Похоже на аномалию, но есть обычное объяснение. */
export interface Benign {
  kind: 'payroll' | 'purchase' | 'collection' | 'refund'
  title: string
  why: string
  tx: string[]
}

export interface Account {
  id: string
  score: number
  role: string
  reasons: string[]
  sentN: number
  sentSum: number
  gotN: number
  gotSum: number
  cases: number[]
}

export interface Result {
  tx: ScoredTx[]
  byId: Map<string, ScoredTx>
  accounts: Account[]
  accountById: Map<string, Account>
  cases: Case[]
  benign: Benign[]
  shops: Set<string>
  employers: Set<string>
}
