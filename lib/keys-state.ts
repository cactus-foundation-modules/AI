import { getAiKeyStatus, listAiKeys, ENV_VARS } from '@/modules/ai/lib/keys'
import { keyHint, type AiKeyStatus, type AiProvider } from '@/modules/ai/lib/key-hint'
import { MAX_ELEVENLABS_FALLBACKS } from '@/modules/ai/lib/key-store'

// What the settings screen is told about keys. Hints only: the key itself never
// goes back to the browser.

export type ElevenLabsKeyView = {
  /** 'env' for the one set by an environment variable, otherwise the row id. */
  id: string
  label: string
  hint: string | null
  fromEnv: boolean
  /** False for a saved key this install cannot decrypt. */
  readable: boolean
}

export type KeysState = {
  status: Record<AiProvider, AiKeyStatus>
  envVars: Record<AiProvider, string>
  elevenlabs: ElevenLabsKeyView[]
  maxElevenLabsFallbacks: number
}

export async function currentKeysState(): Promise<KeysState> {
  const [status, elevenlabs] = await Promise.all([getAiKeyStatus(), listAiKeys('elevenlabs')])
  return {
    status,
    envVars: ENV_VARS,
    elevenlabs: elevenlabs.map((entry) => ({
      id: entry.id,
      label: entry.label,
      hint: keyHint(entry.apiKey),
      fromEnv: entry.fromEnv,
      readable: entry.apiKey !== null,
    })),
    maxElevenLabsFallbacks: MAX_ELEVENLABS_FALLBACKS,
  }
}
