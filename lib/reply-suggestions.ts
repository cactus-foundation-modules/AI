import { z } from 'zod'
import { ReplySuggestionError } from '@/lib/conversations/reply-suggestion-error'
import type { ReplySuggester, ReplySuggestionRequest } from '@/lib/conversations/types'
import { composeReplyPrompt } from '@/modules/ai/lib/reply-prompt'
import { getAiSettings, getWritingConfig } from '@/modules/ai/lib/settings'
import { AiTextError, PROVIDER_NAMES } from '@/modules/ai/lib/text/errors'
import { generateJson } from '@/modules/ai/lib/text/generate'
import type { SchemaNode } from '@/modules/ai/lib/text/json'

// What this module publishes at `core.reply-suggestions`.
//
// It knows nothing whatever about where the conversation came from - a contact
// form, a mailbox, a chat somebody had with the site - and it must stay that
// way: core hands over a list of messages and a house style, and gets words
// back. See lib/conversations/types.ts for the contract at the other end.
//
// SERVER ONLY, and the manifest entry says so: this reads a decrypted API key.

/** Longest a single draft may be. A reply that runs past this is not a reply,
 *  it is an essay, and it would be rewritten before it went anywhere. */
const MAX_DRAFT_CHARS = 4_000

const DraftsBody = z.object({ drafts: z.array(z.string()) })

function draftsSchema(count: number): SchemaNode {
  return {
    type: 'object',
    properties: { drafts: { type: 'array', items: { type: 'string' }, minItems: count, maxItems: count } },
    required: ['drafts'],
    additionalProperties: false,
  }
}

export const aiReplySuggester: ReplySuggester = {
  label: 'AI',

  /** A key for the chosen writing provider and a model named. Cheap by contract
   *  - two reads of this module's own tables, no round trip to anybody's API -
   *  because a reply box asks this while it is being drawn. */
  async isConfigured(): Promise<boolean> {
    const writing = await getWritingConfig()
    return !!writing.apiKey && !!writing.model
  },

  async suggest(request: ReplySuggestionRequest): Promise<string[]> {
    const [settings, writing] = await Promise.all([getAiSettings(), getWritingConfig()])
    if (!writing.apiKey) {
      throw new ReplySuggestionError(
        `There is no ${PROVIDER_NAMES[writing.provider]} key on this site yet, so there is nothing to write with.`,
        409,
      )
    }

    const prompt = composeReplyPrompt({
      houseStyle: settings.replyHouseStyle,
      subject: request.subject,
      authorName: request.authorName,
      messages: request.messages,
      count: request.count,
    })

    try {
      const json = await generateJson({
        provider: writing.provider,
        apiKey: writing.apiKey,
        model: writing.model,
        prompt,
        output: { name: 'reply_drafts', schema: draftsSchema(request.count) },
        // Drafts that are three wordings of the same sentence are two wasted
        // choices, so this is warmer than anything factual would want.
        temperature: 0.9,
      })

      const checked = DraftsBody.safeParse(json)
      if (!checked.success) throw new ReplySuggestionError(`${PROVIDER_NAMES[writing.provider]} answered with something this module could not read.`)
      return checked.data.drafts
        .map((draft) => draft.trim())
        .filter((draft) => draft.length > 0)
        .map((draft) => draft.slice(0, MAX_DRAFT_CHARS))
        .slice(0, request.count)
    } catch (cause) {
      // The provider's own wording is the useful part - "check the key", "we do
      // not know that model" - so it is carried across rather than flattened into
      // "something went wrong". Its status comes with it, so a rate limit still
      // reads as one at the other end.
      if (cause instanceof AiTextError) throw new ReplySuggestionError(cause.message, cause.status)
      throw cause
    }
  },
}
