/**
 * Google Antigravity channel backed by the official Antigravity CLI (ACP).
 *
 * The plugin never sees a Google token: `agy acp` owns the official sign-in and
 * the request stream. A private no-tools agent definition keeps the CLI from
 * running its own shell/file/browser tools, so DSH remains the agent loop.
 */
import { blockText, instructionText } from '../convert.js'
import { message } from '../copy.js'
import { locateCli, ensureAgentProfile, defaultGeminiDir, loginWithCli, FALLBACK_MODELS, modelSpec } from '../antigravity/cli.js'
import { disposeTransports, finishReason, mapUsage, transportFor } from '../antigravity/acp.js'
import { openBrowser } from '../oauth.js'

/** Reasoning levels any model on this channel may declare. */
const REASONING = {
  efforts: [
    { id: 'low', name: 'Low' },
    { id: 'medium', name: 'Medium' },
    { id: 'high', name: 'High' },
    { id: 'xhigh', name: 'Extra' },
  ],
  defaultEffort: 'high',
}

/**
 * Antigravity ACP's `systemPrompt.append` rejects the full DSH system prompt
 * (tool/MCP/policy-heavy, ~10 KB) with an upstream `RESOURCE_EXHAUSTED (429)`,
 * while a compact identity prompt is accepted. Keep only the first two
 * paragraphs (agent identity and model identity) and add a direct-answer
 * instruction; the no-tools agent cannot use the omitted tool sections anyway.
 * @param text - complete DSH system prompt.
 * @returns a compact prompt safe for Antigravity ACP.
 */
function compactSystemPrompt(text) {
  const source = String(text ?? '').trim()
  if (source.length === 0) return ''
  // Do not forward the full DSH system prompt: Antigravity's ACP
  // systemPrompt.append has a small safe budget and rejects the tool/MCP-heavy
  // 10 KB DSH prompt with an upstream 429. A neutral identity is sufficient for
  // this no-tools model route.
  return "You are a helpful assistant. Answer the user's messages directly and concisely."
}

/**
 * Derive a local session title so the DSH title provider does not open a second
 * concurrent Antigravity model request. The official CLI has a per-account
 * request budget and an auxiliary title call is not worth spending it on.
 * @param options - title request.
 * @returns a short title.
 */
function localTitle(options) {
  const messages = Array.isArray(options.messages) ? options.messages : []
  const source = messages.map(message => blockText(message.content)).find(text => text.trim().length > 0) ?? ''
  const firstLine = source.split(/\r?\n/u).map(line => line.trim()).find(line => line.length > 0) ?? 'New chat'
  return firstLine.replace(/\s+/gu, ' ').slice(0, 60)
}

/**
 * Force Google's account chooser before the consent page. The official CLI
 * prints a consent URL tied to its PKCE state; adding `select_account` keeps
 * that state intact while letting the user choose which Google account to use.
 * @param raw - URL printed by `agy acp --login`.
 * @returns the URL to open.
 */
function withAccountChooser(raw) {
  try {
    const url = new URL(raw)
    url.searchParams.set('prompt', 'select_account consent')
    return url.href
  } catch (_notAUrl) {
    return raw
  }
}

/** Turn one ACP error into a harness failure. */
function failureOf(error) {
  const code = String(error?.code ?? '')
  const diagnostics = error?.diagnostics !== null && typeof error?.diagnostics === 'object'
    ? error.diagnostics
    : undefined
  const withDiagnostics = failure => diagnostics === undefined || Object.keys(diagnostics).length === 0
    ? failure
    : { ...failure, diagnostics }
  if (code === 'INVALID_CREDENTIAL') return withDiagnostics({ message: String(error?.message ?? error), code: 'INVALID_CREDENTIAL' })
  if (code === 'ABORTED') return withDiagnostics({ message: 'aborted', code: 'ABORTED' })
  if (code === 'STREAM_CLOSED') return withDiagnostics({ message: String(error?.message ?? error), code: 'STREAM_CLOSED' })
  if (code === 'TRANSPORT' || code === 'TIMEOUT') return withDiagnostics({ message: String(error?.message ?? error), code: 'TRANSPORT' })
  if (code === 'QUOTA') return withDiagnostics({ message: String(error?.message ?? error), code: 'QUOTA' })
  return withDiagnostics({ message: String(error?.message ?? error), code: 'SERVER' })
}

export default {
  id: 'antigravity',
  route: 'google-antigravity',
  name: { zh: 'Google Antigravity', en: 'Google Antigravity' },
  authMethod: 'cli',
  // v0.4.6 moved to the default ~/.gemini CLI profile; old private-profile
  // grants must re-authenticate so the card identity matches the process.
  requiresFlow: 'acp-default',
  models: FALLBACK_MODELS,

  /** Reasoning levels any model on this channel may declare. */
  reasoningEfforts: REASONING.efforts,

  /** The wire value one reasoning level sends; Antigravity accepts the level name. */
  wireValue(level) {
    return REASONING.efforts.find(effort => effort.id === level)?.id ?? level
  },

  /**
   * Sign in through the official CLI. `agy acp` reuses the OS keyring session;
   * when no session exists it opens the official Google sign-in flow.
   * @param request - interaction, cancellation, and config.
   * @returns the grant to store.
   */
  async login({ interaction, signal, config }) {
    const cliPath = await locateCli(config)
    if (cliPath === undefined) throw new Error(message(config.lang, 'antigravityCliMissing'))
    const geminiDir = defaultGeminiDir(config)
    ensureAgentProfile(geminiDir)
    interaction.notify({ message: message(config.lang, 'antigravityChecking') })
    const login = await loginWithCli({
      cliPath,
      geminiDir,
      signal,
      promptForCode: async url => {
        const browserUrl = withAccountChooser(url)
        interaction.notify({ message: message(config.lang, 'openAntigravity'), url: browserUrl })
        if (config.openBrowser !== false) openBrowser(browserUrl)
        return await interaction.prompt({
          kind: 'text',
          message: message(config.lang, 'antigravityPastePrompt'),
          placeholder: message(config.lang, 'antigravityCodePlaceholder'),
        })
      },
    })
    const transport = transportFor({ cliPath, geminiDir })
    let tierName
    try {
      const auth = await transport.authenticate(signal)
      tierName = auth?._meta?.antigravity?.tier?.name
    } catch (_tierUnavailable) {
      /* the terminal login already succeeded */
    }
    try {
      const models = await transport.listModels(signal)
      if (models.length === 0) throw new Error(message(config.lang, 'antigravityNoModels'))
    } catch (error) {
      if (error?.code === 'ABORTED') throw error
      throw new Error(message(config.lang, 'antigravityCliFailed', { ERROR: String(error?.message ?? error) }))
    }
    return {
      flow: 'acp-default',
      clientId: 'antigravity-cli',
      accessToken: 'antigravity-cli',
      account: login.email ?? tierName ?? 'Antigravity CLI',
      transport: 'acp',
      cliPath,
      geminiDir,
    }
  },

  /**
   * Describe one model's capacity and reasoning levels.
   * @param model - model id.
   * @returns catalog metadata, or undefined for an unknown custom id.
   */
  modelInfo(model) {
    const spec = modelSpec(model)
    if (spec === undefined) return undefined
    return {
      ...spec,
      reasoning: {
        efforts: spec.efforts,
        ...spec.defaultEffort === undefined ? {} : { defaultEffort: spec.defaultEffort },
      },
    }
  },

  /**
   * Ask the official CLI which models the account may use.
   * @param credential - stored ACP credential.
   * @param config - plugin config.
   * @returns discovered model entries.
   */
  async discoverModels(credential, config) {
    const transport = transportFor(credential)
    return await transport.listModels()
  },

  /**
   * Stream one request through the official ACP server.
   * @param options - harness request.
   * @param credential - stored ACP credential.
   * @param context - config, resolved images, and selected wire effort.
   */
  async *stream(options, credential, context) {
    // DSH generates a session title through the same model route. Answer it
    // locally: a second ACP session competes with the main turn for the
    // account's limited request budget and can surface a 429.
    if (options.purpose === 'session-title') {
      const title = localTitle(options)
      yield { type: 'block-start', index: 0, blockType: 'text' }
      yield { type: 'text-delta', index: 0, text: title }
      yield { type: 'block-end', index: 0, block: { type: 'text', text: title } }
      yield { type: 'finish', reason: { kind: 'stop' } }
      return
    }
    const transport = transportFor(credential, context.logger)
    const requested = String(options.model ?? '')
    const suffix = /-(low|medium|high|xhigh)$/u.exec(requested)
    const model = modelSpec(requested) === undefined && suffix !== null && modelSpec(requested.slice(0, -suffix[0].length)) !== undefined
      ? requested.slice(0, -suffix[0].length)
      : requested
    let text
    let reasoning
    let nextIndex = 0
    try {
      for await (const event of transport.stream(model === options.model ? options : { ...options, model }, {
        images: context.images,
        system: compactSystemPrompt(instructionText(options)),
        wireEffort: context.wireEffort ?? (suffix === null ? options.reasoningEffort : suffix[1]),
      })) {
        if (event.type === 'text') {
          if (text === undefined) {
            text = { index: nextIndex++, value: '' }
            yield { type: 'block-start', index: text.index, blockType: 'text' }
          }
          text.value += event.text
          yield { type: 'text-delta', index: text.index, text: event.text }
          continue
        }
        if (event.type === 'reasoning') {
          if (reasoning === undefined) {
            reasoning = { index: nextIndex++, value: '' }
            yield { type: 'block-start', index: reasoning.index, blockType: 'reasoning' }
          }
          reasoning.value += event.text
          yield { type: 'reasoning-delta', index: reasoning.index, text: event.text }
          continue
        }
        if (event.type === 'result') {
          if (text !== undefined) yield { type: 'block-end', index: text.index, block: { type: 'text', text: text.value } }
          if (reasoning !== undefined) yield { type: 'block-end', index: reasoning.index, block: { type: 'reasoning', text: reasoning.value } }
          const usage = mapUsage(event.usage)
          if (usage !== undefined) yield { type: 'usage', usage }
          yield { type: 'finish', reason: finishReason(event.stopReason) }
          return
        }
      }
      if (text !== undefined) yield { type: 'block-end', index: text.index, block: { type: 'text', text: text.value } }
      if (reasoning !== undefined) yield { type: 'block-end', index: reasoning.index, block: { type: 'reasoning', text: reasoning.value } }
      yield { type: 'finish', reason: { kind: 'error', failure: { message: 'Antigravity stream ended without a result', code: 'STREAM_CLOSED' } } }
    } catch (error) {
      if (text !== undefined) yield { type: 'block-end', index: text.index, block: { type: 'text', text: text.value } }
      if (reasoning !== undefined) yield { type: 'block-end', index: reasoning.index, block: { type: 'reasoning', text: reasoning.value } }
      const failure = failureOf(error)
      if (failure.code === 'ABORTED') {
        yield { type: 'finish', reason: { kind: 'aborted', failure } }
        return
      }
      yield { type: 'finish', reason: { kind: 'error', failure } }
    }
  },

  /** Drop local plugin state for one sign-out; the official CLI session stays intact. */
  async revoke() {
    disposeTransports()
  },

  /** Stop every ACP server this channel started. */
  dispose() {
    disposeTransports()
  },
}
