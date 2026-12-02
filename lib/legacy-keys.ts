import { prisma } from '@/lib/db/prisma'
import { tryDecryptSecret } from '@/lib/crypto/secrets'
import type { AiProvider } from '@/modules/ai/lib/key-hint'

// ---------------------------------------------------------------------------
// Keys the older AI modules already hold.
//
// Before this module existed each of them kept its own: Google AI Studio's
// `gas_settings`, the phone assistant's `acall_settings` and
// `acall_fallback_keys`, the live chat assistant's `aichat_settings`. The
// migration copies them across once (migrations/001_initial.sql); this file is
// the same copy done at runtime, for the install where the migration ran BEFORE
// a key was pasted into the old module, or where a restored backup brought the
// old tables back after it had run.
//
// It only ever READS the other modules' tables. They are their data, they may
// well not be installed, and nothing here may fail because they are not -
// hence every query below is guarded by a look at information_schema first.
// The ciphertext is copied as it stands: it is under the site-wide
// ENCRYPTION_KEY, which is the same for all of them.
// ---------------------------------------------------------------------------

export type LegacySource = {
  provider: AiProvider
  table: string
  column: string
  /** 'singleton': one row with id 'singleton'. 'rows': many, each with its own
   *  id, label and position, whose ids must be kept. */
  kind: 'singleton' | 'rows'
}

/** In order of preference: for OpenAI the phone assistant's key wins over the
 *  chat assistant's, and for ElevenLabs the main key comes before the
 *  fallbacks. */
export const LEGACY_SOURCES: readonly LegacySource[] = [
  { provider: 'google', table: 'gas_settings', column: 'api_key_encrypted', kind: 'singleton' },
  { provider: 'elevenlabs', table: 'acall_settings', column: 'api_key_encrypted', kind: 'singleton' },
  { provider: 'elevenlabs', table: 'acall_fallback_keys', column: 'api_key_encrypted', kind: 'rows' },
  { provider: 'openai', table: 'acall_settings', column: 'openai_api_key_encrypted', kind: 'singleton' },
  { provider: 'openai', table: 'aichat_settings', column: 'openai_api_key_encrypted', kind: 'singleton' },
]

export type LegacyRow = { id: string | null; label: string; ciphertext: string | null }

export type PlannedKey = { id: string | null; label: string; ciphertext: string; position: number }

const IDENTIFIER = /^[a-z_][a-z0-9_]*$/

/**
 * The SELECT that reads one legacy source, as a string.
 *
 * Identifiers cannot be bound parameters, so they are interpolated - and
 * therefore checked. They only ever come from {@link LEGACY_SOURCES}, a constant
 * in this file, but a check costs one line and makes the claim true rather than
 * assumed.
 */
export function buildLegacySelect(source: LegacySource): string {
  if (!IDENTIFIER.test(source.table) || !IDENTIFIER.test(source.column)) {
    throw new Error(`Unsafe legacy key source: ${source.table}.${source.column}`)
  }
  const table = `"${source.table}"`
  const column = `"${source.column}"`
  if (source.kind === 'singleton') {
    return `SELECT NULL::text AS "id", ''::text AS "label", ${column}::text AS "ciphertext" FROM ${table} WHERE "id" = 'singleton' LIMIT 1`
  }
  return `SELECT "id"::text AS "id", COALESCE("label", '')::text AS "label", ${column}::text AS "ciphertext" FROM ${table} ORDER BY "position", "created_at", "id"`
}

/**
 * What to insert for one provider, given what its legacy sources held (in
 * {@link LEGACY_SOURCES} order, each source's rows in their own order).
 *
 * Pure. A provider with one key takes the first usable one. ElevenLabs takes
 * the main key (a row with no id) at position 0 and every fallback after it,
 * keeping the fallback's own id, at 1, 2, 3...
 */
export function planLegacyImport(provider: AiProvider, found: LegacyRow[]): PlannedKey[] {
  const usable = found.filter((row): row is LegacyRow & { ciphertext: string } => !!row.ciphertext && row.ciphertext.trim() !== '')
  if (provider !== 'elevenlabs') {
    const first = usable[0]
    return first ? [{ id: null, label: '', ciphertext: first.ciphertext, position: 0 }] : []
  }
  const main = usable.find((row) => row.id === null)
  const fallbacks = usable.filter((row) => row.id !== null)
  const planned: PlannedKey[] = []
  if (main) planned.push({ id: null, label: '', ciphertext: main.ciphertext, position: 0 })
  fallbacks.forEach((row, index) => {
    planned.push({ id: row.id, label: row.label, ciphertext: row.ciphertext, position: index + 1 })
  })
  return planned
}

async function columnExists(table: string, column: string): Promise<boolean> {
  const rows = await prisma.$queryRaw<{ found: number }[]>`
    SELECT 1 AS "found"
      FROM information_schema.columns
     WHERE "table_schema" = 'public' AND "table_name" = ${table} AND "column_name" = ${column}
     LIMIT 1
  `
  return rows.length > 0
}

async function readSource(source: LegacySource): Promise<LegacyRow[]> {
  if (!await columnExists(source.table, source.column)) return []
  // buildLegacySelect has checked both identifiers; see its comment.
  return prisma.$queryRawUnsafe<LegacyRow[]>(buildLegacySelect(source))
}

// A site that has none of the old modules would otherwise ask
// information_schema four questions every time anything reads a key. Once a
// minute is as fresh as this needs to be.
const RETRY_AFTER_MS = 60_000
const lastLooked = new Map<AiProvider, number>()

/**
 * Looks in the older modules for this provider's key(s) and, if there are any,
 * saves them to `ai_keys`. Returns whether anything was saved. Never throws:
 * any failure at all - a missing table, a locked row, a database that is down -
 * is "nothing to import", because the caller is a key lookup that must answer.
 */
export async function importLegacyKeys(provider: AiProvider): Promise<boolean> {
  const last = lastLooked.get(provider)
  if (last !== undefined && Date.now() - last < RETRY_AFTER_MS) return false
  lastLooked.set(provider, Date.now())

  try {
    // Removed by hand in the AI settings at some point: the older module's copy
    // is exactly what the owner meant to get rid of.
    const settled = await prisma.$queryRaw<{ provider: string }[]>`
      SELECT "provider" FROM "ai_legacy_settled" WHERE "provider" = ${provider} LIMIT 1
    `
    if (settled.length > 0) return false

    const found: LegacyRow[] = []
    for (const source of LEGACY_SOURCES.filter((s) => s.provider === provider)) {
      found.push(...await readSource(source))
    }

    // Undecryptable ciphertext (a restored backup from another install) is no
    // use to anybody, and copying it would only make the settings screen claim
    // there was a key.
    const planned = planLegacyImport(provider, found.filter((row) => tryDecryptSecret(row.ciphertext) !== null))
    if (planned.length === 0) return false

    let saved = false
    for (const key of planned) {
      const inserted = key.id
        ? await prisma.$executeRaw`
            INSERT INTO "ai_keys" ("id", "provider", "label", "api_key_encrypted", "position")
            VALUES (${key.id}, ${provider}, ${key.label}, ${key.ciphertext}, ${key.position})
            ON CONFLICT ("id") DO NOTHING`
        : await prisma.$executeRaw`
            INSERT INTO "ai_keys" ("provider", "label", "api_key_encrypted", "position")
            VALUES (${provider}, ${key.label}, ${key.ciphertext}, ${key.position})
            ON CONFLICT DO NOTHING`
      if (inserted > 0) saved = true
    }
    return saved
  } catch (error) {
    console.error('[ai] could not look for keys held by the older modules', error)
    return false
  }
}
