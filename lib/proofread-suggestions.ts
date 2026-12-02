import { z } from 'zod'
import { MAX_SUGGESTIONS } from '@/modules/ai/lib/proofread-prompt'

// Reading what the model said back, and refusing to believe all of it.
//
// A model is asked for exact text from the email and will sometimes hand back a
// tidied-up quotation, a suggestion that changes nothing, or the same fix three
// times. None of those is something to put in front of somebody about to press
// send, so each is dropped here rather than shown.

export type ProofreadSuggestion = { original: string; replacement: string; reason: string }

const Item = z.object({
  original: z.string(),
  replacement: z.string(),
  reason: z.string().optional(),
})

/**
 * The suggestions worth showing.
 *
 * `json` is whatever the model wrote, parsed: the object asked for, or - from a
 * model that ignored the shape - a bare array, which is accepted too. Each item
 * is validated on its own so one malformed entry costs only itself.
 * `checkedText` is the text that was actually sent, and `original` must be an
 * exact substring of it.
 */
export function filterSuggestions(json: unknown, checkedText: string): ProofreadSuggestion[] {
  const list = Array.isArray(json)
    ? json
    : (json && typeof json === 'object' && Array.isArray((json as { suggestions?: unknown }).suggestions))
      ? (json as { suggestions: unknown[] }).suggestions
      : null
  if (!list) throw new Error('The AI provider answered in a form this module could not read.')

  const seen = new Set<string>()
  const kept: ProofreadSuggestion[] = []
  for (const raw of list) {
    const parsed = Item.safeParse(raw)
    if (!parsed.success) continue
    const { original, replacement } = parsed.data
    if (original.trim() === '') continue
    if (original === replacement) continue
    if (!checkedText.includes(original)) continue
    const key = `${original}\u0000${replacement}`
    if (seen.has(key)) continue
    seen.add(key)
    kept.push({ original, replacement, reason: parsed.data.reason?.trim() ?? '' })
    if (kept.length >= MAX_SUGGESTIONS) break
  }
  return kept
}
