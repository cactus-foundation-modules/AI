// Reading JSON out of a model, and describing a JSON shape to each provider.
//
// Pure, because both halves are the part worth testing. Everything around them
// is a fetch.

/** A JSON Schema, in the small subset all three providers accept. */
export type SchemaNode =
  | { type: 'string' }
  | { type: 'integer' }
  | { type: 'boolean' }
  | { type: 'array'; items: SchemaNode; minItems?: number; maxItems?: number }
  | { type: 'object'; properties: Record<string, SchemaNode>; required: string[]; additionalProperties: false }

/**
 * The JSON a model wrote, whatever it wrapped it in.
 *
 * A provider that has a JSON mode hands back bare JSON. One that has not (and
 * even the ones that have, on a bad day) will write "Here you go:" and a code
 * fence around it. The brace-to-brace fallback is deliberately crude: a reply
 * that is not an object at all is not worth rescuing, and the caller validates
 * the result with Zod either way.
 */
export function parseLooseJson(text: string): unknown {
  const trimmed = text.trim()
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed)
  const candidate = fenced?.[1] ?? trimmed
  try {
    return JSON.parse(candidate) as unknown
  } catch {
    const start = candidate.indexOf('{')
    const end = candidate.lastIndexOf('}')
    if (start === -1 || end <= start) throw new Error('No JSON object in the text')
    return JSON.parse(candidate.slice(start, end + 1)) as unknown
  }
}

/** Google's responseSchema wants its types in capitals and does not know
 *  `additionalProperties`; everything else carries across unchanged. */
export function toGoogleSchema(node: SchemaNode): Record<string, unknown> {
  switch (node.type) {
    case 'string':
      return { type: 'STRING' }
    case 'integer':
      return { type: 'INTEGER' }
    case 'boolean':
      return { type: 'BOOLEAN' }
    case 'array':
      return {
        type: 'ARRAY',
        items: toGoogleSchema(node.items),
        ...(node.minItems !== undefined ? { minItems: node.minItems } : {}),
        ...(node.maxItems !== undefined ? { maxItems: node.maxItems } : {}),
      }
    case 'object':
      return {
        type: 'OBJECT',
        properties: Object.fromEntries(Object.entries(node.properties).map(([key, value]) => [key, toGoogleSchema(value)])),
        required: node.required,
      }
  }
}

/** OpenAI's strict structured outputs reject `minItems` / `maxItems`, so they
 *  are stripped; the prompt and the caller's own checks carry that weight. */
export function toOpenAiSchema(node: SchemaNode): Record<string, unknown> {
  switch (node.type) {
    case 'string':
    case 'integer':
    case 'boolean':
      return { type: node.type }
    case 'array':
      return { type: 'array', items: toOpenAiSchema(node.items) }
    case 'object':
      return {
        type: 'object',
        properties: Object.fromEntries(Object.entries(node.properties).map(([key, value]) => [key, toOpenAiSchema(value)])),
        required: node.required,
        additionalProperties: false,
      }
  }
}
