/**
 * Клиент OpenAI-совместимого LLM (chat/completions).
 * Ключ и адрес приходят из config. Ошибки маппятся на понятные коды
 * для фронтенда: limit (429), bad_key (401/403), timeout, no_key, net.
 */
import type { Config } from './config'

export class LLMError extends Error {
  /** limit → «Лимит исчерпан», no_key/bad_key → «ключ не подошёл», остальное → «попробуйте ещё раз». */
  code: 'limit' | 'bad_key' | 'no_key' | 'timeout' | 'net'
  constructor(code: LLMError['code'], message: string) {
    super(message)
    this.code = code
  }
}

export interface ChatMessage { role: 'system' | 'user' | 'assistant'; content: string }

/**
 * Отправить запрос в чат-модель и вернуть текст ответа.
 * @param cfg конфигурация
 * @param prompt готовый запрос (одним сообщением user достаточно)
 * @param maxTokens ограничение на длину ответа
 */
export async function chat(cfg: Config, prompt: string, maxTokens = 1000): Promise<string> {
  if (!cfg.llmKey) throw new LLMError('no_key', 'AI_API_KEY не задан в server/.env')

  const url = `${cfg.llmBase}/chat/completions`
  let r: Response
  try {
    r = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${cfg.llmKey}`,
      },
      body: JSON.stringify({
        model: cfg.llmModel,
        max_tokens: maxTokens,
        messages: [{ role: 'user', content: prompt }],
      }),
      signal: AbortSignal.timeout(cfg.llmTimeoutMs),
    })
  } catch (e) {
    if (e instanceof DOMException && e.name === 'TimeoutError') throw new LLMError('timeout', 'ИИ не ответил вовремя')
    throw new LLMError('net', 'Не удалось связаться с ИИ')
  }

  if (r.status === 401 || r.status === 403) throw new LLMError('bad_key', 'Ключ ИИ отклонён')
  if (r.status === 429) throw new LLMError('limit', 'Лимит ИИ исчерпан')
  if (!r.ok) throw new LLMError('net', `ИИ вернул ${r.status}`)

  const d = (await r.json().catch(() => null)) as {
    choices?: { message?: { content?: string } }[]
  } | null
  const text = d?.choices?.[0]?.message?.content?.trim() ?? ''
  if (!text) throw new LLMError('net', 'Пустой ответ от ИИ')
  return text
}
