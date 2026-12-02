import { describe, expect, it } from 'vitest'
import { AiTextError } from '@/modules/ai/lib/text/errors'
import {
  describeHttpFailure,
  errorMessageOf,
  extractText,
  prepareRequest,
  type TextRequest,
} from '@/modules/ai/lib/text/providers'

const SCHEMA: TextRequest['output'] = {
  name: 'drafts',
  schema: {
    type: 'object',
    properties: { drafts: { type: 'array', items: { type: 'string' }, minItems: 2, maxItems: 2 } },
    required: ['drafts'],
    additionalProperties: false,
  },
}

const base = { apiKey: 'sk-test-1234567890', prompt: 'Write.', output: SCHEMA }

describe('prepareRequest', () => {
  it('asks Google for JSON with an upper-case schema, and puts the key in a header not the url', () => {
    const prepared = prepareRequest({ ...base, provider: 'google', model: 'gemini-3.5-flash', system: 'Be brief.', temperature: 0.9 })
    expect(prepared.url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent')
    expect(prepared.url).not.toContain('sk-test')
    expect(prepared.headers['x-goog-api-key']).toBe('sk-test-1234567890')
    const body = prepared.body as { generationConfig: Record<string, unknown>; systemInstruction: unknown }
    expect(body.generationConfig.responseMimeType).toBe('application/json')
    expect(body.generationConfig.temperature).toBe(0.9)
    expect(JSON.stringify(body.generationConfig.responseSchema)).toContain('"type":"ARRAY"')
    expect(JSON.stringify(body.generationConfig.responseSchema)).not.toContain('additionalProperties')
    expect(body.systemInstruction).toEqual({ parts: [{ text: 'Be brief.' }] })
  })

  it('asks OpenAI for a strict json_schema, stores nothing, and sends no temperature', () => {
    const prepared = prepareRequest({ ...base, provider: 'openai', model: 'gpt-6-luna', system: 'Be brief.', temperature: 0.9 })
    expect(prepared.url).toBe('https://api.openai.com/v1/responses')
    expect(prepared.headers.authorization).toBe('Bearer sk-test-1234567890')
    const body = prepared.body as Record<string, unknown>
    expect(body.model).toBe('gpt-6-luna')
    expect(body.instructions).toBe('Be brief.')
    expect(body.store).toBe(false)
    expect(body).not.toHaveProperty('temperature')
    const format = (body.text as { format: { type: string; strict: boolean; schema: Record<string, unknown> } }).format
    expect(format.type).toBe('json_schema')
    expect(format.strict).toBe(true)
    expect(JSON.stringify(format.schema)).toContain('"additionalProperties":false')
    // Strict mode rejects item-count limits.
    expect(JSON.stringify(format.schema)).not.toContain('minItems')
  })

  it('sends Anthropic the three headers, max_tokens, a system prompt carrying the shape, and one user turn', () => {
    const prepared = prepareRequest({ ...base, provider: 'anthropic', model: 'claude-sonnet-5-5', system: 'Be brief.' })
    expect(prepared.url).toBe('https://api.anthropic.com/v1/messages')
    expect(prepared.headers).toEqual({
      'x-api-key': 'sk-test-1234567890',
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    })
    const body = prepared.body as { model: string; max_tokens: number; system: string; messages: unknown[] }
    expect(body.model).toBe('claude-sonnet-5-5')
    expect(body.max_tokens).toBeGreaterThan(0)
    expect(body.system).toContain('Be brief.')
    expect(body.system).toContain('single JSON object')
    expect(body.messages).toEqual([{ role: 'user', content: 'Write.' }])
  })
})

describe('extractText', () => {
  it('reads Google, dropping thought parts', () => {
    const json = { candidates: [{ content: { parts: [{ text: 'musing', thought: true }, { text: '{"a":' }, { text: '1}' }] } }] }
    expect(extractText('google', json)).toBe('{"a":1}')
  })

  it('treats a Google block as a refusal with its own status', () => {
    expect.assertions(2)
    try {
      extractText('google', { promptFeedback: { blockReason: 'SAFETY' } })
    } catch (error) {
      expect(error).toBeInstanceOf(AiTextError)
      expect((error as AiTextError).status).toBe(422)
    }
  })

  it('reads OpenAI output_text from message items and ignores reasoning items', () => {
    const json = {
      output: [
        { type: 'reasoning', id: 'rs_1' },
        { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '{"a":1}' }] },
      ],
    }
    expect(extractText('openai', json)).toBe('{"a":1}')
  })

  it('says so when OpenAI ran out of room', () => {
    expect(() => extractText('openai', { status: 'incomplete', output: [] })).toThrow(/ran out of room/)
  })

  it('says so when OpenAI refuses', () => {
    expect(() => extractText('openai', { output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'no' }] }] }))
      .toThrow(/would not write/)
  })

  it('reads Anthropic text blocks only', () => {
    const json = { content: [{ type: 'thinking', thinking: 'hm' }, { type: 'text', text: '{"a":' }, { type: 'text', text: '1}' }] }
    expect(extractText('anthropic', json)).toBe('{"a":1}')
  })

  it('says so when Anthropic wrote nothing', () => {
    expect(() => extractText('anthropic', { content: [] })).toThrow(/wrote nothing/)
    expect(() => extractText('anthropic', { content: [], stop_reason: 'refusal' })).toThrow(/would not write/)
  })

  it('rejects a body that is not a response at all', () => {
    expect(() => extractText('google', 'nope')).toThrow(/could not read/)
    expect(() => extractText('anthropic', null)).toThrow(/could not read/)
  })
})

describe('describeHttpFailure', () => {
  it('names the provider and points at the settings tab for a refused key', () => {
    const error = describeHttpFailure('openai', 401, undefined, null)
    expect(error.message).toContain('OpenAI refused that API key')
    expect(error.status).toBe(401)
  })

  it('carries Retry-After on a 429', () => {
    const error = describeHttpFailure('anthropic', 429, undefined, 12)
    expect(error.status).toBe(429)
    expect(error.retryAfterSeconds).toBe(12)
  })

  it('treats Anthropic 529 (overloaded) like a busy model', () => {
    const error = describeHttpFailure('anthropic', 529, undefined, null)
    expect(error.status).toBe(503)
    expect(error.message).toContain('too busy')
  })

  it('passes the provider\'s own wording on a 400', () => {
    expect(describeHttpFailure('google', 400, 'bad schema', null).message).toContain('bad schema')
  })
})

describe('errorMessageOf', () => {
  it('finds the message in all three providers\' error bodies', () => {
    expect(errorMessageOf({ error: { message: 'google says' } })).toBe('google says')
    expect(errorMessageOf({ error: { message: 'openai says', code: 'x' } })).toBe('openai says')
    expect(errorMessageOf({ type: 'error', error: { type: 'overloaded_error', message: 'anthropic says' } })).toBe('anthropic says')
    expect(errorMessageOf('garbage')).toBeUndefined()
  })
})
