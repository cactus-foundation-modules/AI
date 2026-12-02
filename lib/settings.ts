import { prisma } from '@/lib/db/prisma'
import { getAiKey, envKey } from '@/modules/ai/lib/keys'
import { TEXT_PROVIDERS, type TextProvider } from '@/modules/ai/lib/text/errors'

// ---------------------------------------------------------------------------
// Module settings: the preferences on the singleton row.
//
// Keys are NOT here. They live in `ai_keys` and are read through lib/keys.ts,
// which resolves them env-first (a pre-provisioned install never has to open the
// settings screen at all, and rotating an env var can never be shadowed by a
// stale row).
// ---------------------------------------------------------------------------

/** The house style every product photo job starts from, unless the owner rewrites it. */
export const DEFAULT_PRODUCT_PHOTO_PROMPT = [
  'You are producing catalogue photography for an online shop.',
  'Use the supplied photographs as the truthful record of the product: keep its shape,',
  'proportions, materials, colours and every visible detail exactly as they are, and invent',
  'no feature that is not already there.',
  'Light it cleanly and evenly on a plain, uncluttered background, in sharp focus,',
  'with no text, no watermarks, no logos and no people unless asked for.',
].join(' ')

/** Google's own vocabulary for the shape of the picture. */
export const ASPECT_RATIOS = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9'] as const
export type AspectRatio = (typeof ASPECT_RATIOS)[number]

/** Google's own vocabulary for how big the picture comes back. */
export const IMAGE_SIZES = ['512', '1K', '2K', '4K'] as const
export type ImageSize = (typeof IMAGE_SIZES)[number]

/** The model that made the pictures on the day this module was written. */
export const DEFAULT_IMAGE_MODEL = 'gemini-3.1-flash-image'

/** The model that wrote the words on the same day. A different job needs a
 *  different model - the picture one cannot write a sentence - so it is its own
 *  setting rather than a second use of the one above.
 *
 *  CHECKED AGAINST GOOGLE'S OWN LISTING, not guessed. The first value here was
 *  `gemini-3.1-flash`, which has never existed: that generation ships flash as
 *  `-image` and `-lite` and nothing else, so every suggestion came back "Google
 *  does not know that model". Hence lib/models.ts and the menu on the settings
 *  tab - a model name is not a thing to work out from the pattern of the last
 *  one.
 *
 *  Not the newest one, deliberately. `gemini-3.8-flash` exists and takes the
 *  request, and answered 503 UNAVAILABLE ("experiencing high demand") on every
 *  attempt the day this was written; a default is the name every install starts
 *  on, so it wants to be the one that answers rather than the one with the
 *  highest number. Both are on the menu. */
export const DEFAULT_TEXT_MODEL = 'gemini-3.5-flash'

/** The writing model each provider starts on. A model is a free string, so the
 *  owner can type any other; these are only where an install begins. */
export const DEFAULT_TEXT_MODELS: Record<TextProvider, string> = {
  google: DEFAULT_TEXT_MODEL,
  openai: 'gpt-6-luna',
  anthropic: 'claude-sonnet-5-5',
}

/** How this business sounds, unless the owner says otherwise.
 *
 *  Deliberately about MANNER and not about content: what a reply says is the
 *  conversation's business, and a house style that started dictating answers
 *  would put words in somebody's mouth. Cactus knows nothing about anybody's
 *  refund policy and should not pretend to. */
export const DEFAULT_REPLY_HOUSE_STYLE = [
  'Write the way a small British business writes to a customer it wants to keep:',
  'warm, plain and to the point, British spelling throughout.',
  'No corporate padding, no exclamation marks, no promises the conversation does not already support.',
  'Answer what was actually asked, say honestly where something is not known,',
  'and keep it to a few short paragraphs.',
].join(' ')

/** Most pictures a single job may ask for. Each one is a separate charge. */
export const MAX_IMAGE_COUNT = 8

export type GoogleAiConfig = {
  apiKey: string | null
  /** True when the key came from an env var, so the settings screen says so rather than offering to change it. */
  apiKeyFromEnv: boolean
  imageModel: string
  defaultImageCount: number
  productPhotoPrompt: string
  aspectRatio: AspectRatio
  imageSize: ImageSize
}

export type AiSettings = {
  imageModel: string
  defaultImageCount: number
  productPhotoPrompt: string
  replyHouseStyle: string
  aspectRatio: AspectRatio
  imageSize: ImageSize
  writingProvider: TextProvider
  textModels: Record<TextProvider, string>
  proofreadEnabled: boolean
  /** As saved: empty means "use the standard instructions". */
  proofreadInstructions: string
}

type SettingsRow = Record<string, unknown>

async function getRow(): Promise<SettingsRow | null> {
  const rows = await prisma.$queryRaw<SettingsRow[]>`
    SELECT * FROM "ai_settings" WHERE "id" = 'singleton' LIMIT 1
  `
  return rows[0] ?? null
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value ? value : null
}

function asAspectRatio(value: unknown): AspectRatio {
  const found = ASPECT_RATIOS.find((r) => r === value)
  return found ?? '1:1'
}

function asImageSize(value: unknown): ImageSize {
  const found = IMAGE_SIZES.find((s) => s === value)
  return found ?? '2K'
}

export function asTextProvider(value: unknown): TextProvider {
  const found = TEXT_PROVIDERS.find((p) => p === value)
  return found ?? 'google'
}

export async function getAiSettings(): Promise<AiSettings> {
  const row = await getRow()
  const count = typeof row?.default_image_count === 'number' ? row.default_image_count : 3

  return {
    imageModel: str(row?.image_model) ?? DEFAULT_IMAGE_MODEL,
    defaultImageCount: Math.min(Math.max(count, 1), MAX_IMAGE_COUNT),
    // Falls back to the house style rather than to nothing: the migration's own
    // default is an empty string, so a row written before anybody opened the
    // settings screen still produces a sensible prompt.
    productPhotoPrompt: str(row?.product_photo_prompt) ?? DEFAULT_PRODUCT_PHOTO_PROMPT,
    // Same fallback rule as the photo prompt above, and for the same reason: an
    // install that has never opened the settings screen still sounds like
    // somebody rather than like a model with no instructions at all.
    replyHouseStyle: str(row?.reply_house_style) ?? DEFAULT_REPLY_HOUSE_STYLE,
    aspectRatio: asAspectRatio(row?.aspect_ratio),
    imageSize: asImageSize(row?.image_size),
    writingProvider: asTextProvider(row?.writing_provider),
    textModels: {
      google: str(row?.google_text_model) ?? DEFAULT_TEXT_MODELS.google,
      openai: str(row?.openai_text_model) ?? DEFAULT_TEXT_MODELS.openai,
      anthropic: str(row?.anthropic_text_model) ?? DEFAULT_TEXT_MODELS.anthropic,
    },
    // A row that does not exist yet behaves as the column default does: on.
    proofreadEnabled: typeof row?.proofread_enabled === 'boolean' ? row.proofread_enabled : true,
    proofreadInstructions: typeof row?.proofread_instructions === 'string' ? row.proofread_instructions : '',
  }
}

/** The Google half, which is what the product photo tool needs: the key and the
 *  picture settings, and nothing about words. */
export async function getGoogleAiConfig(): Promise<GoogleAiConfig> {
  const [settings, apiKey] = await Promise.all([getAiSettings(), getAiKey('google')])
  return {
    apiKey,
    apiKeyFromEnv: !!envKey('google'),
    imageModel: settings.imageModel,
    defaultImageCount: settings.defaultImageCount,
    productPhotoPrompt: settings.productPhotoPrompt,
    aspectRatio: settings.aspectRatio,
    imageSize: settings.imageSize,
  }
}

export type WritingConfig = {
  provider: TextProvider
  model: string
  /** Null when the chosen provider has no key. */
  apiKey: string | null
}

/** Who writes the words, with which model, and whether they have a key to do it
 *  with. One cheap read of the row and one of the keys: no call to anybody's API. */
export async function getWritingConfig(): Promise<WritingConfig> {
  const settings = await getAiSettings()
  const provider = settings.writingProvider
  return { provider, model: settings.textModels[provider], apiKey: await getAiKey(provider) }
}

export type SettingsPatch = {
  imageModel?: string
  defaultImageCount?: number
  productPhotoPrompt?: string
  replyHouseStyle?: string
  aspectRatio?: AspectRatio
  imageSize?: ImageSize
  writingProvider?: TextProvider
  textModels?: Partial<Record<TextProvider, string>>
  proofreadEnabled?: boolean
  proofreadInstructions?: string
}

export async function updateSettings(patch: SettingsPatch): Promise<void> {
  // Written one column at a time rather than as one big UPDATE: every value is
  // optional, and a template literal cannot build a SET list without losing the
  // parameterisation that keeps this safe.
  await prisma.$executeRaw`
    INSERT INTO "ai_settings" ("id") VALUES ('singleton') ON CONFLICT ("id") DO NOTHING
  `

  if (patch.imageModel !== undefined) {
    await prisma.$executeRaw`UPDATE "ai_settings" SET "image_model" = ${patch.imageModel.trim() || DEFAULT_IMAGE_MODEL} WHERE "id" = 'singleton'`
  }
  if (patch.defaultImageCount !== undefined) {
    const count = Math.min(Math.max(Math.round(patch.defaultImageCount), 1), MAX_IMAGE_COUNT)
    await prisma.$executeRaw`UPDATE "ai_settings" SET "default_image_count" = ${count} WHERE "id" = 'singleton'`
  }
  if (patch.productPhotoPrompt !== undefined) {
    await prisma.$executeRaw`UPDATE "ai_settings" SET "product_photo_prompt" = ${patch.productPhotoPrompt} WHERE "id" = 'singleton'`
  }
  if (patch.replyHouseStyle !== undefined) {
    await prisma.$executeRaw`UPDATE "ai_settings" SET "reply_house_style" = ${patch.replyHouseStyle} WHERE "id" = 'singleton'`
  }
  if (patch.aspectRatio !== undefined) {
    await prisma.$executeRaw`UPDATE "ai_settings" SET "aspect_ratio" = ${patch.aspectRatio} WHERE "id" = 'singleton'`
  }
  if (patch.imageSize !== undefined) {
    await prisma.$executeRaw`UPDATE "ai_settings" SET "image_size" = ${patch.imageSize} WHERE "id" = 'singleton'`
  }
  if (patch.writingProvider !== undefined) {
    await prisma.$executeRaw`UPDATE "ai_settings" SET "writing_provider" = ${patch.writingProvider} WHERE "id" = 'singleton'`
  }
  if (patch.textModels?.google !== undefined) {
    await prisma.$executeRaw`UPDATE "ai_settings" SET "google_text_model" = ${patch.textModels.google.trim() || DEFAULT_TEXT_MODELS.google} WHERE "id" = 'singleton'`
  }
  if (patch.textModels?.openai !== undefined) {
    await prisma.$executeRaw`UPDATE "ai_settings" SET "openai_text_model" = ${patch.textModels.openai.trim() || DEFAULT_TEXT_MODELS.openai} WHERE "id" = 'singleton'`
  }
  if (patch.textModels?.anthropic !== undefined) {
    await prisma.$executeRaw`UPDATE "ai_settings" SET "anthropic_text_model" = ${patch.textModels.anthropic.trim() || DEFAULT_TEXT_MODELS.anthropic} WHERE "id" = 'singleton'`
  }
  if (patch.proofreadEnabled !== undefined) {
    await prisma.$executeRaw`UPDATE "ai_settings" SET "proofread_enabled" = ${patch.proofreadEnabled} WHERE "id" = 'singleton'`
  }
  if (patch.proofreadInstructions !== undefined) {
    await prisma.$executeRaw`UPDATE "ai_settings" SET "proofread_instructions" = ${patch.proofreadInstructions} WHERE "id" = 'singleton'`
  }

  await prisma.$executeRaw`UPDATE "ai_settings" SET "updated_at" = CURRENT_TIMESTAMP WHERE "id" = 'singleton'`
}
