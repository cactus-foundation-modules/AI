import { describe, expect, it } from 'vitest'
import { buildKeyStatus, keyHint, type AiKeyEntry } from '@/modules/ai/lib/key-hint'

const entry = (over: Partial<AiKeyEntry>): AiKeyEntry => ({ id: 'a', label: '', apiKey: 'sk-abcdefgh1234', fromEnv: false, ...over })

describe('keyHint', () => {
  it('shows the last four characters', () => {
    expect(keyHint('sk-abcdefgh1234')).toBe('…1234')
  })

  it('shows nothing for no key or a key too short to be safe', () => {
    expect(keyHint(null)).toBeNull()
    expect(keyHint('abc')).toBeNull()
  })
})

describe('buildKeyStatus', () => {
  it('is unconfigured with no keys', () => {
    expect(buildKeyStatus([])).toEqual({ configured: false, fromEnv: false, hint: null, count: 0 })
  })

  it('describes the primary, and counts the rest', () => {
    const status = buildKeyStatus([entry({ id: 'x', apiKey: 'sk-primary-aaaa1111' }), entry({ id: 'y', apiKey: 'sk-spare-bbbb2222' })])
    expect(status).toEqual({ configured: true, fromEnv: false, hint: '…1111', count: 2 })
  })

  it('reports an env key as such', () => {
    expect(buildKeyStatus([entry({ id: 'env', fromEnv: true })]).fromEnv).toBe(true)
  })

  it('does not count a key this install cannot decrypt, and skips it as primary', () => {
    const status = buildKeyStatus([entry({ id: 'x', apiKey: null }), entry({ id: 'y', apiKey: 'sk-readable-zzzz9999' })])
    expect(status.count).toBe(1)
    expect(status.hint).toBe('…9999')
  })
})
