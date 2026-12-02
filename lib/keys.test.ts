import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  rows: [] as Array<{ id: string; label: string; api_key_encrypted: string }>,
  legacyImports: 0,
  legacyResult: false,
}))

vi.mock('@/lib/db/prisma', () => ({
  prisma: { $queryRaw: vi.fn(async () => state.rows) },
}))
// "Decryption" is the identity with an 'enc:' prefix stripped; anything else is
// unreadable, as ciphertext from another install would be.
vi.mock('@/lib/crypto/secrets', () => ({
  tryDecryptSecret: (value: string | null | undefined) => (value?.startsWith('enc:') ? value.slice(4) : null),
}))
vi.mock('@/modules/ai/lib/legacy-keys', () => ({
  importLegacyKeys: vi.fn(async () => {
    state.legacyImports += 1
    return state.legacyResult
  }),
}))

import { AI_SETTINGS_HREF, aiSettingsUrl, getAiKey, getAiKeyStatus, listAiKeys } from '@/modules/ai/lib/keys'

const ENV = ['GOOGLE_AI_STUDIO_API_KEY', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'ELEVENLABS_API_KEY'] as const

beforeEach(() => {
  state.rows = []
  state.legacyImports = 0
  state.legacyResult = false
  for (const name of ENV) vi.stubEnv(name, '')
})
afterEach(() => vi.unstubAllEnvs())

describe('listAiKeys', () => {
  it('puts an env var first, with the id env, and leaves a saved single key out', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'sk-from-env-0000')
    state.rows = [{ id: 'r1', label: '', api_key_encrypted: 'enc:sk-saved-1111' }]
    expect(await listAiKeys('openai')).toEqual([{ id: 'env', label: '', apiKey: 'sk-from-env-0000', fromEnv: true }])
  })

  it('returns the saved key when there is no env var', async () => {
    state.rows = [{ id: 'r1', label: '', api_key_encrypted: 'enc:sk-saved-1111' }]
    expect(await getAiKey('google')).toBe('sk-saved-1111')
  })

  it('keeps ElevenLabs saved keys as fallbacks behind an env primary, in order, without duplicating it', async () => {
    vi.stubEnv('ELEVENLABS_API_KEY', 'el-env')
    state.rows = [
      { id: 'a', label: 'main', api_key_encrypted: 'enc:el-env' },
      { id: 'b', label: 'spare', api_key_encrypted: 'enc:el-spare' },
    ]
    const list = await listAiKeys('elevenlabs')
    expect(list.map((e) => e.id)).toEqual(['env', 'b'])
    expect(list[1]).toMatchObject({ label: 'spare', apiKey: 'el-spare', fromEnv: false })
  })

  it('keeps a key this install cannot decrypt in the list, with a null key', async () => {
    state.rows = [{ id: 'a', label: '', api_key_encrypted: 'garbage' }, { id: 'b', label: '', api_key_encrypted: 'enc:good-key-9999' }]
    const list = await listAiKeys('elevenlabs')
    expect(list.map((e) => e.apiKey)).toEqual([null, 'good-key-9999'])
    expect(await getAiKey('elevenlabs')).toBe('good-key-9999')
  })

  it('looks in the older modules only when nothing is saved and nothing is in the environment', async () => {
    await listAiKeys('google')
    expect(state.legacyImports).toBe(1)

    state.legacyImports = 0
    state.rows = [{ id: 'a', label: '', api_key_encrypted: 'enc:key-aaaa1111' }]
    await listAiKeys('google')
    vi.stubEnv('OPENAI_API_KEY', 'sk-env-123456')
    state.rows = []
    await listAiKeys('openai')
    expect(state.legacyImports).toBe(0)
  })

  it('re-reads after a successful import', async () => {
    state.legacyResult = true
    const { prisma } = await import('@/lib/db/prisma')
    const query = vi.mocked(prisma.$queryRaw)
    query.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: 'n', label: '', api_key_encrypted: 'enc:imported-key-1' }] as never)
    expect(await getAiKey('google')).toBe('imported-key-1')
  })
})

describe('getAiKeyStatus', () => {
  it('has an entry for every provider, with hints and no keys', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-abcdef1234')
    const status = await getAiKeyStatus()
    expect(Object.keys(status).sort()).toEqual(['anthropic', 'elevenlabs', 'google', 'openai'])
    expect(status.anthropic).toEqual({ configured: true, fromEnv: true, hint: '…1234', count: 1 })
    expect(status.google.configured).toBe(false)
    expect(JSON.stringify(status)).not.toContain('abcdef')
  })
})

describe('AI_SETTINGS_HREF', () => {
  it('points at this module\'s settings tab, and builds the full link from an admin path', () => {
    expect(AI_SETTINGS_HREF).toBe('/config?tab=ai')
    expect(aiSettingsUrl('hq')).toBe('/hq/config?tab=ai')
    expect(aiSettingsUrl('/secret-door/')).toBe('/secret-door/config?tab=ai')
  })
})
