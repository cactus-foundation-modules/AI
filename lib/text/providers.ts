import { z } from 'zod'
import { AiTextError, PROVIDER_NAMES, type TextProvider } from '@/modules/ai/lib/text/errors'
import { toGoogleSchema, toOpenAiSchema, type SchemaNode } from '@/modules/ai/lib/text/json'

// ---------------------------------------------------------------------------
// The three ways of asking a model for words, as pure functions.
//
// Request building, answer extraction and failure wording are all here and all
// free of the network, so each provider's quirks are tested rather than
// remembered. lib/text/generate.ts is the part that actually calls fetch.
// ---------------------------------------------------------------------------

export type TextRequest = {
  provider: TextProvider
  apiKey: string
  model: string
  /** Standing instructions, where the provider has a slot for them. */
  system?: string
  /** What is being asked. */
  prompt: string
  /** The JSON object the answer must be, where the provider can enforce it. */
  output: { name: string; schema: SchemaNode }
  /** Warmer for drafts that should differ from each other, cold for a check. */
  temperature?: number
}

export type PreparedRequest = {
  url: string
  headers: Record<string, string>
  body: Record<string, unknown>
}

export const GOOGLE_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models'
export const OPENAI_ENDPOINT = 'https://api.openai.com/v1/responses'
export const ANTHROPIC_ENDPOINT = 'https://api.anthropic.com/v1/messages'
export const ANTHROPIC_VERSION = '2023-06-01'

/** Room for a model that thinks before it answers. A reasoning model that runs
 *  out of tokens mid-thought returns nothing at all, which is a worse failure
 *  than a long bill for a paragraph. */
const OPENAI_MAX_OUTPUT_TOKENS = 8_000
const ANTHROPIC_MAX_TOKENS = 4_096

export function prepareRequest(request: TextRequest): PreparedRequest {
  switch (request.provider) {
    case 'google': {
      const generationConfig: Record<string, unknown> = {
        // Structured output. The schema is what stops a model answering
        // "Certainly! Here are three replies:" and leaving whoever asked to
        // parse prose.
        responseMimeType: 'application/json',
        responseSchema: toGoogleSchema(request.output.schema),
      }
      if (request.temperature !== undefined) generationConfig.temperature = request.temperature
      return {
        url: `${GOOGLE_ENDPOINT}/${encodeURIComponent(request.model)}:generateContent`,
        headers: { 'content-type': 'application/json', 'x-goog-api-key': request.apiKey },
        body: {
          ...(request.system ? { systemInstruction: { parts: [{ text: request.system }] } } : {}),
          contents: [{ role: 'user', parts: [{ text: request.prompt }] }],
          generationConfig,
        },
      }
    }
    case 'openai':
      return {
        url: OPENAI_ENDPOINT,
        headers: { 'content-type': 'application/json', authorization: `Bearer ${request.apiKey}` },
        body: {
          model: request.model,
          ...(request.system ? { instructions: request.system } : {}),
          input: [{ role: 'user', content: request.prompt }],
          text: {
            format: { type: 'json_schema', name: request.output.name, schema: toOpenAiSchema(request.output.schema), strict: true },
          },
          // No temperature: the models that reason refuse one.
          reasoning: { effort: 'low' },
          // Nothing is kept on OpenAI's side. These are somebody's customers'
          // emails, and this module has no business leaving copies about.
          store: false,
          max_output_tokens: OPENAI_MAX_OUTPUT_TOKENS,
        },
      }
    case 'anthropic':
      return {
        url: ANTHROPIC_ENDPOINT,
        headers: {
          'x-api-key': request.apiKey,
          'anthropic-version': ANTHROPIC_VERSION,
          'content-type': 'application/json',
        },
        body: {
          model: request.model,
          max_tokens: ANTHROPIC_MAX_TOKENS,
          // Anthropic has no JSON mode on this endpoint, so the shape is asked
          // for in words and read back defensively (lib/text/json.ts).
          system: [
            request.system ?? '',
            `Answer with a single JSON object and nothing else - no preamble, no code fence. Its shape: ${JSON.stringify(request.output.schema)}`,
          ].filter((part) => part).join('\n\n'),
          messages: [{ role: 'user', content: request.prompt }],
        },
      }
  }
}

// --- Answers ---------------------------------------------------------------

const GoogleBody = z.object({
  candidates: z.array(z.object({
    content: z.object({
      parts: z.array(z.object({
        text: z.string().optional(),
        // A thinking model may hand back its reasoning as a part of its own.
        // It is not the answer and must never be concatenated onto it.
        thought: z.boolean().optional(),
      }).passthrough()).optional(),
    }).optional(),
    finishReason: z.string().optional(),
  })).optional(),
  promptFeedback: z.object({ blockReason: z.string().optional() }).optional(),
})

const OpenAiBody = z.object({
  status: z.string().optional(),
  incomplete_details: z.object({ reason: z.string().optional() }).passthrough().nullish(),
  output: z.array(z.unknown()).default([]),
}).passthrough()

const OpenAiMessage = z.object({
  type: z.literal('message'),
  content: z.array(z.object({ type: z.string(), text: z.string().optional(), refusal: z.string().optional() }).passthrough()).default([]),
}).passthrough()

const AnthropicBody = z.object({
  stop_reason: z.string().nullish(),
  content: z.array(z.object({ type: z.string(), text: z.string().optional() }).passthrough()).default([]),
}).passthrough()

/**
 * Every ANSWER part of the first candidate, joined. `thought` parts are dropped
 * rather than joined: the models worth using here all think before they answer
 * - a verified call spent a thousand tokens doing it - and a reasoning part
 * concatenated onto the JSON would fail to parse and be served to somebody as a
 * draft.
 */
export function answerText(parts: Array<{ text?: string; thought?: boolean }>): string | null {
  const text = parts
    .filter((part) => part.thought !== true)
    .map((part) => part.text ?? '')
    .join('')
    .trim()
  return text.length > 0 ? text : null
}

/** The words a successful response carries. Throws {@link AiTextError} for an
 *  unreadable body, a refusal, or nothing at all. */
export function extractText(provider: TextProvider, json: unknown): string {
  const name = PROVIDER_NAMES[provider]
  const unreadable = () => new AiTextError(`${name} answered with something this module could not read.`)

  switch (provider) {
    case 'google': {
      const parsed = GoogleBody.safeParse(json)
      if (!parsed.success) throw unreadable()
      // A refusal is a perfectly good response with nothing in it, and it is the
      // one failure whoever asked can actually do something about.
      if (parsed.data.promptFeedback?.blockReason) {
        throw new AiTextError('Google would not write anything for that.', 422)
      }
      const text = answerText(parsed.data.candidates?.[0]?.content?.parts ?? [])
      if (!text) throw new AiTextError('Google wrote nothing at all. Try again in a moment.', 422)
      return text
    }
    case 'openai': {
      const parsed = OpenAiBody.safeParse(json)
      if (!parsed.success) throw unreadable()
      const texts: string[] = []
      let refusal: string | null = null
      for (const item of parsed.data.output) {
        const message = OpenAiMessage.safeParse(item)
        if (!message.success) continue
        for (const part of message.data.content) {
          if (part.type === 'output_text' && part.text) texts.push(part.text)
          if (part.type === 'refusal') refusal = part.refusal ?? 'refused'
        }
      }
      const text = texts.join('').trim()
      if (text) return text
      if (refusal) throw new AiTextError('OpenAI would not write anything for that.', 422)
      if (parsed.data.status === 'incomplete') {
        throw new AiTextError('OpenAI ran out of room before it finished. Try again, or choose a different writing model.', 422)
      }
      throw new AiTextError('OpenAI wrote nothing at all. Try again in a moment.', 422)
    }
    case 'anthropic': {
      const parsed = AnthropicBody.safeParse(json)
      if (!parsed.success) throw unreadable()
      const text = parsed.data.content
        .filter((part) => part.type === 'text')
        .map((part) => part.text ?? '')
        .join('')
        .trim()
      if (text) return text
      if (parsed.data.stop_reason === 'refusal') throw new AiTextError('Anthropic would not write anything for that.', 422)
      throw new AiTextError('Anthropic wrote nothing at all. Try again in a moment.', 422)
    }
  }
}

// --- Failures --------------------------------------------------------------

/** What each provider's error body calls its message. All three nest it under
 *  `error`, which is the only thing they have in common. */
const ErrorBody = z.object({
  error: z.object({ message: z.string().optional() }).passthrough().optional(),
}).passthrough()

export function errorMessageOf(json: unknown): string | undefined {
  const parsed = ErrorBody.safeParse(json)
  return parsed.success ? parsed.data.error?.message : undefined
}

/** Plain English for the handful of failures an owner can actually do something
 *  about. Same list for all three providers, worded for words. */
export function describeHttpFailure(
  provider: TextProvider,
  httpStatus: number,
  message: string | undefined,
  retryAfter: number | null,
): AiTextError {
  const name = PROVIDER_NAMES[provider]
  if (httpStatus === 400 && message) return new AiTextError(`${name} would not accept that request: ${message}`, 400)
  if (httpStatus === 401 || httpStatus === 403) {
    return new AiTextError(`${name} refused that API key. Check it on the AI settings tab.`, 401)
  }
  if (httpStatus === 404) {
    return new AiTextError(`${name} does not know that writing model. Pick one from the list on the AI settings tab.`, 404)
  }
  if (httpStatus === 429) return new AiTextError(`${name} is rate limiting this key at the moment.`, 429, retryAfter)
  if (httpStatus === 503 || httpStatus === 529) {
    // Not the key, not the request, not the site: that particular model has
    // more people asking than it can answer. Newly named models do this for
    // weeks, which is worth saying, because the fix is to pick another one.
    return new AiTextError(
      `That writing model is too busy at ${name} just now. Try again in a moment, or choose a different one on the AI settings tab.`,
      503,
    )
  }
  return new AiTextError(message ? `${name} said: ${message}` : `${name} returned an error (${httpStatus}).`)
}
