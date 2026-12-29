/** Язык интерфейса. Тексты лежат рядом с кодом тройками: русский, казахский, английский. */
export type Lang = 'ru' | 'kk' | 'en'
export const LANGS: [Lang, string][] = [['ru', 'РУС'], ['kk', 'ҚАЗ'], ['en', 'ENG']]
export type Tri = readonly [ru: string, kk: string, en: string]

let current: Lang = 'ru'
export const lang = () => current
export const setLang = (l: Lang) => { current = l }

export const tr = (ru: string, kk: string, en: string) => (current === 'ru' ? ru : current === 'kk' ? kk : en)
export const pick = (x: Tri) => tr(x[0], x[1], x[2])
