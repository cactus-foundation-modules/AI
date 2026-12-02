import { getAiSettings, getWritingConfig } from '@/modules/ai/lib/settings'
import { PROVIDER_NAMES } from '@/modules/ai/lib/text/errors'
import { generateJson } from '@/modules/ai/lib/text/generate'
import { PROOFREAD_SCHEMA, composeProofreadPrompt } from '@/modules/ai/lib/proofread-prompt'
import { readSuggestionList, saidMissingAttachment, type ProofreadSuggestion } from '@/modules/ai/lib/proofread-suggestions'

// What this module publishes at `ai.proofreader`.
//
// The unified inbox asks it to check an email's spelling and grammar at the
// moment somebody presses send. It knows nothing about the inbox, and the inbox
// knows nothing about which provider answered: text goes in, suggestions come
// out.
//
// SERVER ONLY, and the manifest entry says so: this reads a decrypted API key.

export type ProofreadInput = {
  text: string
  subject?: string | null
  /** How many files are attached. Left out when the caller does not know. */
  attachmentCount?: number
  attachmentNames?: string[]
  /** The caller can apply a change to the subject, so check it too. Without
   *  this the subject is context only and no suggestion is ever for it. */
  checkSubject?: boolean
}

/** Something to tell the person before the email goes, whatever the suggestions say. */
export type ProofreadWarning = { kind: 'missing-attachment'; message: string }

export type ProofreadResult = { suggestions: ProofreadSuggestion[]; warnings?: ProofreadWarning[] }

export const MISSING_ATTACHMENT_MESSAGE = 'This email mentions an attachment, but nothing is attached.'

export type AiProofreader = {
  label: string
  /** Whether a check could run right now. Cheap by contract - two reads of this
   *  module's own tables, no call to any provider - because the send button asks
   *  while it is being drawn. */
  isEnabled(): Promise<boolean>
  /** Throws an Error whose message is plain English a person can read. */
  proofread(input: ProofreadInput): Promise<ProofreadResult>
}

export const aiProofreader: AiProofreader = {
  label: 'AI',

  async isEnabled(): Promise<boolean> {
    const settings = await getAiSettings()
    if (!settings.proofreadEnabled) return false
    const writing = await getWritingConfig()
    return !!writing.apiKey && !!writing.model
  },

  async proofread(input: ProofreadInput): Promise<ProofreadResult> {
    // Nothing to check is a clean answer, not a reason to spend money.
    if (input.text.trim() === '') return { suggestions: [] }

    const [settings, writing] = await Promise.all([getAiSettings(), getWritingConfig()])
    if (!writing.apiKey) {
      throw new Error(`There is no ${PROVIDER_NAMES[writing.provider]} key on this site yet, so there is nothing to check the email with.`)
    }

    const { system, prompt, checkedText, checkedSubject } = composeProofreadPrompt({
      text: input.text,
      subject: input.subject,
      instructions: settings.proofreadInstructions,
      attachmentCount: input.attachmentCount,
      attachmentNames: input.attachmentNames,
      checkSubject: input.checkSubject === true,
    })

    // A provider's own wording is the useful part - "check the key", "took too
    // long" - so AiTextError messages are passed through as they are.
    const json = await generateJson({
      provider: writing.provider,
      apiKey: writing.apiKey,
      model: writing.model,
      system,
      prompt,
      output: { name: 'proofreading', schema: PROOFREAD_SCHEMA },
      // A check should say the same thing twice.
      temperature: 0,
    })

    const { kept, returned } = readSuggestionList(json, checkedText, checkedSubject)
    // Counts only: never a word of anybody's email in a log.
    console.info(`[ai] proofread: provider=${writing.provider} model=${writing.model} returned=${returned} kept=${kept.length}`)

    const warnings: ProofreadWarning[] =
      input.attachmentCount === 0 && saidMissingAttachment(json)
        ? [{ kind: 'missing-attachment', message: MISSING_ATTACHMENT_MESSAGE }]
        : []
    return warnings.length > 0 ? { suggestions: kept, warnings } : { suggestions: kept }
  },
}
