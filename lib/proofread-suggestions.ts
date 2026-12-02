import { z } from 'zod'
import { MAX_SUGGESTIONS } from '@/modules/ai/lib/proofread-prompt'

// Reading what the model said back, and refusing to believe all of it.
//
// A model is asked for exact text from the email and will sometimes hand back a
// tidied-up quotation, a suggestion that changes nothing, or the same fix three
// times. None of those is something to put in front of somebody about to press
// send, so each is dropped here rather than shown.

export type ProofreadField = 'subject' | 'body'

export type ProofreadSuggestion = { original: string; replacement: string; reason: string; field: ProofreadField }

const Item = z.object({
  original: z.string(),
  replacement: z.string(),
  reason: z.string().optional(),
  // Anything other than "subject" is the body: a model that leaves it out, or
  // invents a value, is talking about the email.
  field: z.string().optional(),
})

function normaliseChar(char: string): string {
  if (/[\u00A0\u2007\u202F\u2009\u200A\u2002\u2003\u2008]/.test(char)) return ' '
  if (/[\u2018\u2019\u201B\u02BC\u2032]/.test(char)) return "'"
  if (/[\u201C\u201D\u201F\u2033]/.test(char)) return '"'
  return char
}

/** Text with odd spaces and curly quotes made plain and runs of whitespace
 *  collapsed to one space, remembering where each kept character came from. */
function normaliseWithMap(text: string): { norm: string; starts: number[]; ends: number[] } {
  let norm = ''
  const starts: number[] = []
  const ends: number[] = []
  let i = 0
  while (i < text.length) {
    const char = normaliseChar(text[i]!)
    if (/\s/.test(char)) {
      let j = i
      while (j < text.length && /\s/.test(normaliseChar(text[j]!))) j += 1
      norm += ' '
      starts.push(i)
      ends.push(j)
      i = j
    } else {
      norm += char
      starts.push(i)
      ends.push(i + 1)
      i += 1
    }
  }
  return { norm, starts, ends }
}

/**
 * Where `original` really sits in `text`, tolerating the things a model quietly
 * tidies: curly quotes, non-breaking spaces and doubled whitespace. Returns the
 * exact piece of `text`, or null when it is not there even so.
 */
export function findForgiving(text: string, original: string): string | null {
  if (text.includes(original)) return original
  const wanted = normaliseWithMap(original).norm.trim()
  if (wanted === '') return null
  const { norm, starts, ends } = normaliseWithMap(text)
  const at = norm.indexOf(wanted)
  if (at === -1) return null
  const first = starts[at]
  const last = ends[at + wanted.length - 1]
  if (first === undefined || last === undefined) return null
  return text.slice(first, last)
}

/**
 * The suggestions worth showing.
 *
 * `json` is whatever the model wrote, parsed: the object asked for, or - from a
 * model that ignored the shape - a bare array, which is accepted too. Each item
 * is validated on its own so one malformed entry costs only itself.
 * `checkedText` is the text that was actually sent, and `original` must be an
 * exact substring of it.
 */
export function filterSuggestions(json: unknown, checkedText: string, checkedSubject: string | null = null): ProofreadSuggestion[] {
  return readSuggestionList(json, checkedText, checkedSubject).kept
}

/** The same, with how many the model offered before any were dropped. */
export function readSuggestionList(
  json: unknown,
  checkedText: string,
  checkedSubject: string | null = null,
): { kept: ProofreadSuggestion[]; returned: number } {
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
    const field: ProofreadField = parsed.data.field?.trim().toLowerCase() === 'subject' ? 'subject' : 'body'
    // Nothing is offered for a subject that was not sent to be checked: the
    // caller may have no way to apply it.
    const target = field === 'subject' ? checkedSubject : checkedText
    if (target === null) continue
    const { replacement } = parsed.data
    if (parsed.data.original.trim() === '') continue
    const original = findForgiving(target, parsed.data.original)
    if (original === null) continue
    if (original === replacement) continue
    const key = `${field}\u0000${original}\u0000${replacement}`
    if (seen.has(key)) continue
    seen.add(key)
    kept.push({ original, replacement, reason: parsed.data.reason?.trim() ?? '', field })
    if (kept.length >= MAX_SUGGESTIONS) break
  }
  return { kept, returned: list.length }
}

/** Whether the model said the email promises a file. Anything but a literal true is no. */
export function saidMissingAttachment(json: unknown): boolean {
  return !!json && typeof json === 'object' && (json as { missing_attachment?: unknown }).missing_attachment === true
}
