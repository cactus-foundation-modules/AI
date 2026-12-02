import { parseRetryAfter } from '@/modules/ai/lib/gemini'
import { AiTextError, PROVIDER_NAMES } from '@/modules/ai/lib/text/errors'
import { parseLooseJson } from '@/modules/ai/lib/text/json'
import { describeHttpFailure, errorMessageOf, extractText, prepareRequest, type TextRequest } from '@/modules/ai/lib/text/providers'

// Every module API route shares one 60-second ceiling on the dispatcher, so the
// call has to give up before the platform does. Words come back faster than
// pictures, and somebody is watching a button spin.
const TIMEOUT_MS = 30_000

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>

/**
 * One call to one provider, answered with the JSON the model wrote.
 *
 * Throws {@link AiTextError} with something worth reading. Nothing is retried
 * here: a rate limit comes back as a 429 carrying the provider's own
 * `Retry-After`, and whoever called decides whether waiting is sensible - a
 * reply box is, a send button is not.
 */
export async function generateJson(request: TextRequest, fetchImpl: FetchLike = fetch): Promise<unknown> {
  const name = PROVIDER_NAMES[request.provider]
  const prepared = prepareRequest(request)

  let response: Response
  try {
    response = await fetchImpl(prepared.url, {
      method: 'POST',
      headers: prepared.headers,
      body: JSON.stringify(prepared.body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    })
  } catch (error) {
    if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
      throw new AiTextError(`${name} took too long to answer. Try again in a moment.`, 504)
    }
    throw new AiTextError(`Could not reach ${name}.`)
  }

  const text = await response.text()
  let json: unknown = null
  try {
    json = text ? JSON.parse(text) as unknown : null
  } catch {
    if (response.ok) throw new AiTextError(`${name} answered with something this module could not read.`)
  }

  if (!response.ok) {
    throw describeHttpFailure(
      request.provider,
      response.status,
      errorMessageOf(json),
      parseRetryAfter(response.headers.get('retry-after')),
    )
  }

  const answer = extractText(request.provider, json)
  try {
    return parseLooseJson(answer)
  } catch {
    throw new AiTextError(`${name} did not answer in the form this module asked for. Try again.`, 502)
  }
}
