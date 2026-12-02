import { NextResponse } from 'next/server'
import { getSessionFromCookie } from '@/lib/auth/session'
import { hasPermission } from '@/lib/permissions/check'
import { errorResponse } from '@/lib/utils'
import { GoogleAiError } from '@/modules/ai/lib/gemini'
import { getAiKey } from '@/modules/ai/lib/keys'
import { listGoogleModels, type GoogleModel } from '@/modules/ai/lib/models'
import { AiTextError, PROVIDER_NAMES, type TextProvider } from '@/modules/ai/lib/text/errors'
import {
  FALLBACK_ANTHROPIC_MODELS,
  FALLBACK_OPENAI_MODELS,
  listTextModels,
  type TextModel,
} from '@/modules/ai/lib/text/models'

// What each provider's key may actually use, for the menus on the settings tab.
//
// A soft failure everywhere: no key yet, a provider unreachable, a rate limit -
// the settings screen falls back to the text boxes it has always had rather than
// refusing to open. Hence 200 with an empty list and a sentence per provider,
// rather than an error status the screen would have to treat as broken. For
// OpenAI and Anthropic the "empty list" is a short typed-in one (the defaults),
// so the menu is never blank.

type Lists = {
  image: GoogleModel[]
  text: Record<TextProvider, TextModel[]>
  notes: Record<TextProvider, string>
}

function noteFor(provider: TextProvider, cause: unknown): string {
  if (cause instanceof GoogleAiError || cause instanceof AiTextError) return cause.message
  console.error(`[ai] could not list ${provider} models`, cause)
  return `Could not ask ${PROVIDER_NAMES[provider]} which models it has just now.`
}

export async function GET() {
  const user = await getSessionFromCookie()
  if (!user) return errorResponse('Not authenticated', 401)
  if (!await hasPermission(user, 'ai.manage')) return errorResponse('Forbidden', 403)

  const [google, openai, anthropic] = await Promise.all([getAiKey('google'), getAiKey('openai'), getAiKey('anthropic')])
  const lists: Lists = {
    image: [],
    text: { google: [], openai: FALLBACK_OPENAI_MODELS, anthropic: FALLBACK_ANTHROPIC_MODELS },
    notes: {
      google: google ? '' : 'Paste a Google key in and save it, and this list fills itself in from Google.',
      openai: openai ? '' : 'Paste an OpenAI key in and save it, and this list fills itself in from OpenAI.',
      anthropic: anthropic ? '' : 'Paste an Anthropic key in and save it, and this list fills itself in from Anthropic.',
    },
  }

  await Promise.all([
    (async () => {
      if (!google) return
      try {
        const models = await listGoogleModels(google)
        lists.image = models.image
        lists.text.google = models.text
      } catch (cause) {
        lists.notes.google = noteFor('google', cause)
      }
    })(),
    (async () => {
      if (!openai) return
      try {
        const models = await listTextModels('openai', openai)
        if (models.length > 0) lists.text.openai = models
      } catch (cause) {
        lists.notes.openai = noteFor('openai', cause)
      }
    })(),
    (async () => {
      if (!anthropic) return
      try {
        const models = await listTextModels('anthropic', anthropic)
        if (models.length > 0) lists.text.anthropic = models
      } catch (cause) {
        lists.notes.anthropic = noteFor('anthropic', cause)
      }
    })(),
  ])

  return NextResponse.json(lists, { headers: { 'Cache-Control': 'no-store' } })
}
