// What the settings screen and other modules may be told about a key: that it
// exists, where it came from, and how it ends. Never the key.
//
// Pure and in its own file so it can be tested without a database, and so a
// client component could import it without dragging a Prisma client along (none
// does today; the server hands over the finished hint).

export type AiProvider = 'google' | 'openai' | 'anthropic' | 'elevenlabs'

export const AI_PROVIDERS: readonly AiProvider[] = ['google', 'openai', 'anthropic', 'elevenlabs']

export type AiKeyEntry = { id: string; label: string; apiKey: string | null; fromEnv: boolean }

export type AiKeyStatus = {
  configured: boolean
  fromEnv: boolean
  /** The last four characters, e.g. '…a1b2'. Null when there is no key, or it
   *  is too short for four characters to be a safe thing to show. */
  hint: string | null
  /** How many keys the provider has (ElevenLabs: primary plus fallbacks). */
  count: number
}

/** '…a1b2' for a key worth hinting at, null for one too short to be. */
export function keyHint(apiKey: string | null): string | null {
  if (!apiKey || apiKey.length < 8) return null
  return `…${apiKey.slice(-4)}`
}

/** One provider's status, from its keys as {@link AiKeyEntry} lists them. The
 *  hint and the "from env" flag describe the PRIMARY: the one in use. */
export function buildKeyStatus(entries: AiKeyEntry[]): AiKeyStatus {
  const primary = entries.find((entry) => entry.apiKey)
  return {
    configured: !!primary,
    fromEnv: !!primary?.fromEnv,
    hint: keyHint(primary?.apiKey ?? null),
    count: entries.filter((entry) => entry.apiKey).length,
  }
}
