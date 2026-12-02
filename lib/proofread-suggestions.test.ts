import { describe, expect, it } from 'vitest'
import { MAX_SUGGESTIONS } from '@/modules/ai/lib/proofread-prompt'
import { filterSuggestions } from '@/modules/ai/lib/proofread-suggestions'

const TEXT = 'Hello Sam, thankyou for your order. We will dispatch it recieved on Monday.'

describe('filterSuggestions', () => {
  it('keeps a good suggestion', () => {
    expect(filterSuggestions({ suggestions: [{ original: 'thankyou', replacement: 'thank you', reason: 'Spelling' }] }, TEXT))
      .toEqual([{ original: 'thankyou', replacement: 'thank you', reason: 'Spelling' }])
  })

  it('drops one whose original is not in the text', () => {
    expect(filterSuggestions({ suggestions: [{ original: 'Thank you', replacement: 'Thanks', reason: '' }] }, TEXT)).toEqual([])
  })

  it('is exact about it: a different case is not a match', () => {
    expect(filterSuggestions({ suggestions: [{ original: 'hello sam', replacement: 'Hello Sam', reason: '' }] }, TEXT)).toEqual([])
  })

  it('drops one that changes nothing, or has nothing to change', () => {
    expect(filterSuggestions({ suggestions: [
      { original: 'order', replacement: 'order', reason: '' },
      { original: '  ', replacement: 'x', reason: '' },
      { original: '', replacement: 'x', reason: '' },
    ] }, TEXT)).toEqual([])
  })

  it('removes duplicates but keeps two different fixes for the same words', () => {
    const result = filterSuggestions({ suggestions: [
      { original: 'recieved', replacement: 'received', reason: 'Spelling' },
      { original: 'recieved', replacement: 'received', reason: 'Spelling again' },
      { original: 'recieved', replacement: 'delivered', reason: 'Other' },
    ] }, TEXT)
    expect(result).toHaveLength(2)
  })

  it('drops a malformed item without losing the others, and defaults a missing reason', () => {
    const result = filterSuggestions({ suggestions: [
      { original: 5, replacement: 'x' },
      { original: 'recieved', replacement: 'received' },
    ] }, TEXT)
    expect(result).toEqual([{ original: 'recieved', replacement: 'received', reason: '' }])
  })

  it('accepts a bare array from a model that ignored the shape', () => {
    expect(filterSuggestions([{ original: 'recieved', replacement: 'received', reason: 'Spelling' }], TEXT)).toHaveLength(1)
  })

  it('throws when it is neither', () => {
    expect(() => filterSuggestions({ nothing: true }, TEXT)).toThrow(/could not read/)
    expect(() => filterSuggestions('hello', TEXT)).toThrow(/could not read/)
  })

  it('caps the list', () => {
    const words = Array.from({ length: MAX_SUGGESTIONS + 20 }, (_, i) => `word${i}`)
    const result = filterSuggestions(
      { suggestions: words.map((w) => ({ original: w, replacement: `${w}!`, reason: '' })) },
      words.join(' '),
    )
    expect(result).toHaveLength(MAX_SUGGESTIONS)
  })
})
