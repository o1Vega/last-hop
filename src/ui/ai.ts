/** Связь с ИИ. На странице claude.ai ключ не нужен, с сервером ключ лежит на сервере, иначе его вводит человек. */
import { explain, hasServer } from '../api'
import { facts, prompt } from '../engine/ask'
import { lang } from '../engine/lang'
import type { Account, Result } from '../engine/types'

type Sample = (input: string) => Promise<{ text: string }>
export type Problem = 'key' | 'limit' | 'denied' | 'net'
export class AskError extends Error {
  problem: Problem
  constructor(problem: Problem) { super(problem); this.problem = problem }
}

// Ключ живёт только в памяти вкладки: не сохраняется и не попадает в код или на GitHub.
let key = ''
export const hasKey = () => !!key
export const setKey = (k: string) => { key = k.trim() }

const onClaude = () => !!window.claude?.use
export const needsKey = () => !onClaude() && !hasServer && !key

async function viaPage(text: string): Promise<string> {
  const sample = (await window.claude!.use!('sample').catch(() => null)) as Sample | null
  if (!sample) throw new AskError('denied')
  try {
    return (await sample(text)).text
  } catch (e) {
    const code = (e as { code?: string }).code
    throw new AskError(code === 'not_granted' ? 'denied' : code === 'rate_limited' ? 'limit' : 'net')
  }
}

async function viaKey(text: string): Promise<string> {
  const claude = key.startsWith('sk-ant-')
  const [url, headers, body] = claude
    ? ['https://api.anthropic.com/v1/messages',
      { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
      { model: 'claude-haiku-5-5', max_tokens: 1000, messages: [{ role: 'user', content: text }] }] as const
    : ['https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent',
      { 'x-goog-api-key': key },
      { contents: [{ role: 'user', parts: [{ text }] }] }] as const
  let r: Response
  try {
    r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(40000) })
  } catch { throw new AskError('net') }
  if (r.status === 400 || r.status === 401 || r.status === 403) { key = ''; throw new AskError('key') }
  if (r.status === 429) throw new AskError('limit')
  if (!r.ok) throw new AskError('net')
  const d = await r.json().catch(() => null)
  const parts: { text?: string; thought?: boolean }[] = (claude ? d?.content : d?.candidates?.[0]?.content?.parts) ?? []
  return parts.filter((p) => !p.thought).map((p) => p.text ?? '').join('')
}

async function viaServer(res: Result, acc: Account): Promise<string> {
  const r = await explain(lang(), facts(res, acc)).catch(() => { throw new AskError('net') })
  if (r.status === 429) throw new AskError('limit')
  if (!r.ok) throw new AskError('net')
  return String((await r.json().catch(() => null))?.text ?? '')
}

export async function ask(res: Result, acc: Account): Promise<string> {
  const out = (await (onClaude() ? viaPage(prompt(res, acc)) : hasServer ? viaServer(res, acc) : viaKey(prompt(res, acc)))).trim()
  if (!out) throw new AskError('net')
  return out
}
