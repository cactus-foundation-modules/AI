import { z } from 'zod'
import { parseRetryAfter } from '@/modules/ai/lib/gemini'
import { AiTextError, PROVIDER_NAMES } from '@/modules/ai/lib/text/errors'
import { ANTHROPIC_VERSION } from '@/modules/ai/lib/text/providers'

// ---------------------------------------------------------------------------
// What models an OpenAI or Anthropic key can actually use, asked of them rather
// than guessed - the same reasoning as lib/models.ts for Google: a typed name is
// a guess, and a wrong one is found out an hour later as a 404.
//
// The settings screen offers the list and keeps a text box, and a model is a
// free string all the way down, so an owner can type one that was named this
// morning.
// ---------------------------------------------------------------------------

export type TextModel = { id: string; label: string }

const TIMEOUT_MS = 15_000
const CACHE_MS = 10 * 60 * 1000

/** Shown when the live list cannot be had (no key yet, no network, a rate
 *  limit). Short on purpose: it is the module's own defaults and nothing it
 *  would have to keep up to date. */
export const FALLBACK_OPENAI_MODELS: TextModel[] = [{ id: 'gpt-6-luna', label: 'gpt-6-luna' }]
export const FALLBACK_ANTHROPIC_MODELS: TextModel[] = [{ id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5' }]

const OpenAiList = z.object({
  data: z.array(z.object({ id: z.string(), created: z.number().optional() }).passthrough()).default([]),
})

const AnthropicList = z.object({
  data: z.array(z.object({ id: z.string(), display_name: z.string().optional() }).passthrough()).default([]),
})

const ErrorBody = z.object({
  error: z.object({ message: z.string().optional() }).passthrough().optional(),
}).passthrough()

/** Things OpenAI lists that answer the Responses API and still cannot write a
 *  reply: they embed, draw, speak, listen, moderate or search. */
const OPENAI_NOT_FOR_WRITING = [
  /embedding/, /whisper/, /tts/, /dall-e/, /image/, /audio/, /realtime/, /transcribe/,
  /moderation/, /search/, /computer-use/, /^davinci/, /^babbage/, /instruct/, /codex/,
]

export function isOpenAiWritingModel(id: string): boolean {
  if (!/^(gpt-|o\d|chatgpt-)/.test(id)) return false
  return !OPENAI_NOT_FOR_WRITING.some((pattern) => pattern.test(id))
}

/** The pure half, so the filtering and sorting can be tested without a network. */
export function splitOpenAiModels(data: Array<{ id: string; created?: number }>): TextModel[] {
  return data
    .filter((model) => isOpenAiWritingModel(model.id))
    .sort((a, b) => (b.created ?? 0) - (a.created ?? 0) || a.id.localeCompare(b.id))
    .map((model) => ({ id: model.id, label: model.id }))
}

/** Anthropic lists newest first already; kept in that order. */
export function splitAnthropicModels(data: Array<{ id: string; display_name?: string }>): TextModel[] {
  return data.map((model) => ({ id: model.id, label: model.display_name?.trim() || model.id }))
}

const cache = new Map<string, { at: number; value: TextModel[] }>()

async function fetchList(provider: 'openai' | 'anthropic', apiKey: string): Promise<unknown> {
  const name = PROVIDER_NAMES[provider]
  const url = provider === 'openai' ? 'https://api.openai.com/v1/models' : 'https://api.anthropic.com/v1/models?limit=100'
  const headers: Record<string, string> = provider === 'openai'
    ? { authorization: `Bearer ${apiKey}` }
    : { 'x-api-key': apiKey, 'anthropic-version': ANTHROPIC_VERSION, 'content-type': 'application/json' }

  let response: Response
  try {
    response = await fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS), cache: 'no-store' })
  } catch (error) {
    if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
      throw new AiTextError(`${name} took too long to say which models it has.`, 504)
    }
    throw new AiTextError(`Could not reach ${name}.`)
  }

  const text = await response.text()
  let json: unknown = null
  try {
    json = text ? JSON.parse(text) as unknown : null
  } catch {
    throw new AiTextError(`${name} answered with something this module could not read.`)
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) throw new AiTextError(`${name} refused that API key.`, 401)
    if (response.status === 429) {
      throw new AiTextError(`${name} is rate limiting this key at the moment.`, 429, parseRetryAfter(response.headers.get('retry-after')))
    }
    const parsed = ErrorBody.safeParse(json)
    const message = parsed.success ? parsed.data.error?.message : undefined
    throw new AiTextError(message ? `${name} said: ${message}` : `${name} returned an error (${response.status}).`)
  }
  return json
}

/**
 * Every writing model this key may use. Throws {@link AiTextError} with
 * something worth reading. Cached against the key itself, so pasting a different
 * key does not answer out of the last one's list.
 */
export async function listTextModels(provider: 'openai' | 'anthropic', apiKey: string): Promise<TextModel[]> {
  const cacheKey = `${provider}:${apiKey}`
  const hit = cache.get(cacheKey)
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value

  const json = await fetchList(provider, apiKey)
  let value: TextModel[]
  if (provider === 'openai') {
    const parsed = OpenAiList.safeParse(json)
    if (!parsed.success) throw new AiTextError('OpenAI answered with something this module could not read.')
    value = splitOpenAiModels(parsed.data.data)
  } else {
    const parsed = AnthropicList.safeParse(json)
    if (!parsed.success) throw new AiTextError('Anthropic answered with something this module could not read.')
    value = splitAnthropicModels(parsed.data.data)
  }
  cache.set(cacheKey, { at: Date.now(), value })
  return value
}
