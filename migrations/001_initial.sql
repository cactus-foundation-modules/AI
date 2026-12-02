-- AI: every AI key the site owns, in one place, and what the site does with them.
--
-- Five tables. Two are meant to last: the keys, and the one settings row. The
-- other three are scratch left over from the product photo tool - a generation
-- job and its candidate pictures exist between "make me four of these" and the
-- owner deciding which (if any) are worth keeping, and are swept once they are a
-- day old. Only an accepted picture graduates into the media library, which is
-- the one place on this site pictures are supposed to live.
--
-- This file also BRINGS ACROSS the keys the older AI modules already hold (see
-- the DO block near the end), so nobody has to type a key in twice. It only ever
-- reads their tables; it never alters or deletes anything of theirs.

-- ---------------------------------------------------------------------------
-- Keys
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "ai_keys" (
    "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
    "provider" TEXT NOT NULL,
    -- What the owner calls it. Only the ElevenLabs fallbacks bother with one.
    "label" TEXT NOT NULL DEFAULT '',
    -- AES-GCM ciphertext from lib/crypto/secrets, under the site-wide
    -- ENCRYPTION_KEY, which is why ciphertext copied from another module's table
    -- can be used as it stands.
    "api_key_encrypted" TEXT NOT NULL,
    -- Order of use, lowest first. Google, OpenAI and Anthropic hold one key each
    -- so this means nothing for them; ElevenLabs holds a primary and up to five
    -- fallbacks, because its credit runs out per account and the phone assistant
    -- tries the next one.
    "position" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_keys_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ai_keys_provider_check" CHECK ("provider" IN ('google', 'openai', 'anthropic', 'elevenlabs'))
);

CREATE INDEX IF NOT EXISTS "ai_keys_provider_position_idx" ON "ai_keys" ("provider", "position");

-- One key per provider, except ElevenLabs. Held in the database as well as in
-- code so two requests landing together (a settings save and the runtime import
-- of an older module's key, say) cannot leave a provider with two.
CREATE UNIQUE INDEX IF NOT EXISTS "ai_keys_single_provider_idx"
    ON "ai_keys" ("provider") WHERE "provider" <> 'elevenlabs';

-- Providers whose keys the owner has since removed by hand. The runtime safety
-- net in lib/legacy-keys.ts copies a key across from an older module whenever a
-- provider has none; without this list, deleting a key here would only bring the
-- old module's copy straight back. One row per provider, written by lib/key-store.ts
-- whenever a key is removed.
CREATE TABLE IF NOT EXISTS "ai_legacy_settled" (
    "provider" TEXT NOT NULL,
    "settled_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_legacy_settled_pkey" PRIMARY KEY ("provider")
);

-- ---------------------------------------------------------------------------
-- Settings (singleton)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "ai_settings" (
    "id" TEXT NOT NULL DEFAULT 'singleton',
    -- Which Google model makes the pictures. A plain string rather than a CHECK:
    -- Google names a new image model every few months and a site should not have
    -- to wait for a module release to type it in.
    "image_model" TEXT NOT NULL DEFAULT 'gemini-3.1-flash-image',
    -- How many pictures a job asks for when nobody says otherwise. Each one is a
    -- separate call to Google and a separate charge, hence the modest ceiling.
    "default_image_count" INTEGER NOT NULL DEFAULT 3,
    -- The house style, applied to every product photo job. The per-job prompt is
    -- added to it, so this is where "always a plain white background" lives.
    "product_photo_prompt" TEXT NOT NULL DEFAULT '',
    -- Shape and size of what comes back. Google's own vocabulary, verbatim, so
    -- the settings screen and the API cannot drift apart.
    "aspect_ratio" TEXT NOT NULL DEFAULT '1:1',
    "image_size" TEXT NOT NULL DEFAULT '2K',
    -- How this business sounds when it writes to somebody. Empty means the
    -- module's own wording - see lib/settings.ts.
    "reply_house_style" TEXT NOT NULL DEFAULT '',
    -- Who writes the words: reply drafts and the spelling and grammar check.
    "writing_provider" TEXT NOT NULL DEFAULT 'google',
    -- One model per provider, so flipping the provider back and forth does not
    -- lose the model somebody chose for each. Plain strings, for the same reason
    -- as image_model.
    "google_text_model" TEXT NOT NULL DEFAULT 'gemini-3.5-flash',
    "openai_text_model" TEXT NOT NULL DEFAULT 'gpt-6-luna',
    "anthropic_text_model" TEXT NOT NULL DEFAULT 'claude-sonnet-5-5',
    -- The send-time spelling and grammar check in the inbox.
    "proofread_enabled" BOOLEAN NOT NULL DEFAULT true,
    -- Empty means lib/proofread-prompt.ts's own instructions.
    "proofread_instructions" TEXT NOT NULL DEFAULT '',
    -- Set when preferences were copied from the older Google AI Studio module,
    -- so that copy happens once and never overwrites a later choice.
    "imported_legacy_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_settings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ai_settings_singleton_check" CHECK ("id" = 'singleton'),
    CONSTRAINT "ai_settings_default_image_count_check" CHECK ("default_image_count" BETWEEN 1 AND 8),
    CONSTRAINT "ai_settings_writing_provider_check" CHECK ("writing_provider" IN ('google', 'openai', 'anthropic'))
);

INSERT INTO "ai_settings" ("id") VALUES ('singleton') ON CONFLICT ("id") DO NOTHING;

-- ---------------------------------------------------------------------------
-- One "make me some pictures" job
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "ai_jobs" (
    "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
    -- What the job was about. For product photos this is a shp_products id, but
    -- there is deliberately no foreign key to it: this module works on a site
    -- with no shop at all, and a table it does not own may simply not be there.
    -- The sweep is what stops orphans piling up.
    "subject" TEXT NOT NULL DEFAULT 'shop-product',
    "subject_id" TEXT,
    -- Exactly what was sent, kept so a picture can be explained a week later.
    "prompt" TEXT NOT NULL,
    -- The media urls handed to Google as reference pictures.
    "source_urls" JSONB NOT NULL DEFAULT '[]'::jsonb,
    "model" TEXT NOT NULL,
    "aspect_ratio" TEXT NOT NULL,
    "image_size" TEXT NOT NULL,
    "requested" INTEGER NOT NULL DEFAULT 1,
    -- core User id. No FK for the same reason as subject_id: a deleted admin
    -- must not take a job's pictures with them mid-review.
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_jobs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "ai_jobs_subject_idx" ON "ai_jobs" ("subject", "subject_id");
CREATE INDEX IF NOT EXISTS "ai_jobs_created_at_idx" ON "ai_jobs" ("created_at");

-- ---------------------------------------------------------------------------
-- The candidates a job produced
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "ai_job_images" (
    "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
    "job_id" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    -- The picture itself. It lives here rather than in the media library
    -- because most of these are rejected: an owner asking for four and keeping
    -- one should not have to go and tidy up the other three.
    "bytes" BYTEA NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    -- Set once the picture has been accepted and copied into the media library.
    -- Kept (rather than the row being deleted) so a second press of Add cannot
    -- quietly make a second copy of the same picture.
    "media_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_job_images_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ai_job_images_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "ai_jobs"("id") ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS "ai_job_images_job_id_idx" ON "ai_job_images" ("job_id");

-- ---------------------------------------------------------------------------
-- Reference pictures that did not come from a url
-- ---------------------------------------------------------------------------
-- A view captured from a 3D model has no url and never will - it is a still of
-- something the browser drew, and a view nobody chose to keep is not a file the
-- owner should have to tidy out of their library afterwards. So the bytes are
-- kept with the job, and go when the job does.
CREATE TABLE IF NOT EXISTS "ai_job_source_images" (
    "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
    "job_id" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "bytes" BYTEA NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    -- What the owner called this view ("3D view - Oak / Large 2"), kept so a
    -- picture can still be explained a day later alongside the prompt.
    "label" TEXT NOT NULL DEFAULT '',
    -- The order they were handed to Google in. Google reads references in order
    -- and the last word carries weight, so this is not decoration.
    "position" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_job_source_images_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ai_job_source_images_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "ai_jobs"("id") ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS "ai_job_source_images_job_id_idx" ON "ai_job_source_images" ("job_id", "position");

-- ---------------------------------------------------------------------------
-- Bring across what the older modules already hold
-- ---------------------------------------------------------------------------
-- Idempotent, and defensive in the one way that matters: every source is looked
-- for before it is read. A site that never had the phone assistant has no
-- acall_ tables, and this must be a no-op there rather than an error that stops
-- the whole install.
--
-- A key is only copied while ai_keys has no row for that provider, so running
-- this twice - or after somebody has already pasted a key in here - changes
-- nothing. The legacy tables are never written to.
DO $$
BEGIN
  -- Google: the Google AI Studio module's one key.
  IF to_regclass('public.gas_settings') IS NOT NULL
     AND EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'gas_settings' AND column_name = 'api_key_encrypted')
     AND NOT EXISTS (SELECT 1 FROM ai_keys WHERE provider = 'google') THEN
    EXECUTE $q$
      INSERT INTO ai_keys (provider, label, api_key_encrypted, position)
      SELECT 'google', '', api_key_encrypted, 0
        FROM gas_settings
       WHERE id = 'singleton' AND COALESCE(BTRIM(api_key_encrypted), '') <> ''
       LIMIT 1
      ON CONFLICT DO NOTHING
    $q$;
  END IF;

  -- ElevenLabs, primary: the phone assistant's main key.
  IF to_regclass('public.acall_settings') IS NOT NULL
     AND EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'acall_settings' AND column_name = 'api_key_encrypted')
     AND NOT EXISTS (SELECT 1 FROM ai_keys WHERE provider = 'elevenlabs') THEN
    EXECUTE $q$
      INSERT INTO ai_keys (provider, label, api_key_encrypted, position)
      SELECT 'elevenlabs', '', api_key_encrypted, 0
        FROM acall_settings
       WHERE id = 'singleton' AND COALESCE(BTRIM(api_key_encrypted), '') <> ''
       LIMIT 1
    $q$;
  END IF;

  -- ElevenLabs, fallbacks: the SAME id as the phone assistant's own row, because
  -- it matches each fallback's per-account agent to the key by that id. They
  -- follow the main key in their own order, so position = 1 + their place in it.
  IF to_regclass('public.acall_fallback_keys') IS NOT NULL
     AND EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'acall_fallback_keys' AND column_name = 'api_key_encrypted') THEN
    EXECUTE $q$
      INSERT INTO ai_keys (id, provider, label, api_key_encrypted, position)
      SELECT id, 'elevenlabs', COALESCE(label, ''), api_key_encrypted,
             ROW_NUMBER() OVER (ORDER BY position, created_at, id)
        FROM acall_fallback_keys
       WHERE COALESCE(BTRIM(api_key_encrypted), '') <> ''
      ON CONFLICT (id) DO NOTHING
    $q$;
  END IF;

  -- OpenAI, first choice: the phone assistant's key.
  IF to_regclass('public.acall_settings') IS NOT NULL
     AND EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'acall_settings' AND column_name = 'openai_api_key_encrypted')
     AND NOT EXISTS (SELECT 1 FROM ai_keys WHERE provider = 'openai') THEN
    EXECUTE $q$
      INSERT INTO ai_keys (provider, label, api_key_encrypted, position)
      SELECT 'openai', '', openai_api_key_encrypted, 0
        FROM acall_settings
       WHERE id = 'singleton' AND COALESCE(BTRIM(openai_api_key_encrypted), '') <> ''
       LIMIT 1
      ON CONFLICT DO NOTHING
    $q$;
  END IF;

  -- OpenAI, otherwise: the live chat assistant's key.
  IF to_regclass('public.aichat_settings') IS NOT NULL
     AND EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'aichat_settings' AND column_name = 'openai_api_key_encrypted')
     AND NOT EXISTS (SELECT 1 FROM ai_keys WHERE provider = 'openai') THEN
    EXECUTE $q$
      INSERT INTO ai_keys (provider, label, api_key_encrypted, position)
      SELECT 'openai', '', openai_api_key_encrypted, 0
        FROM aichat_settings
       WHERE id = 'singleton' AND COALESCE(BTRIM(openai_api_key_encrypted), '') <> ''
       LIMIT 1
      ON CONFLICT DO NOTHING
    $q$;
  END IF;
END
$$;

-- Preferences, from the same place as the Google key. Only while this row is
-- still untouched (imported_legacy_at is null), and each column only if the old
-- table actually has it - an install that stopped updating the old module early
-- will be missing the newer ones. The writing provider stays 'google', which is
-- what that module used.
DO $$
DECLARE
  pair TEXT[];
  pairs TEXT[][] := ARRAY[
    ['image_model', 'image_model'],
    ['text_model', 'google_text_model'],
    ['default_image_count', 'default_image_count'],
    ['product_photo_prompt', 'product_photo_prompt'],
    ['reply_house_style', 'reply_house_style'],
    ['aspect_ratio', 'aspect_ratio'],
    ['image_size', 'image_size']
  ];
  copied BOOLEAN := false;
  has_row BOOLEAN := false;
BEGIN
  -- Three separate checks, deliberately not one OR: PL/pgSQL plans a condition
  -- as a whole, so naming gas_settings in the same expression fails with
  -- "relation does not exist" on a site that never had the old module, however
  -- the OR would have short-circuited. The legacy table is only ever named
  -- inside EXECUTE, which is planned when it runs.
  IF to_regclass('public.gas_settings') IS NULL THEN
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM ai_settings WHERE id = 'singleton' AND imported_legacy_at IS NULL) THEN
    RETURN;
  END IF;
  EXECUTE 'SELECT EXISTS (SELECT 1 FROM gas_settings WHERE id = ''singleton'')' INTO has_row;
  IF NOT has_row THEN
    RETURN;
  END IF;

  FOREACH pair SLICE 1 IN ARRAY pairs LOOP
    IF EXISTS (SELECT 1 FROM information_schema.columns
                WHERE table_schema = 'public' AND table_name = 'gas_settings' AND column_name = pair[1]) THEN
      EXECUTE format(
        'UPDATE ai_settings SET %I = (SELECT %I FROM gas_settings WHERE id = ''singleton'') '
        'WHERE id = ''singleton'' AND imported_legacy_at IS NULL '
        'AND (SELECT %I FROM gas_settings WHERE id = ''singleton'') IS NOT NULL',
        pair[2], pair[1], pair[1]
      );
      copied := true;
    END IF;
  END LOOP;

  IF copied THEN
    -- 'gemini-3.1-flash' never existed (see lib/settings.ts); the old module
    -- shipped it as a default for a while, so do not carry it across.
    UPDATE ai_settings SET google_text_model = 'gemini-3.5-flash'
     WHERE id = 'singleton' AND google_text_model = 'gemini-3.1-flash';
    UPDATE ai_settings SET imported_legacy_at = CURRENT_TIMESTAMP WHERE id = 'singleton';
  END IF;
END
$$;
