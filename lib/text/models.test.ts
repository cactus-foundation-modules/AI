import { describe, expect, it } from 'vitest'
import { isOpenAiWritingModel, splitAnthropicModels, splitOpenAiModels } from '@/modules/ai/lib/text/models'

describe('isOpenAiWritingModel', () => {
  it('keeps chat-capable models', () => {
    for (const id of ['gpt-6-luna', 'gpt-5.2', 'o4-mini', 'chatgpt-4o-latest']) expect(isOpenAiWritingModel(id)).toBe(true)
  })

  it('drops embeddings, speech, pictures, moderation and anything not a GPT', () => {
    for (const id of [
      'text-embedding-3-large', 'whisper-1', 'tts-1', 'dall-e-3', 'gpt-image-1', 'gpt-4o-audio-preview',
      'gpt-4o-realtime-preview', 'gpt-4o-transcribe', 'omni-moderation-latest', 'gpt-4o-search-preview',
      'gpt-3.5-turbo-instruct', 'davinci-002',
    ]) expect(isOpenAiWritingModel(id)).toBe(false)
  })
})

describe('splitOpenAiModels', () => {
  it('sorts newest first and ties alphabetically', () => {
    const list = splitOpenAiModels([
      { id: 'gpt-old', created: 1 },
      { id: 'whisper-1', created: 9 },
      { id: 'gpt-b', created: 5 },
      { id: 'gpt-a', created: 5 },
    ])
    expect(list.map((m) => m.id)).toEqual(['gpt-a', 'gpt-b', 'gpt-old'])
  })
})

describe('splitAnthropicModels', () => {
  it('keeps the order given and prefers the display name', () => {
    expect(splitAnthropicModels([{ id: 'claude-sonnet-5-5', display_name: 'Claude Sonnet 5.5' }, { id: 'claude-x' }])).toEqual([
      { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5' },
      { id: 'claude-x', label: 'claude-x' },
    ])
  })
})
