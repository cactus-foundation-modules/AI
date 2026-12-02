import { prisma } from '@/lib/db/prisma'
import { encryptSecret } from '@/lib/crypto/secrets'
import type { AiProvider } from '@/modules/ai/lib/key-hint'
import { envKey } from '@/modules/ai/lib/keys'

// ---------------------------------------------------------------------------
// Writing keys: the admin side of lib/keys.ts.
//
// Kept apart from it on purpose. lib/keys.ts is the read contract other modules
// import and must stay small and stable; this is the settings screen's business
// and nothing else should ever call it.
// ---------------------------------------------------------------------------

/** Fallbacks after the primary, ElevenLabs only. */
export const MAX_ELEVENLABS_FALLBACKS = 5

export class KeyStoreError extends Error {
  readonly status: number
  constructor(message: string, status = 400) {
    super(message)
    this.name = 'KeyStoreError'
    this.status = status
  }
}

/** One saved key, as the settings screen may see it: never the key. */
export type SavedKeyRow = { id: string; provider: AiProvider; label: string; position: number }

export async function listSavedKeyRows(): Promise<SavedKeyRow[]> {
  return prisma.$queryRaw<SavedKeyRow[]>`
    SELECT "id", "provider", "label", "position"
      FROM "ai_keys"
     ORDER BY "provider", "position" ASC, "created_at" ASC, "id" ASC
  `
}

/** Close the gaps after a removal or a move, so positions are 0, 1, 2... */
async function renumber(provider: AiProvider): Promise<void> {
  await prisma.$executeRaw`
    UPDATE "ai_keys" AS k
       SET "position" = ranked."rank"
      FROM (
        SELECT "id", (ROW_NUMBER() OVER (ORDER BY "position", "created_at", "id") - 1)::int AS "rank"
          FROM "ai_keys" WHERE "provider" = ${provider}
      ) AS ranked
     WHERE k."id" = ranked."id" AND k."position" <> ranked."rank"
  `
}

/** Save (or replace) the one key a single-key provider holds. */
export async function setSingleKey(provider: Exclude<AiProvider, 'elevenlabs'>, apiKey: string): Promise<void> {
  const encrypted = encryptSecret(apiKey.trim())
  const updated = await prisma.$executeRaw`
    UPDATE "ai_keys" SET "api_key_encrypted" = ${encrypted}, "updated_at" = CURRENT_TIMESTAMP
     WHERE "provider" = ${provider}
  `
  if (updated > 0) return
  await prisma.$executeRaw`
    INSERT INTO "ai_keys" ("provider", "api_key_encrypted", "position")
    VALUES (${provider}, ${encrypted}, 0)
    ON CONFLICT ("provider") WHERE "provider" <> 'elevenlabs'
    DO UPDATE SET "api_key_encrypted" = EXCLUDED."api_key_encrypted", "updated_at" = CURRENT_TIMESTAMP
  `
}

/** Take away every saved key a provider has. An env var is untouched. */
export async function clearKeys(provider: AiProvider): Promise<void> {
  await prisma.$executeRaw`DELETE FROM "ai_keys" WHERE "provider" = ${provider}`
  await markLegacySettled(provider)
}

/** The owner has removed a key by hand, so the older modules' copies of this
 *  provider's key must never be brought back by the runtime safety net. */
async function markLegacySettled(provider: AiProvider): Promise<void> {
  await prisma.$executeRaw`
    INSERT INTO "ai_legacy_settled" ("provider") VALUES (${provider}) ON CONFLICT ("provider") DO NOTHING
  `
}

/**
 * Replace the ElevenLabs PRIMARY: the saved key at the lowest position, or a new
 * one if there is none. The fallbacks are left exactly as they are.
 */
export async function setElevenLabsPrimary(apiKey: string): Promise<void> {
  const encrypted = encryptSecret(apiKey.trim())
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "ai_keys" WHERE "provider" = 'elevenlabs'
     ORDER BY "position" ASC, "created_at" ASC, "id" ASC LIMIT 1
  `
  const first = rows[0]
  if (first) {
    await prisma.$executeRaw`
      UPDATE "ai_keys" SET "api_key_encrypted" = ${encrypted}, "updated_at" = CURRENT_TIMESTAMP WHERE "id" = ${first.id}
    `
    return
  }
  await prisma.$executeRaw`
    INSERT INTO "ai_keys" ("provider", "api_key_encrypted", "position") VALUES ('elevenlabs', ${encrypted}, 0)
  `
}

/** Add an ElevenLabs key to the end of the list. */
export async function addElevenLabsKey(label: string, apiKey: string): Promise<void> {
  const rows = await prisma.$queryRaw<{ count: number }[]>`
    SELECT COUNT(*)::int AS "count" FROM "ai_keys" WHERE "provider" = 'elevenlabs'
  `
  const count = rows[0]?.count ?? 0
  // With an env var as the primary every saved key is a fallback; without one,
  // the first saved key is the primary and only the rest are.
  const limit = MAX_ELEVENLABS_FALLBACKS + (envKey('elevenlabs') ? 0 : 1)
  if (count >= limit) {
    throw new KeyStoreError(`That is as many ElevenLabs keys as this can hold: a main one and ${MAX_ELEVENLABS_FALLBACKS} spares.`)
  }
  await prisma.$executeRaw`
    INSERT INTO "ai_keys" ("provider", "label", "api_key_encrypted", "position")
    VALUES ('elevenlabs', ${label.trim()}, ${encryptSecret(apiKey.trim())}, ${count})
  `
}

export async function renameKey(id: string, label: string): Promise<void> {
  await prisma.$executeRaw`UPDATE "ai_keys" SET "label" = ${label.trim()}, "updated_at" = CURRENT_TIMESTAMP WHERE "id" = ${id}`
}

/** Remove one saved key by id. Only ElevenLabs lists more than one. */
export async function removeKey(id: string): Promise<void> {
  const rows = await prisma.$queryRaw<{ provider: AiProvider }[]>`
    DELETE FROM "ai_keys" WHERE "id" = ${id} RETURNING "provider"
  `
  const provider = rows[0]?.provider
  if (provider) {
    await renumber(provider)
    await markLegacySettled(provider)
  }
}

/** Swap an ElevenLabs key with its neighbour. */
export async function moveKey(id: string, direction: 'up' | 'down'): Promise<void> {
  const rows = await prisma.$queryRaw<{ id: string; provider: AiProvider }[]>`
    SELECT "id", "provider" FROM "ai_keys"
     WHERE "provider" = (SELECT "provider" FROM "ai_keys" WHERE "id" = ${id})
     ORDER BY "position" ASC, "created_at" ASC, "id" ASC
  `
  const index = rows.findIndex((row) => row.id === id)
  const swapWith = direction === 'up' ? index - 1 : index + 1
  const self = rows[index]
  const other = rows[swapWith]
  if (index === -1 || !self || !other) return

  // Written out as the new order rather than as a swap of two numbers, so a
  // table whose positions had drifted still ends up in the order on screen.
  const order = rows.map((row) => row.id)
  order[index] = other.id
  order[swapWith] = self.id
  for (let position = 0; position < order.length; position += 1) {
    const rowId = order[position]
    if (rowId) await prisma.$executeRaw`UPDATE "ai_keys" SET "position" = ${position} WHERE "id" = ${rowId}`
  }
}
