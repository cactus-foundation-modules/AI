import { describe, expect, it } from 'vitest'
import { MAX_SUGGESTIONS } from '@/modules/ai/lib/proofread-prompt'
import { filterSuggestions, findForgiving, saidMissingAttachment } from '@/modules/ai/lib/proofread-suggestions'

const TEXT = 'Hello Sam, thankyou for your order. We will dispatch it recieved on Monday.'

describe('filterSuggestions', () => {
  it('keeps a good suggestion', () => {
    expect(filterSuggestions({ suggestions: [{ original: 'thankyou', replacement: 'thank you', reason: 'Spelling' }] }, TEXT))
      .toEqual([{ original: 'thankyou', replacement: 'thank you', reason: 'Spelling', field: 'body' }])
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
    expect(result).toEqual([{ original: 'recieved', replacement: 'received', reason: '', field: 'body' }])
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

  it('keeps one whose quotation has curly quotes or odd spaces, with the exact original', () => {
    const text = 'We don\u2019t  send\u00A0it\nuntil  Monday, recieved.'
    const result = filterSuggestions({ suggestions: [
      { original: "don't send it until Monday", replacement: 'x', reason: '' },
    ] }, text)
    expect(result).toHaveLength(1)
    expect(result[0]!.original).toBe('don\u2019t  send\u00A0it\nuntil  Monday')
    expect(text.includes(result[0]!.original)).toBe(true)
  })

  it('still drops one that is not there even when forgiven', () => {
    expect(filterSuggestions({ suggestions: [{ original: 'goodbye', replacement: 'bye', reason: '' }] }, TEXT)).toEqual([])
  })

  it('checks subject suggestions against the subject, and only when it was sent', () => {
    const json = { suggestions: [
      { original: 'ordr', replacement: 'order', reason: 'Spelling', field: 'subject' },
      { original: 'thankyou', replacement: 'thank you', reason: 'Spelling', field: 'body' },
      { original: 'ordr', replacement: 'order', reason: 'Spelling', field: 'body' },
    ] }
    const withSubject = filterSuggestions(json, TEXT, 'Your ordr')
    expect(withSubject.map((s) => s.field)).toEqual(['subject', 'body'])
    expect(filterSuggestions(json, TEXT, null).map((s) => s.field)).toEqual(['body'])
  })

  it('treats a missing or odd field as the body', () => {
    expect(filterSuggestions({ suggestions: [{ original: 'recieved', replacement: 'received', field: 'footer' }] }, TEXT)[0]!.field).toBe('body')
  })
})

describe('findForgiving', () => {
  it('returns the original untouched when it is exact', () => {
    expect(findForgiving('a b', 'a b')).toBe('a b')
  })
  it('maps a normalised hit back to the text', () => {
    expect(findForgiving('it\u2019s  here', "it's here")).toBe('it\u2019s  here')
  })
  it('returns null for nothing', () => {
    expect(findForgiving('abc', 'xyz')).toBeNull()
    expect(findForgiving('abc', '   ')).toBeNull()
  })
})

describe('saidMissingAttachment', () => {
  it('is true only for a literal true', () => {
    expect(saidMissingAttachment({ suggestions: [], missing_attachment: true })).toBe(true)
    expect(saidMissingAttachment({ missing_attachment: 'true' })).toBe(false)
    expect(saidMissingAttachment({ suggestions: [] })).toBe(false)
    expect(saidMissingAttachment([])).toBe(false)
    expect(saidMissingAttachment(null)).toBe(false)
  })
})
