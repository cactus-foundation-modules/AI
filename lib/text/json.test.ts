import { describe, expect, it } from 'vitest'
import { parseLooseJson, toGoogleSchema, toOpenAiSchema, type SchemaNode } from '@/modules/ai/lib/text/json'

describe('parseLooseJson', () => {
  it('reads bare JSON', () => {
    expect(parseLooseJson('{"a":1}')).toEqual({ a: 1 })
  })

  it('reads JSON in a code fence', () => {
    expect(parseLooseJson('```json\n{"a":1}\n```')).toEqual({ a: 1 })
  })

  it('finds the object inside a preamble', () => {
    expect(parseLooseJson('Here you go: {"a":{"b":2}} Hope that helps.')).toEqual({ a: { b: 2 } })
  })

  it('throws when there is no object at all', () => {
    expect(() => parseLooseJson('Sorry, I cannot do that.')).toThrow()
  })
})

const NODE: SchemaNode = {
  type: 'object',
  properties: { list: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 3 }, n: { type: 'integer' } },
  required: ['list', 'n'],
  additionalProperties: false,
}

describe('schema conversion', () => {
  it('upper-cases for Google and drops additionalProperties', () => {
    expect(toGoogleSchema(NODE)).toEqual({
      type: 'OBJECT',
      properties: {
        list: { type: 'ARRAY', items: { type: 'STRING' }, minItems: 1, maxItems: 3 },
        n: { type: 'INTEGER' },
      },
      required: ['list', 'n'],
    })
  })

  it('keeps additionalProperties:false for OpenAI and drops item limits', () => {
    expect(toOpenAiSchema(NODE)).toEqual({
      type: 'object',
      properties: { list: { type: 'array', items: { type: 'string' } }, n: { type: 'integer' } },
      required: ['list', 'n'],
      additionalProperties: false,
    })
  })
})
