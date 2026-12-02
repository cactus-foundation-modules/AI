// What the writing side throws, in a file of its own so every provider file and
// every caller can share it without importing a provider.

/** A writing provider (the ones that can write words; Google also draws, and
 *  ElevenLabs only speaks, so neither of those belongs on this list). */
export type TextProvider = 'google' | 'openai' | 'anthropic'

export const TEXT_PROVIDERS: readonly TextProvider[] = ['google', 'openai', 'anthropic']

export const PROVIDER_NAMES: Record<TextProvider, string> = {
  google: 'Google',
  openai: 'OpenAI',
  anthropic: 'Anthropic',
}

/** Thrown for anything a person needs told about in words. */
export class AiTextError extends Error {
  readonly status: number
  /** How long the provider asked us to wait, where it said. Only set on a 429. */
  readonly retryAfterSeconds: number | null
  constructor(message: string, status = 502, retryAfterSeconds: number | null = null) {
    super(message)
    this.name = 'AiTextError'
    this.status = status
    this.retryAfterSeconds = retryAfterSeconds
  }
}
