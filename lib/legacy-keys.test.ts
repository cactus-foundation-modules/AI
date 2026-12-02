import { describe, expect, it } from 'vitest'
import { LEGACY_SOURCES, buildLegacySelect, planLegacyImport, type LegacyRow } from '@/modules/ai/lib/legacy-keys'

describe('buildLegacySelect', () => {
  it('reads a singleton by its id', () => {
    const sql = buildLegacySelect({ provider: 'google', table: 'gas_settings', column: 'api_key_encrypted', kind: 'singleton' })
    expect(sql).toContain('FROM "gas_settings" WHERE "id" = \'singleton\'')
    expect(sql).toContain('"api_key_encrypted"::text AS "ciphertext"')
  })

  it('reads many rows in their own order, keeping the id and label', () => {
    const sql = buildLegacySelect({ provider: 'elevenlabs', table: 'acall_fallback_keys', column: 'api_key_encrypted', kind: 'rows' })
    expect(sql).toContain('"id"::text AS "id"')
    expect(sql).toContain('"label"')
    expect(sql).toContain('ORDER BY "position", "created_at", "id"')
  })

  it('refuses an identifier that is not one', () => {
    expect(() => buildLegacySelect({ provider: 'google', table: 'x"; DROP TABLE y; --', column: 'c', kind: 'singleton' })).toThrow()
    expect(() => buildLegacySelect({ provider: 'google', table: 't', column: 'c d', kind: 'rows' })).toThrow()
  })

  it('every declared source builds', () => {
    for (const source of LEGACY_SOURCES) expect(() => buildLegacySelect(source)).not.toThrow()
  })
})

const row = (id: string | null, ciphertext: string | null, label = ''): LegacyRow => ({ id, label, ciphertext })

describe('planLegacyImport', () => {
  it('takes the first usable key for a single-key provider, in source order', () => {
    expect(planLegacyImport('openai', [row(null, null), row(null, '  '), row(null, 'phone'), row(null, 'chat')]))
      .toEqual([{ id: null, label: '', ciphertext: 'phone', position: 0 }])
  })

  it('plans nothing when there is nothing', () => {
    expect(planLegacyImport('google', [row(null, null)])).toEqual([])
  })

  it('puts the ElevenLabs main key at 0 and keeps each fallback\'s id at 1, 2...', () => {
    expect(planLegacyImport('elevenlabs', [row(null, 'main'), row('fb-1', 'one', 'Alice'), row('fb-2', 'two', 'Bob')])).toEqual([
      { id: null, label: '', ciphertext: 'main', position: 0 },
      { id: 'fb-1', label: 'Alice', ciphertext: 'one', position: 1 },
      { id: 'fb-2', label: 'Bob', ciphertext: 'two', position: 2 },
    ])
  })

  it('still numbers fallbacks from 1 when the main key came from an env var', () => {
    expect(planLegacyImport('elevenlabs', [row(null, null), row('fb-1', 'one')])).toEqual([
      { id: 'fb-1', label: '', ciphertext: 'one', position: 1 },
    ])
  })

  it('skips a fallback with no key and does not leave a gap', () => {
    const planned = planLegacyImport('elevenlabs', [row('fb-1', null), row('fb-2', 'two')])
    expect(planned).toEqual([{ id: 'fb-2', label: '', ciphertext: 'two', position: 1 }])
  })
})
