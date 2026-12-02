import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getSessionFromCookie } from '@/lib/auth/session'
import { hasPermission } from '@/lib/permissions/check'
import { errorResponse } from '@/lib/utils'
import { DEFAULT_PROOFREAD_INSTRUCTIONS } from '@/modules/ai/lib/proofread-prompt'
import { currentKeysState } from '@/modules/ai/lib/keys-state'
import {
  ASPECT_RATIOS,
  DEFAULT_PRODUCT_PHOTO_PROMPT,
  DEFAULT_REPLY_HOUSE_STYLE,
  DEFAULT_TEXT_MODELS,
  IMAGE_SIZES,
  MAX_IMAGE_COUNT,
  getAiSettings,
  updateSettings,
} from '@/modules/ai/lib/settings'
import { getPhotoCapabilities } from '@/modules/ai/lib/capabilities'

async function guard() {
  const user = await getSessionFromCookie()
  if (!user) return { error: errorResponse('Not authenticated', 401) }
  if (!await hasPermission(user, 'ai.manage')) return { error: errorResponse('Forbidden', 403) }
  return { user }
}

async function currentState() {
  const [settings, keys, caps] = await Promise.all([getAiSettings(), currentKeysState(), getPhotoCapabilities()])
  return {
    // Keys go back as hints only - never the key itself.
    keys,
    imageModel: settings.imageModel,
    defaultImageCount: settings.defaultImageCount,
    productPhotoPrompt: settings.productPhotoPrompt,
    replyHouseStyle: settings.replyHouseStyle,
    aspectRatio: settings.aspectRatio,
    imageSize: settings.imageSize,
    writingProvider: settings.writingProvider,
    textModels: settings.textModels,
    proofreadEnabled: settings.proofreadEnabled,
    proofreadInstructions: settings.proofreadInstructions,
    housePromptDefault: DEFAULT_PRODUCT_PHOTO_PROMPT,
    replyHouseStyleDefault: DEFAULT_REPLY_HOUSE_STYLE,
    proofreadInstructionsDefault: DEFAULT_PROOFREAD_INSTRUCTIONS,
    textModelDefaults: DEFAULT_TEXT_MODELS,
    maxImageCount: MAX_IMAGE_COUNT,
    aspectRatios: ASPECT_RATIOS,
    imageSizes: IMAGE_SIZES,
    hasShop: caps.hasShop,
  }
}

export async function GET() {
  const { error } = await guard()
  if (error) return error
  return NextResponse.json(await currentState(), { headers: { 'Cache-Control': 'no-store' } })
}

const ModelName = z.string().max(120)

const Body = z.object({
  imageModel: z.string().min(1).max(120).optional(),
  defaultImageCount: z.number().int().min(1).max(MAX_IMAGE_COUNT).optional(),
  productPhotoPrompt: z.string().max(4000).optional(),
  replyHouseStyle: z.string().max(4000).optional(),
  aspectRatio: z.enum(ASPECT_RATIOS).optional(),
  imageSize: z.enum(IMAGE_SIZES).optional(),
  writingProvider: z.enum(['google', 'openai', 'anthropic']).optional(),
  textModels: z.object({ google: ModelName.optional(), openai: ModelName.optional(), anthropic: ModelName.optional() }).optional(),
  proofreadEnabled: z.boolean().optional(),
  proofreadInstructions: z.string().max(6000).optional(),
})

export async function PATCH(request: NextRequest) {
  const { error } = await guard()
  if (error) return error

  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return errorResponse('Those settings did not make sense.')

  try {
    await updateSettings(parsed.data)
  } catch (cause) {
    console.error('[ai] could not save settings', cause)
    return errorResponse('Could not save those settings.', 500)
  }

  return NextResponse.json(await currentState())
}
