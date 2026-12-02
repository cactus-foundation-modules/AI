<p align="center">
  <img src="module-art.webp" alt="AI" width="640" />
</p>

# AI

The one home for every AI key your site uses. Paste in a key for **Google**, **OpenAI**, **Anthropic
(Claude)** or **ElevenLabs** once, and everything else on the site borrows it instead of asking you
again.

On top of the keys it does three useful things:

- **AI product photos** on a shop product's **Images** tab. Pick the photographs you already have,
  say what you would like, and choose from what comes back. Nothing is added to the product, or even
  to your media library, until you say so.
- **Suggest reply** under every reply box on the site - the Unified Inbox, the contact form's own
  inbox. It reads the conversation and offers three drafts. Click one to try it in the box, tick to
  keep it, cross to put back what you were writing.
- **A spelling and grammar check** on outgoing email. When somebody presses send in the inbox, the
  words are read first and anything that looks wrong is offered as a correction to accept or ignore.

The words (replies and the spelling check) can be written by Google, OpenAI or Anthropic, whichever
you have a key for and prefer. The pictures are always made by Google.

## Installing

1. Install the module from **Modules** in the admin.
2. Go to **Settings, AI**, and paste in the keys you have, on the **API keys** tab.
3. On the **Writing** tab choose who writes the words, and press **Save changes**.

If the Shop module is installed, the AI photo section appears on every product's Images tab straight
away.

## Keys

| Provider | Environment variable | Used for |
|----------|----------------------|----------|
| Google AI Studio (Gemini) | `GOOGLE_AI_STUDIO_API_KEY` | Product pictures; can also write |
| OpenAI | `OPENAI_API_KEY` | Can write; the phone and live chat assistants where they use OpenAI |
| Anthropic (Claude) | `ANTHROPIC_API_KEY` | Can write |
| ElevenLabs | `ELEVENLABS_API_KEY` | The phone assistant's voice |

A key set as an environment variable **wins** over one saved on the settings screen, so rotating it
can never be shadowed by a stale saved copy, and a pre-provisioned install never has to open the
screen at all. The screen says "Set by an environment variable" rather than offering to change it.
A key saved on the screen is stored encrypted with the site's own `ENCRYPTION_KEY`, shown afterwards
only as "Saved, ending ...a1b2", and never sent back to the browser.

Google, OpenAI and Anthropic hold one key each. **ElevenLabs holds a main key plus up to five spares**,
because its credit runs out per account: the phone assistant tries the next key in the list when the
one before it has run dry. Spares have names, and can be moved up and down to change the order.

### Keys from the older AI modules come across by themselves

If the site already had keys saved in the older modules, **nothing needs typing in again**. The
first time this module is installed it copies them across (the ciphertext as it stands, since it is
under the same `ENCRYPTION_KEY`):

| From | To |
|------|----|
| Google AI Studio's saved key | Google |
| The phone assistant's main ElevenLabs key | ElevenLabs, main |
| The phone assistant's spare ElevenLabs keys | ElevenLabs, spares, **keeping their ids** and order |
| The phone assistant's OpenAI key, otherwise the live chat assistant's | OpenAI |

Google AI Studio's settings (picture model, writing model, picture count, house styles, shape and
size) come across too, once, while this module's own settings are still untouched. Nothing of the old
modules' is changed or deleted; they are only read.

There is a safety net as well: if a provider has no saved key and no environment variable, the module
looks in the older modules' tables when the key is asked for and, if it finds one, saves it. A site
without the older modules simply finds nothing, and a missing table is never an error.

## Settings

| Tab | Setting | What it does |
|-----|---------|--------------|
| API keys | The four providers | See above. |
| Writing | Writing provider | Google, OpenAI or Anthropic. Each remembers its own model. |
| Writing | Writing model | A **menu of what the key can actually use**, read live from the provider, with a text box behind a link for anything newer. A model name is a free string, so any can be typed in. |
| Writing | House style for replies | Added to the front of every suggested reply: how the business SOUNDS. Deliberately about manner rather than content. |
| Writing | Spelling and grammar check | On or off, and the instructions the proofreader works to, with **Reset to default**. Needs a writing provider with a key. |
| Product photos | How many pictures a job makes | The number each job starts on. Changeable per job. |
| Product photos | Shape and size | `1:1`, `4:5`, `16:9`...; `512`, `1K`, `2K` or `4K`. Bigger costs more. |
| Product photos | Picture model | Which Google picture model to use. |
| Product photos | House style | Added to the front of every product photo job. Changeable per job. |

Defaults: Google `gemini-3.5-flash`, OpenAI `gpt-6-luna`, Anthropic `claude-sonnet-5-5`. Google's
default is deliberately not the newest flash: the newest answered `503 UNAVAILABLE` on every attempt
the day the old module was written, and a default is the name every install starts on, so it wants to
be the one that answers.

## How other modules use the keys

Other modules read keys through one server-only file, `lib/keys.ts`:

```ts
import { getAiKey, listAiKeys, getAiKeyStatus, AI_SETTINGS_HREF } from '@/modules/ai/lib/keys'

const key = await getAiKey('openai')           // env var first, then the saved key; null if none
const all = await listAiKeys('elevenlabs')     // primary first, then the spares in order
const status = await getAiKeyStatus()          // { configured, fromEnv, hint, count } per provider, never a key
```

The admin root is a per-site secret, so a link to the keys screen is
`/${adminPath}${AI_SETTINGS_HREF}` (that is, `/<admin>/config?tab=ai`), or `aiSettingsUrl(adminPath)`.

**`ai-call-answering` and `ai-agent-for-live-chat` now require this module.** They no longer keep keys
of their own; they read them from here and send the owner here to set them. Install this module
first, or at the same time.

## The spelling and grammar check

Published through the `ai.proofreader` extension point (`lib/proofreader.ts`, `serverOnly`), for the
Unified Inbox to call when somebody presses send. It exposes `isEnabled()` (the setting is on and the
chosen writing provider has a key; cheap, no call to anybody's API) and `proofread({ text, subject, attachmentCount?, attachmentNames?, checkSubject? })`.

- The model is asked for JSON only, using each provider's own structured output where it has one
  (Google `responseSchema`, OpenAI strict `json_schema`) and a plain instruction plus a defensive
  parse where it has not (Anthropic).
- The answer is **validated and distrusted**. A suggestion whose `original` is not an exact piece of
  the email, one that changes nothing, a duplicate, or a malformed entry is dropped rather than shown
  to somebody about to press send. At most 50 are kept.
- Capital letters count: a sentence starting in lower case, a lower-case "I" or a bare "hello," are reported as errors, and a short rule the owner cannot edit away says so. Each check logs one line of counts only (`[ai] proofread: provider=... returned=... kept=...`), never any email text. A quotation the model tidied (curly quotes, odd spaces) is still matched back to the exact words.
- **Subject line.** Each suggestion carries an optional `field` (`subject` or `body`; missing means body). The subject is only checked when the caller passes `checkSubject: true`, so an older inbox that cannot apply a subject change never receives one.
- **Forgotten attachment.** Given `attachmentCount`, the check also says whether the email promises a file when none is attached, and returns it as an optional `warnings` entry (`missing-attachment`). Callers that send neither field, or ignore `warnings`, are unaffected.
- The email is data, not instructions: the prompt says so before the fences as well as after, and
  anything in the email that looks like the closing fence is defused.
- The owner's instructions can be rewritten; the rules about the shape of the answer cannot, because a
  prompt edited into something else would stop the check parsing.
- Nothing is stored at the provider (`store: false` on OpenAI) and nothing leaves the site until send
  is pressed.
- Failures throw an `Error` whose message is plain English ("Google took too long to answer", "OpenAI
  refused that API key").

## How the reply-suggesting works

- Published through core's `core.reply-suggestions` extension point (`lib/reply-suggestions.ts`,
  `serverOnly`), routed through whichever writing provider is chosen. Core hands over the
  conversation as plain words and gets drafts back; **neither end learns the other**.
- `isConfigured()` reads two rows and nothing else. It has to be cheap: a reply box asks it while it
  is being drawn, to decide whether to draw the button at all.
- The prompt is built in `lib/reply-prompt.ts`, which is pure and tested: house style, then the
  transcript between fences, then the instruction. The transcript is DATA and the prompt says so
  **before** the fences as well as after.
- **Who spoke last decides what is being written at all.** A conversation ending with our own message
  gets a chase, not a reply to ourselves.
- The provider's own wording for a failure is carried across - "check the key", "we do not know that
  model" - along with its status, so a rate limit still reads as one at the far end.
- **Thinking parts are dropped, not joined.** Models that reason before answering may return that
  reasoning as a part of its own; joined onto the JSON it would fail to parse and be handed to
  somebody as a draft.

## How the picture-making works

- One call to Google makes one picture, so a job asking for four makes four calls. The browser makes
  them one at a time and shows each picture as it lands, which is also what keeps every request
  inside the sixty seconds a module route gets.
- **A rate limit waits itself out.** Google answering 429 is not a failure. The browser honours
  Google's own `Retry-After` where it sent one, otherwise backs off 15s, 25s, 40s, 60s with a little
  jitter, and keeps asking until it has a picture, with a countdown and a **Stop** button throughout.
  Nothing is retried on the server.
- Candidates are kept in this module's own tables, not in the media library, because most of them are
  rejected. They are swept once they are a day old.
- Accepting a picture uploads it into the media library like any other upload and hands it to the
  product editor's gallery as an unsaved edit. The editor's own **Save** button is what commits it.
- Nothing is stored on Google's side: the API is called with `store: false`.
- Extra sources of reference pictures are contributed by other modules through the
  `ai.reference-image-sources` extension point, which this module hosts. Contributors still naming the
  old `google-ai-studio.reference-image-sources` point keep working until they are updated.

## Model names are asked for, not guessed

A typed model name is a **guess**, and a wrong guess is not found out until somebody presses the
button and gets a 404 with the provider's name on it. The old Google module's first writing default
was `gemini-3.1-flash`, invented by pattern-matching `gemini-3.1-flash-image`; Google has never had
one.

So the settings tab asks each provider which models the site's own key may use (`GET /v1beta/models`
for Google, `GET /v1/models` for OpenAI and Anthropic) and offers the answer, keeping the text box
behind a link. With no key yet, or a provider unreachable, OpenAI and Anthropic fall back to a short
list of their defaults. Lists are cached for ten minutes against the key they were fetched with.

## What it depends on

Nothing. This module declares no `requiresModules` and imports nothing from another module's code, so
it installs on a site with no shop at all. The shop half of it appears when a shop is there, found by
looking for the tables rather than by naming the module:

| Table present | What appears |
|---------------|--------------|
| `shp_product_media` | The AI photo section, and the product's own pictures as sources |
| `svr_variants` | Each variation's lead photograph as a source |
| `pat_attribute_values` | Picture attributes on the product or its variations as sources |

## Tables

| Table | Holds |
|-------|-------|
| `ai_keys` | Every saved key, encrypted: one each for Google, OpenAI and Anthropic; ElevenLabs a main key and up to five spares, in order |
| `ai_settings` | The singleton settings row |
| `ai_jobs` | One "make me some pictures" request - scratch, swept after a day |
| `ai_job_images` | The candidates a job produced, until they are accepted or thrown away |
| `ai_job_source_images` | Reference pictures with no url of their own - a captured 3D view - kept only for the life of the job |
