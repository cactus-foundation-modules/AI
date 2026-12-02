'use client'

import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { TabStrip } from '@/components/admin/TabStrip'
import { useTabParam } from '@/components/admin/useTabParam'
import { SettingsHeaderActions, SettingsHeaderStatus } from '@/components/admin/SettingsHeaderActions'
import { InfoTip } from '@/components/admin/InfoTip'

const API = '/api/m/ai/admin/settings'
const KEYS_API = '/api/m/ai/admin/keys'
const MODELS_API = '/api/m/ai/admin/models'

// The shapes below are declared here rather than imported from lib/: they are a
// few strings each, and a client component has no business reaching into files
// that read keys or talk to providers.

type Provider = 'google' | 'openai' | 'anthropic' | 'elevenlabs'
type WritingProvider = 'google' | 'openai' | 'anthropic'

type Model = { id: string, label: string }

type ModelLists = {
  image: Model[]
  text: Record<WritingProvider, Model[]>
  notes: Record<WritingProvider, string>
}

const NO_MODELS: ModelLists = {
  image: [],
  text: { google: [], openai: [], anthropic: [] },
  notes: { google: '', openai: '', anthropic: '' },
}

type KeyStatus = { configured: boolean, fromEnv: boolean, hint: string | null, count: number }

type ElevenLabsKey = { id: string, label: string, hint: string | null, fromEnv: boolean, readable: boolean }

type KeysState = {
  status: Record<Provider, KeyStatus>
  envVars: Record<Provider, string>
  elevenlabs: ElevenLabsKey[]
  maxElevenLabsFallbacks: number
}

type State = {
  keys: KeysState
  imageModel: string
  defaultImageCount: number
  productPhotoPrompt: string
  replyHouseStyle: string
  aspectRatio: string
  imageSize: string
  writingProvider: WritingProvider
  textModels: Record<WritingProvider, string>
  proofreadEnabled: boolean
  proofreadInstructions: string
  housePromptDefault: string
  replyHouseStyleDefault: string
  proofreadInstructionsDefault: string
  maxImageCount: number
  aspectRatios: string[]
  imageSizes: string[]
  hasShop: boolean
}

type Draft = {
  keys: Record<Provider, string>
  imageModel: string
  defaultImageCount: number
  productPhotoPrompt: string
  replyHouseStyle: string
  aspectRatio: string
  imageSize: string
  writingProvider: WritingProvider
  textModels: Record<WritingProvider, string>
  proofreadEnabled: boolean
  /** Shown as the standard wording while the saved value is empty. */
  proofreadInstructions: string
  newFallbackLabel: string
  newFallbackKey: string
}

function draftOf(state: State): Draft {
  return {
    // Never seeded from the server: a key is not sent back, and an empty box
    // means "leave whatever is saved alone".
    keys: { google: '', openai: '', anthropic: '', elevenlabs: '' },
    imageModel: state.imageModel,
    defaultImageCount: state.defaultImageCount,
    productPhotoPrompt: state.productPhotoPrompt,
    replyHouseStyle: state.replyHouseStyle,
    aspectRatio: state.aspectRatio,
    imageSize: state.imageSize,
    writingProvider: state.writingProvider,
    textModels: state.textModels,
    proofreadEnabled: state.proofreadEnabled,
    proofreadInstructions: state.proofreadInstructions || state.proofreadInstructionsDefault,
    newFallbackLabel: '',
    newFallbackKey: '',
  }
}

const PROVIDER_NAMES: Record<WritingProvider, string> = {
  google: 'Google',
  openai: 'OpenAI',
  anthropic: 'Anthropic',
}

/**
 * A model setting: the provider's own list where we could get it, a text box
 * where we could not, and a way between the two whichever way round you start.
 *
 * A model is a free string all the way down, so that one named this morning
 * needs no module release to use. A typed name is also a guess, and a wrong
 * guess is not found out until somebody presses the button an hour later and
 * gets a 404 with the provider's name on it. So the list is offered and the box
 * is kept.
 */
function ModelField({ label, hint, value, options, note, providerName, disabled, onChange }: {
  label: string
  hint: ReactNode
  value: string
  options: Model[]
  /** Why there is no list, when there is no list. */
  note: string
  providerName: string
  disabled: boolean
  onChange: (value: string) => void
}) {
  const known = options.some((model) => model.id === value)
  // 'auto' follows the saved value: a name on the list gets the list, and a
  // name that is not on it gets the box, so somebody looking at a setting that
  // does not work sees the thing they typed rather than a menu quietly showing
  // something else.
  const [mode, setMode] = useState<'auto' | 'list' | 'text'>('auto')
  const showList = options.length > 0 && (mode === 'list' || (mode === 'auto' && known))

  return (
    <div className="field">
      <label>{label}</label>
      {showList ? (
        <select
          value={known ? value : ''}
          disabled={disabled}
          style={{ maxWidth: '22rem' }}
          onChange={(e) => onChange(e.target.value)}
        >
          {!known && <option value="" disabled>Choose a model</option>}
          {options.map((model) => (
            <option key={model.id} value={model.id}>
              {model.label === model.id ? model.id : `${model.label} - ${model.id}`}
            </option>
          ))}
        </select>
      ) : (
        <input type="text" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
      )}

      {options.length > 1 && !known && (
        <p className="field-hint" style={{ color: 'var(--color-danger)' }}>
          {providerName}&rsquo;s list has no <strong>{value || 'model'}</strong> on this key. If that is
          deliberate, carry on; if nothing comes back when you use it, pick one from the list instead.
        </p>
      )}

      <p className="field-hint">
        {hint}
        {' '}
        {options.length > 0 ? (
          <button
            type="button"
            className="btn btn-link btn-sm"
            onClick={() => setMode(showList ? 'text' : 'list')}
          >
            {showList ? 'Type a name instead' : `Choose from ${providerName}’s list`}
          </button>
        ) : note}
      </p>
    </div>
  )
}

/** One provider's key: paste, replace, remove, and what is saved. */
function KeyField({ provider, title, help, status, envVar, value, busy, onChange, onRemove }: {
  provider: Provider
  title: string
  help: ReactNode
  status: KeyStatus
  envVar: string
  value: string
  busy: boolean
  onChange: (value: string) => void
  onRemove: () => void
}) {
  return (
    <div className="field">
      <label htmlFor={`ai-key-${provider}`}>{title}</label>
      {status.fromEnv ? (
        <div className="alert alert-info">
          Set by an environment variable. It is set on this site&rsquo;s hosting as <code>{envVar}</code>,
          so there is nothing to type in; change it where it is set and it takes effect on the next deploy.
          {status.hint && <> It ends <strong>{status.hint}</strong>.</>}
        </div>
      ) : (
        <>
          <input
            id={`ai-key-${provider}`}
            type="password"
            autoComplete="off"
            value={value}
            placeholder={status.configured ? 'A key is saved. Type a new one to replace it.' : 'Paste your key here'}
            onChange={(e) => onChange(e.target.value)}
          />
          <p className="field-hint">
            {status.configured && (
              <>
                <strong>Saved{status.hint ? `, ending ${status.hint}` : ''}.</strong>
                {' '}
              </>
            )}
            {help}
            {status.configured && (
              <>
                {' '}
                <button type="button" className="btn btn-link btn-sm" disabled={busy} onClick={onRemove}>
                  Remove the saved key
                </button>
              </>
            )}
          </p>
        </>
      )}
    </div>
  )
}

const SUB_TABS = [
  { key: 'keys', label: 'API keys' },
  { key: 'writing', label: 'Writing' },
  { key: 'photos', label: 'Product photos' },
] as const
type SubTab = typeof SUB_TABS[number]['key']

export function AiSettingsTab() {
  const [sub, setSub] = useTabParam<SubTab>('sub', 'keys', SUB_TABS.map((t) => t.key))
  const [saved, setSaved] = useState<State | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  // Asked of each provider, once the settings are in, so a model name is chosen
  // rather than typed from memory. A soft failure everywhere: no key, no
  // network, a rate limit - the fields fall back to the boxes they have always
  // been.
  const [models, setModels] = useState<ModelLists>(NO_MODELS)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')

  const load = useCallback(async () => {
    try {
      const res = await fetch(API)
      if (!res.ok) return
      const state = await res.json() as State
      setSaved(state)
      setDraft(draftOf(state))
    } catch { /* retry on next open */ }
  }, [])

  const loadModels = useCallback(async () => {
    try {
      const res = await fetch(MODELS_API)
      if (!res.ok) return
      setModels(await res.json() as ModelLists)
    } catch { /* the text boxes still work */ }
  }, [])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      await Promise.resolve()
      if (cancelled) return
      await load()
      if (!cancelled) await loadModels()
    })()
    return () => { cancelled = true }
  }, [load, loadModels])

  /** A key action that takes effect at once: remove, add a spare, move, rename. */
  const keyAction = useCallback(async (body: Record<string, unknown>): Promise<boolean> => {
    setBusy(true)
    setMsg('')
    setErr('')
    try {
      const res = await fetch(KEYS_API, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      const answer = await res.json().catch(() => null) as (KeysState & { error?: string }) | null
      if (!res.ok || !answer) {
        setErr(answer?.error ?? 'Could not change that key.')
        return false
      }
      setSaved((current) => (current ? { ...current, keys: answer } : current))
      void loadModels()
      return true
    } catch {
      setErr('Could not reach the site to change that key.')
      return false
    } finally {
      setBusy(false)
    }
  }, [loadModels])

  const save = useCallback(async () => {
    if (!draft) return
    setBusy(true)
    setMsg('')
    setErr('')
    try {
      // Keys first: a model chosen for a provider is only checkable once its key
      // is in.
      for (const provider of ['google', 'openai', 'anthropic', 'elevenlabs'] as const) {
        const apiKey = draft.keys[provider].trim()
        if (!apiKey) continue
        const res = await fetch(KEYS_API, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ action: 'set', provider, apiKey }),
        })
        if (!res.ok) {
          const answer = await res.json().catch(() => null) as { error?: string } | null
          setErr(answer?.error ?? 'Could not save a key.')
          return
        }
      }

      const res = await fetch(API, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          imageModel: draft.imageModel,
          defaultImageCount: draft.defaultImageCount,
          productPhotoPrompt: draft.productPhotoPrompt,
          replyHouseStyle: draft.replyHouseStyle,
          aspectRatio: draft.aspectRatio,
          imageSize: draft.imageSize,
          writingProvider: draft.writingProvider,
          textModels: draft.textModels,
          proofreadEnabled: draft.proofreadEnabled,
          // The standard wording is stored as nothing, so that an install which
          // has never rewritten it keeps following the module's own improvements.
          proofreadInstructions: saved && draft.proofreadInstructions.trim() === saved.proofreadInstructionsDefault.trim()
            ? ''
            : draft.proofreadInstructions,
        }),
      })
      const answer = await res.json().catch(() => null) as (State & { error?: string }) | null
      if (!res.ok || !answer) {
        setErr(answer?.error ?? 'Could not save those settings.')
        return
      }
      setSaved(answer)
      setDraft(draftOf(answer))
      setMsg('Saved.')
      // A key pasted in - or taken out - changes what the providers will tell us,
      // and each list is cached against the key it was fetched with.
      void loadModels()
    } catch {
      setErr('Could not reach the site to save those settings.')
    } finally {
      setBusy(false)
    }
  }, [draft, saved, loadModels])

  if (!saved || !draft) return <p className="field-hint">Loading…</p>

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft({ ...draft, [key]: value })
  const setKey = (provider: Provider, value: string) => setDraft({ ...draft, keys: { ...draft.keys, [provider]: value } })
  const setTextModel = (provider: WritingProvider, value: string) => (
    setDraft({ ...draft, textModels: { ...draft.textModels, [provider]: value } })
  )

  const keys = saved.keys
  const writingProvider = draft.writingProvider
  const writingName = PROVIDER_NAMES[writingProvider]
  const writingHasKey = keys.status[writingProvider].configured || draft.keys[writingProvider].trim() !== ''
  const eleven = keys.elevenlabs
  const elevenFallbackCount = Math.max(eleven.length - 1, 0)

  const addFallback = async () => {
    if (!draft.newFallbackKey.trim()) return
    const ok = await keyAction({ action: 'add', label: draft.newFallbackLabel.trim(), apiKey: draft.newFallbackKey.trim() })
    if (ok) setDraft((current) => (current ? { ...current, newFallbackLabel: '', newFallbackKey: '' } : current))
  }

  return (
    <div>
      <TabStrip
        items={SUB_TABS.map((t) => ({ key: t.key, label: t.label, active: t.key === sub, onClick: () => setSub(t.key) }))}
      />

      <SettingsHeaderActions>
        <SettingsHeaderStatus message={msg} error={err} />
        <button type="button" className="btn btn-primary" onClick={() => { void save() }} disabled={busy}>
          {busy ? 'Saving…' : 'Save changes'}
        </button>
      </SettingsHeaderActions>

      {sub === 'keys' && (
        <div className="settings-cols">
          <div className="card">
            <div className="card-title">
              API keys
              <InfoTip>
                Every AI key this site uses lives here, so each is pasted in once. Other parts of the site that need
                one - the phone assistant, the live chat assistant, the inbox - read it from here. Keys are stored
                encrypted and never shown again; if you lose one, make another with the provider and paste it in.
              </InfoTip>
            </div>

            <KeyField
              provider="google"
              title="Google AI Studio (Gemini)"
              status={keys.status.google}
              envVar={keys.envVars.google}
              value={draft.keys.google}
              busy={busy}
              onChange={(value) => setKey('google', value)}
              onRemove={() => { void keyAction({ action: 'clear', provider: 'google' }) }}
              help={<>From <strong>aistudio.google.com</strong>, under Get API key. Makes product pictures, and can write.</>}
            />

            <KeyField
              provider="openai"
              title="OpenAI"
              status={keys.status.openai}
              envVar={keys.envVars.openai}
              value={draft.keys.openai}
              busy={busy}
              onChange={(value) => setKey('openai', value)}
              onRemove={() => { void keyAction({ action: 'clear', provider: 'openai' }) }}
              help={<>From <strong>platform.openai.com</strong>, under API keys. Can write, and powers the live chat and phone assistants where they use OpenAI.</>}
            />

            <KeyField
              provider="anthropic"
              title="Anthropic (Claude)"
              status={keys.status.anthropic}
              envVar={keys.envVars.anthropic}
              value={draft.keys.anthropic}
              busy={busy}
              onChange={(value) => setKey('anthropic', value)}
              onRemove={() => { void keyAction({ action: 'clear', provider: 'anthropic' }) }}
              help={<>From <strong>console.anthropic.com</strong>, under API keys. Can write.</>}
            />
          </div>

          <div className="card">
            <div className="card-title">
              ElevenLabs
              <InfoTip>
                ElevenLabs charges per account and its credit runs out per account, so the phone assistant can be given
                spare keys from other accounts and tries each in turn when the one before it has run dry. The first
                is the main key. Keys can be moved up and down to change the order they are tried in.
              </InfoTip>
            </div>

            {eleven.length === 0 && !keys.status.elevenlabs.fromEnv && (
              <KeyField
                provider="elevenlabs"
                title="Main key"
                status={keys.status.elevenlabs}
                envVar={keys.envVars.elevenlabs}
                value={draft.keys.elevenlabs}
                busy={busy}
                onChange={(value) => setKey('elevenlabs', value)}
                onRemove={() => { void keyAction({ action: 'clear', provider: 'elevenlabs' }) }}
                help={<>From <strong>elevenlabs.io</strong>, under your profile, API keys. Used by the phone assistant.</>}
              />
            )}

            {eleven.map((entry, index) => (
              <div className="field" key={entry.id}>
                <label>{index === 0 ? 'Main key' : `Spare key ${index}`}{entry.label ? ` - ${entry.label}` : ''}</label>
                {entry.fromEnv ? (
                  <div className="alert alert-info">
                    Set by an environment variable (<code>{keys.envVars.elevenlabs}</code>).
                    {entry.hint && <> It ends <strong>{entry.hint}</strong>.</>}
                  </div>
                ) : (
                  <>
                    <p className="field-hint" style={{ marginTop: 0 }}>
                      {entry.readable
                        ? <><strong>Saved{entry.hint ? `, ending ${entry.hint}` : ''}.</strong></>
                        : <>Saved, but this site cannot read it (it was encrypted somewhere else). Remove it and paste it in again.</>}
                    </p>
                    {index === 0 && (
                      <input
                        type="password"
                        autoComplete="off"
                        aria-label="Replace the main ElevenLabs key"
                        value={draft.keys.elevenlabs}
                        placeholder="Type a new key to replace this one"
                        onChange={(e) => setKey('elevenlabs', e.target.value)}
                      />
                    )}
                  </>
                )}
                <p className="field-hint">
                  <button
                    type="button"
                    className="btn btn-link btn-sm"
                    disabled={busy || index === 0 || entry.fromEnv}
                    onClick={() => { void keyAction({ action: 'move', id: entry.id, direction: 'up' }) }}
                  >
                    Move up
                  </button>
                  <button
                    type="button"
                    className="btn btn-link btn-sm"
                    disabled={busy || index === eleven.length - 1 || entry.fromEnv}
                    onClick={() => { void keyAction({ action: 'move', id: entry.id, direction: 'down' }) }}
                  >
                    Move down
                  </button>
                  {!entry.fromEnv && (
                    <button
                      type="button"
                      className="btn btn-link btn-sm"
                      disabled={busy}
                      onClick={() => { void keyAction({ action: 'remove', id: entry.id }) }}
                    >
                      Remove
                    </button>
                  )}
                </p>
              </div>
            ))}

            {elevenFallbackCount < keys.maxElevenLabsFallbacks && eleven.length > 0 && (
              <div className="field">
                <label>Add a spare key</label>
                <input
                  type="text"
                  autoComplete="off"
                  aria-label="Name for the spare key"
                  value={draft.newFallbackLabel}
                  placeholder="A name to know it by, such as the account email"
                  maxLength={80}
                  onChange={(e) => set('newFallbackLabel', e.target.value)}
                />
                <input
                  type="password"
                  autoComplete="off"
                  aria-label="Spare ElevenLabs key"
                  value={draft.newFallbackKey}
                  placeholder="Paste the spare key here"
                  style={{ marginTop: '0.5rem' }}
                  onChange={(e) => set('newFallbackKey', e.target.value)}
                />
                <p className="field-hint">
                  Up to {keys.maxElevenLabsFallbacks} spares after the main key. After adding one, open the phone
                  assistant&rsquo;s settings and set it up again so the spare account gets its own assistant.
                  {' '}
                  <button
                    type="button"
                    className="btn btn-link btn-sm"
                    disabled={busy || !draft.newFallbackKey.trim()}
                    onClick={() => { void addFallback() }}
                  >
                    Add this key
                  </button>
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {sub === 'writing' && (
        <div className="settings-cols">
          <div className="card">
            <div className="card-title">
              Writing
              <InfoTip>
                Who writes the words when this site needs some: reply drafts in the inbox and contact form, and the
                spelling and grammar check. Any of the three will do. Pressing Suggest reply sends that conversation to
                the provider you choose, and nothing leaves this site until somebody presses it. Nothing is ever sent
                to a customer without somebody reading it first.
              </InfoTip>
            </div>

            <div className="field">
              <label htmlFor="ai-writing-provider">Writing provider</label>
              <select
                id="ai-writing-provider"
                value={writingProvider}
                style={{ maxWidth: '14rem' }}
                onChange={(e) => set('writingProvider', e.target.value as WritingProvider)}
              >
                <option value="google">Google (Gemini)</option>
                <option value="openai">OpenAI</option>
                <option value="anthropic">Anthropic (Claude)</option>
              </select>
              <p className="field-hint">
                Each charges for what it writes, so it is worth a look at the one you choose.
              </p>
              {!writingHasKey && (
                <div className="alert alert-info">
                  There is no {writingName} key yet, so nothing can be written with it. Add one on the API keys tab.
                </div>
              )}
            </div>

            <ModelField
              label={`${writingName} writing model`}
              value={draft.textModels[writingProvider]}
              options={models.text[writingProvider]}
              note={models.notes[writingProvider]}
              providerName={writingName}
              disabled={busy}
              onChange={(value) => setTextModel(writingProvider, value)}
              hint={<>Which of {writingName}&rsquo;s models writes. Each provider remembers its own choice.</>}
            />

            <div className="field">
              <label>House style for replies</label>
              <textarea
                rows={5}
                value={draft.replyHouseStyle}
                onChange={(e) => set('replyHouseStyle', e.target.value)}
              />
              <p className="field-hint">
                How your business sounds when it writes to somebody - formal or friendly, brisk or chatty,
                what you would never say. Not what to say: that is the conversation&rsquo;s business, and a house
                style that starts answering questions will happily invent the answers.
                {draft.replyHouseStyle !== saved.replyHouseStyleDefault && (
                  <>
                    {' '}
                    <button
                      type="button"
                      className="btn btn-link btn-sm"
                      onClick={() => set('replyHouseStyle', saved.replyHouseStyleDefault)}
                    >
                      Restore the standard wording
                    </button>
                  </>
                )}
              </p>
            </div>
          </div>

          <div className="card">
            <div className="card-title">
              Spelling and grammar check
              <InfoTip>
                When somebody presses send on an email in the inbox, the words are read first and anything that looks
                wrong is offered as a correction to accept or ignore. It uses the writing provider on the left, so it
                needs one with a key. The text of the email is sent to that provider for the check, and only when send
                is pressed.
              </InfoTip>
            </div>

            <div className="field">
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={draft.proofreadEnabled}
                  onChange={(e) => set('proofreadEnabled', e.target.checked)}
                />
                {' '}Check emails for spelling and grammar before they are sent from the inbox
              </label>
              {draft.proofreadEnabled && !writingHasKey && (
                <p className="field-hint" style={{ color: 'var(--color-danger)' }}>
                  This needs a writing provider with a key, and there is no {writingName} key yet. Until there is,
                  emails go out unchecked.
                </p>
              )}
            </div>

            <div className="field">
              <label>What the check should look for</label>
              <textarea
                rows={7}
                value={draft.proofreadInstructions}
                disabled={!draft.proofreadEnabled}
                onChange={(e) => set('proofreadInstructions', e.target.value)}
              />
              <p className="field-hint">
                The brief the proofreader works to. The standard one corrects genuine errors only and leaves your
                voice, names, prices and signatures alone; loosen or tighten it as you like.
                {draft.proofreadInstructions.trim() !== saved.proofreadInstructionsDefault.trim() && (
                  <>
                    {' '}
                    <button
                      type="button"
                      className="btn btn-link btn-sm"
                      onClick={() => set('proofreadInstructions', saved.proofreadInstructionsDefault)}
                    >
                      Reset to default
                    </button>
                  </>
                )}
              </p>
            </div>
          </div>
        </div>
      )}

      {sub === 'photos' && (
        <div className="settings-cols">
          <div className="card">
            <div className="card-title">
              Product photos
              <InfoTip>
                With the Shop installed, a product&rsquo;s Images tab gains an AI photo section. It uses your Google
                key, and Google charges for every picture, so the settings here are worth a moment&rsquo;s thought.
              </InfoTip>
            </div>

            {!saved.hasShop && (
              <div className="alert alert-info">
                There is no shop on this site yet, so there is nothing for the picture-making to attach
                itself to. The settings keep until there is.
              </div>
            )}

            <div className="field">
              <label>How many pictures a job makes</label>
              <input
                type="number"
                min={1}
                max={saved.maxImageCount}
                value={draft.defaultImageCount}
                style={{ maxWidth: '8rem' }}
                onChange={(e) => set('defaultImageCount', Math.min(Math.max(Number(e.target.value) || 1, 1), saved.maxImageCount))}
              />
              <p className="field-hint">
                The number each job starts on. It can be changed for any one job, and every picture is
                charged for separately, so three is a sensible place to start.
              </p>
            </div>

            <div className="field">
              <label>Shape</label>
              <select value={draft.aspectRatio} style={{ maxWidth: '10rem' }} onChange={(e) => set('aspectRatio', e.target.value)}>
                {saved.aspectRatios.map((ratio) => <option key={ratio} value={ratio}>{ratio}</option>)}
              </select>
              <p className="field-hint">What shape new pictures come out. Square suits most product listings.</p>
            </div>

            <div className="field">
              <label>Size</label>
              <select value={draft.imageSize} style={{ maxWidth: '10rem' }} onChange={(e) => set('imageSize', e.target.value)}>
                {saved.imageSizes.map((size) => <option key={size} value={size}>{size}</option>)}
              </select>
              <p className="field-hint">
                Bigger costs more and takes longer. 2K is plenty for a product page.
              </p>
            </div>

            <ModelField
              label="Picture model"
              value={draft.imageModel}
              options={models.image}
              note={models.notes.google}
              providerName="Google"
              disabled={busy}
              onChange={(value) => set('imageModel', value)}
              hint={<>Which of Google&rsquo;s picture models to use. Pictures are always made by Google. Leave it alone unless Google has named a new one and you would like to try it.</>}
            />
          </div>

          <div className="card">
            <div className="card-title">Picture style</div>
            <div className="field">
              <label>House style</label>
              <textarea
                rows={5}
                value={draft.productPhotoPrompt}
                onChange={(e) => set('productPhotoPrompt', e.target.value)}
              />
              <p className="field-hint">
                Added to the front of every product photo job - the way your photographs always look,
                rather than what any one of them is of. It can be adjusted for a single job without
                changing it here.
                {draft.productPhotoPrompt !== saved.housePromptDefault && (
                  <>
                    {' '}
                    <button
                      type="button"
                      className="btn btn-link btn-sm"
                      onClick={() => set('productPhotoPrompt', saved.housePromptDefault)}
                    >
                      Restore the standard wording
                    </button>
                  </>
                )}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
