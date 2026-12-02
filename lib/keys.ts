import { prisma } from '@/lib/db/prisma'
import { tryDecryptSecret } from '@/lib/crypto/secrets'
import { importLegacyKeys } from '@/modules/ai/lib/legacy-keys'
import {
  AI_PROVIDERS,
  buildKeyStatus,
  type AiKeyEntry,
  type AiKeyStatus,
  type AiProvider,
} from '@/modules/ai/lib/key-hint'

// ---------------------------------------------------------------------------
// THE contract other modules read AI keys through.
//
// SERVER ONLY. This returns decrypted keys, so it must never be imported from a
// client component or a file a client component imports. Other modules import
// it as '@/modules/ai/lib/keys'; nothing else in this module is a promise.
//
// Resolved env-first, the rule every AI module settled on: an environment
// variable wins over whatever is saved, so rotating it can never be shadowed by
// a stale row, and a pre-provisioned install never has to open the settings
// screen at all.
// ---------------------------------------------------------------------------

export { AI_PROVIDERS }
export type { AiKeyEntry, AiKeyStatus, AiProvider }

/** Where the keys are managed, relative to the admin root. The admin root is a
 *  per-site secret (`/<adminPath>`), so a link is `/${adminPath}${AI_SETTINGS_HREF}`.
 *  Inside the admin itself, `?tab=ai` on the config page is the same place. */
export const AI_SETTINGS_HREF = '/config?tab=ai'

/** The full link, for a caller that knows this site's admin path. */
export function aiSettingsUrl(adminPath: string): string {
  return `/${adminPath.replace(/^\/+|\/+$/g, '')}${AI_SETTINGS_HREF}`
}

export const ENV_VARS: Record<AiProvider, string> = {
  google: 'GOOGLE_AI_STUDIO_API_KEY',
  openai: 'OPENAI_API_KEY',
  anthropic: 'ANTHROPIC_API_KEY',
  elevenlabs: 'ELEVENLABS_API_KEY',
}

export function envKey(provider: AiProvider): string | null {
  const value = process.env[ENV_VARS[provider]]?.trim()
  return value ? value : null
}

type KeyRow = { id: string; label: string; api_key_encrypted: string }

async function loadRows(provider: AiProvider): Promise<KeyRow[]> {
  return prisma.$queryRaw<KeyRow[]>`
    SELECT "id", "label", "api_key_encrypted"
      FROM "ai_keys"
     WHERE "provider" = ${provider}
     ORDER BY "position" ASC, "created_at" ASC, "id" ASC
  `
}

/**
 * Every key for a provider, primary first.
 *
 * An env var, where set, is the primary and has the id 'env'. Google, OpenAI and
 * Anthropic hold one key, so a saved one is shadowed by the env var and left out.
 * ElevenLabs holds a primary and fallbacks in order, and a saved key that is
 * not the env var's own follows it as a fallback - credit runs out per account,
 * and the account the owner pasted in first is still a useful second try.
 *
 * `apiKey` is null for a saved key this install cannot decrypt (a restored
 * backup routinely carries ciphertext written under another install's key); it
 * is kept in the list so the settings screen can show that something is there.
 */
export async function listAiKeys(provider: AiProvider): Promise<AiKeyEntry[]> {
  const env = envKey(provider)
  let rows = await loadRows(provider)

  // The safety net: nothing saved and nothing in the environment, so look for
  // a key one of the older AI modules is still holding. Costs nothing once it
  // has found something, and a minute's pause between looks when it has not.
  if (rows.length === 0 && !env && await importLegacyKeys(provider)) rows = await loadRows(provider)

  const entries: AiKeyEntry[] = []
  if (env) entries.push({ id: 'env', label: '', apiKey: env, fromEnv: true })

  const saved = provider === 'elevenlabs' || !env ? rows : []
  for (const row of saved) {
    const apiKey = tryDecryptSecret(row.api_key_encrypted)
    if (apiKey !== null && apiKey === env) continue
    entries.push({ id: row.id, label: row.label, apiKey, fromEnv: false })
  }
  return entries
}

/** Primary key for a provider: env var first, then the lowest-position saved row. */
export async function getAiKey(provider: AiProvider): Promise<string | null> {
  const entries = await listAiKeys(provider)
  return entries.find((entry) => entry.apiKey)?.apiKey ?? null
}

/** What may be said about each provider's keys without saying the keys. */
export async function getAiKeyStatus(): Promise<Record<AiProvider, AiKeyStatus>> {
  const lists = await Promise.all(AI_PROVIDERS.map((provider) => listAiKeys(provider)))
  const status = {} as Record<AiProvider, AiKeyStatus>
  AI_PROVIDERS.forEach((provider, index) => {
    status[provider] = buildKeyStatus(lists[index] ?? [])
  })
  return status
}
