import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getSessionFromCookie } from '@/lib/auth/session'
import { hasPermission } from '@/lib/permissions/check'
import { errorResponse } from '@/lib/utils'
import {
  KeyStoreError,
  addElevenLabsKey,
  clearKeys,
  moveKey,
  removeKey,
  renameKey,
  setElevenLabsPrimary,
  setSingleKey,
} from '@/modules/ai/lib/key-store'
import { currentKeysState } from '@/modules/ai/lib/keys-state'

// Managing keys. One route, one verb, because every action answers with the
// same thing - the keys as the screen may now see them - and none of them is
// worth a URL of its own.

async function guard() {
  const user = await getSessionFromCookie()
  if (!user) return { error: errorResponse('Not authenticated', 401) }
  if (!await hasPermission(user, 'ai.manage')) return { error: errorResponse('Forbidden', 403) }
  return { user }
}

export async function GET() {
  const { error } = await guard()
  if (error) return error
  return NextResponse.json(await currentKeysState(), { headers: { 'Cache-Control': 'no-store' } })
}

const KeyText = z.string().trim().min(1).max(500)

const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('set'), provider: z.enum(['google', 'openai', 'anthropic', 'elevenlabs']), apiKey: KeyText }),
  z.object({ action: z.literal('clear'), provider: z.enum(['google', 'openai', 'anthropic', 'elevenlabs']) }),
  z.object({ action: z.literal('add'), label: z.string().trim().max(80).default(''), apiKey: KeyText }),
  z.object({ action: z.literal('remove'), id: z.string().min(1).max(100) }),
  z.object({ action: z.literal('rename'), id: z.string().min(1).max(100), label: z.string().trim().max(80) }),
  z.object({ action: z.literal('move'), id: z.string().min(1).max(100), direction: z.enum(['up', 'down']) }),
])

export async function POST(request: NextRequest) {
  const { error } = await guard()
  if (error) return error

  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return errorResponse('That did not make sense.')
  const body = parsed.data

  try {
    switch (body.action) {
      case 'set':
        if (body.provider === 'elevenlabs') await setElevenLabsPrimary(body.apiKey)
        else await setSingleKey(body.provider, body.apiKey)
        break
      case 'clear':
        await clearKeys(body.provider)
        break
      case 'add':
        await addElevenLabsKey(body.label, body.apiKey)
        break
      case 'remove':
        await removeKey(body.id)
        break
      case 'rename':
        await renameKey(body.id, body.label)
        break
      case 'move':
        await moveKey(body.id, body.direction)
        break
    }
  } catch (cause) {
    if (cause instanceof KeyStoreError) return errorResponse(cause.message, cause.status)
    // The only realistic failure is encrypting the key, and it has exactly one
    // cause worth naming.
    console.error('[ai] could not save a key', cause)
    return errorResponse('Could not save that key. Check that this site has an encryption key set up.', 500)
  }

  return NextResponse.json(await currentKeysState(), { headers: { 'Cache-Control': 'no-store' } })
}
