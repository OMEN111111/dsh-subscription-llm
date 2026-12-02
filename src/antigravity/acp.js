/**
 * ACP v1 client for the official Antigravity CLI.
 *
 * `agy acp` is an official stdio JSON-RPC server. This module keeps one server
 * process per CLI profile and maps a DSH session onto one ACP session, so the
 * model keeps its own context while DSH remains the only agent loop.
 */
import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'

import { blockText, conversation } from '../convert.js'
import { AGENT_NAME, catalogFromRows, ensureAgentProfile } from './cli.js'

/** ACP errors carry a stable code for the adapter's failure mapping. */
export class AcpError extends Error {
  /**
   * @param message - human-readable error.
   * @param code - stable transport code.
   * @param data - optional JSON-RPC data.
   */
  constructor(message, code = 'ACP_ERROR', data = undefined, raw = undefined) {
    super(message)
    this.name = 'AcpError'
    this.code = code
    this.data = data
    this.raw = raw
    this.diagnostics = diagnosticFields(raw === undefined ? data : { ...raw, data })
  }
}

/** A tiny async queue used to merge server notifications with the prompt reply. */
class AsyncQueue {
  constructor() {
    this.items = []
    this.waiters = []
    this.closed = false
  }

  /** Push one value to the next waiter or the backlog. */
  push(value) {
    if (this.closed) return
    const waiter = this.waiters.shift()
    if (waiter !== undefined) waiter({ done: false, value })
    else this.items.push(value)
  }

  /** Wake every waiter and reject future pushes. */
  close() {
    this.closed = true
    for (const waiter of this.waiters.splice(0)) waiter({ done: true, value: undefined })
  }

  /** Take the next queued value, or wait for one. */
  next() {
    if (this.items.length > 0) return Promise.resolve({ done: false, value: this.items.shift() })
    if (this.closed) return Promise.resolve({ done: true, value: undefined })
    return new Promise(resolve => this.waiters.push(resolve))
  }

  /** Take everything already queued. */
  drain() {
    const values = this.items.splice(0)
    return values
  }
}

/** One ACP server process and its JSON-RPC state. */
class AcpProcess {
  /**
   * @param options - executable, profile directory, and optional test spawner.
   */
  constructor(options) {
    this.cliPath = options.cliPath
    this.geminiDir = options.geminiDir
    this.cwd = options.cwd ?? options.geminiDir
    this.logger = options.logger
    this.spawnImpl = options.spawnImpl ?? spawn
    this.child = undefined
    this.starting = undefined
    this.initialized = undefined
    this.closed = false
    this.nextId = 1
    this.pending = new Map()
    this.updateHandlers = new Map()
    this.stderr = []
  }

  /** Start and initialize the server once. */
  ensureStarted() {
    if (this.initialized !== undefined) return this.initialized
    if (this.starting !== undefined) return this.starting
    this.starting = this.start().catch((error) => {
      this.starting = undefined
      throw error
    })
    return this.starting
  }

  /** Spawn the process and perform the ACP initialize handshake. */
  async start() {
    ensureAgentProfile(this.geminiDir)
    this.closed = false
    const child = this.spawnImpl(this.cliPath, ['acp', '--disable-telemetry', '--gemini-dir', this.geminiDir, '--agent', AGENT_NAME], {
      cwd: this.cwd,
      env: {
        ...process.env,
        AGY_CLI_DISABLE_AUTO_UPDATE: 'true',
        NO_COLOR: '1',
      },
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    })
    this.child = child
    child.on('error', (error) => this.failAll(new AcpError(`Antigravity ACP could not start: ${error.message}`, 'TRANSPORT')))
    child.on('exit', (code, signal) => {
      this.closed = true
      this.initialized = undefined
      this.starting = undefined
      this.child = undefined
      this.failAll(new AcpError(`Antigravity ACP server exited (${code ?? signal ?? 'unknown'})`, 'STREAM_CLOSED'))
    })
    if (child.stderr !== undefined && child.stderr !== null) {
      child.stderr.on('data', (chunk) => {
        const line = String(chunk).trim()
        if (line.length === 0) return
        this.stderr.push(line.slice(0, 500))
        if (this.stderr.length > 40) this.stderr.shift()
      })
    }
    const lines = createInterface({ input: child.stdout })
    lines.on('line', line => this.dispatch(line))
    const init = await this.request('initialize', {
      protocolVersion: 1,
      clientCapabilities: {
        fs: { readTextFile: false, writeTextFile: false },
        terminal: false,
      },
    }, undefined, 30_000)
    this.initialized = init
    return init
  }

  /** Route one JSON-RPC frame from the server. */
  dispatch(line) {
    if (typeof line !== 'string' || line.trim().length === 0) return
    let message
    try {
      message = JSON.parse(line)
    } catch (_notJson) {
      this.logger?.debug?.('subscription-channels: ignored ACP stdout line')
      return
    }
    if (message.id !== undefined && (message.result !== undefined || message.error !== undefined)) {
      const waiter = this.pending.get(message.id)
      if (waiter === undefined) return
      this.pending.delete(message.id)
      if (message.error !== undefined) {
        const error = message.error
        const acpError = new AcpError(String(error.message ?? 'ACP request failed'), acpErrorCode(error), error.data, error)
        this.logger?.warn?.('subscription-channels: ACP error %s', JSON.stringify({
          code: acpError.code,
          message: String(error.message ?? '').slice(0, 400),
          diagnostics: acpError.diagnostics,
        }))
        waiter.reject(acpError)
      } else {
        waiter.resolve(message.result)
      }
      return
    }
    if (message.method === 'session/update') {
      const sessionId = message.params?.sessionId
      const handler = this.updateHandlers.get(sessionId)
      if (handler !== undefined) handler(message.params.update)
      return
    }
    if (message.method === 'session/request_permission') {
      // The helper agent has no tools, so any permission request is unexpected.
      // Refusing it is safer than letting the agent act behind DSH's back.
      this.send({
        jsonrpc: '2.0',
        id: message.id,
        result: { outcome: { outcome: 'cancelled' } },
      })
      return
    }
    if (message.id !== undefined) {
      this.send({
        jsonrpc: '2.0',
        id: message.id,
        error: { code: -32601, message: `unsupported ACP method ${String(message.method ?? '')}` },
      })
    }
  }

  /** Send one JSON-RPC frame. */
  send(message) {
    const child = this.child
    if (child === undefined || child.stdin === undefined || this.closed) {
      throw new AcpError('Antigravity ACP server is not running', 'STREAM_CLOSED')
    }
    child.stdin.write(`${JSON.stringify(message)}\n`)
  }

  /**
   * Send a request and await its response.
   * @param method - ACP method.
   * @param params - method params.
   * @param signal - cancellation.
   * @param timeoutMs - timeout; `0` waits indefinitely.
   */
  async request(method, params, signal, timeoutMs = 120_000) {
    if (method !== 'initialize') await this.ensureStarted()
    const id = this.nextId++
    return await new Promise((resolve, reject) => {
      let timer
      const finish = () => {
        this.pending.delete(id)
        if (timer !== undefined) clearTimeout(timer)
        signal?.removeEventListener?.('abort', onAbort)
      }
      const onAbort = () => {
        finish()
        reject(new AcpError('Antigravity request was cancelled', 'ABORTED'))
      }
      if (signal?.aborted === true) {
        reject(new AcpError('Antigravity request was cancelled', 'ABORTED'))
        return
      }
      signal?.addEventListener?.('abort', onAbort, { once: true })
      if (timeoutMs > 0) {
        timer = setTimeout(() => {
          finish()
          reject(new AcpError(`Antigravity ACP did not answer ${method} in time`, 'TIMEOUT'))
        }, timeoutMs)
        timer.unref?.()
      }
      this.pending.set(id, { resolve: value => { finish(); resolve(value) }, reject: error => { finish(); reject(error) } })
      try {
        this.send({ jsonrpc: '2.0', id, method, params })
      } catch (error) {
        finish()
        reject(error)
      }
    })
  }

  /** Fail every pending request after the process dies. */
  failAll(error) {
    for (const [id, waiter] of this.pending) {
      this.pending.delete(id)
      waiter.reject(error)
    }
  }

  /** Ask the server to authenticate the existing keyring/browser session. */
  async authenticate(signal, timeoutMs = 10 * 60 * 1000) {
    await this.ensureStarted()
    return await this.request('authenticate', { methodId: 'oauth-personal' }, signal, timeoutMs)
  }

  /** Create one ACP session. */
  async newSession({ cwd, system, signal }) {
    await this.ensureStarted()
    const params = { cwd, mcpServers: [] }
    if (typeof system === 'string' && system.length > 0) {
      params._meta = { antigravity: { systemPrompt: { append: system } } }
    }
    return await this.request('session/new', params, signal, 60_000)
  }

  /** Change one session configuration option. */
  async setConfig(sessionId, configId, value, signal) {
    return await this.request('session/set_config_option', { sessionId, configId, value }, signal, 30_000)
  }

  /**
   * Prompt one session, yielding session updates as they arrive and a final
   * result event carrying usage and the ACP stop reason.
   */
  async *prompt(sessionId, prompt, signal) {
    const queue = new AsyncQueue()
    this.updateHandlers.set(sessionId, update => queue.push(update))
    const response = this.request('session/prompt', { sessionId, prompt }, undefined, 0)
      .then(result => ({ kind: 'result', result }), error => ({ kind: 'error', error }))
    const onAbort = () => {
      try {
        this.send({ jsonrpc: '2.0', method: 'session/cancel', params: { sessionId } })
      } catch (_serverGone) {
        /* the request promise will report the failure */
      }
      queue.push({ type: '_aborted' })
    }
    if (signal?.aborted === true) onAbort()
    else signal?.addEventListener?.('abort', onAbort, { once: true })
    try {
      while (true) {
        const next = await Promise.race([queue.next(), response])
        if (next.done === true) return
        if (next.kind === 'result') {
          for (const pending of queue.drain()) {
            if (pending.type !== '_aborted') yield pending
          }
          yield { type: 'result', result: next.result }
          return
        }
        if (next.kind === 'error') throw next.error
        const update = next.value
        if (update === undefined || update === null) continue
        if (update.type === '_aborted') throw new AcpError('Antigravity request was cancelled', 'ABORTED')
        yield update
      }
    } finally {
      signal?.removeEventListener?.('abort', onAbort)
      this.updateHandlers.delete(sessionId)
      queue.close()
    }
  }

  /** Close one session; errors are ignored because closing is best effort. */
  async closeSession(sessionId) {
    try {
      await this.request('session/close', { sessionId }, undefined, 15_000)
    } catch (_closeFailed) {
      /* a dead process has nothing left to close */
    }
  }

  /** Terminate the server process. */
  dispose() {
    this.closed = true
    try {
      this.child?.kill()
    } catch (_alreadyGone) {
      /* idempotent */
    }
    this.failAll(new AcpError('Antigravity ACP server was disposed', 'STREAM_CLOSED'))
  }
}

/** Map JSON-RPC error codes to the transport vocabulary. */
function acpErrorCode(error) {
  const code = Number(error?.code)
  if (code === -32000) return 'INVALID_CREDENTIAL'
  const message = String(error?.message ?? '')
  if (/resource[_ ]?exhausted|quota|429/iu.test(message)) return 'QUOTA'
  if (/auth|sign.?in|credential|keyring/iu.test(message)) return 'INVALID_CREDENTIAL'
  if (/cancel|abort/iu.test(message)) return 'ABORTED'
  return 'ACP_ERROR'
}

/**
 * Keep only non-secret diagnostic fields from an ACP/JSON-RPC error. Prompts,
 * completions, tokens, and credentials never enter this projection.
 * @param error - raw JSON-RPC error or data.
 * @returns a small safe object.
 */
function diagnosticFields(error) {
  const out = {}
  const wanted = new Set(['status', 'code', 'quotaMetric', 'quotaId', 'retryDelay', 'requestId', 'reason', 'type', '@type', 'message'])
  const visit = (value, depth) => {
    if (value === null || typeof value !== 'object' || depth > 3) return
    if (Array.isArray(value)) {
      for (const entry of value.slice(0, 8)) visit(entry, depth + 1)
      return
    }
    for (const [key, entry] of Object.entries(value)) {
      if (wanted.has(key) && (typeof entry === 'string' || typeof entry === 'number' || typeof entry === 'boolean')) {
        if (out[key] === undefined) out[key] = entry
      } else if (key === 'details' || key === 'error' || key === 'data') {
        visit(entry, depth + 1)
      }
    }
  }
  visit(error, 0)
  return out
}

/**
 * Build ACP prompt blocks from DSH message content.
 * @param messages - DSH conversation messages.
 * @param images - attachment id -> `{ mediaType, data }`.
 * @returns ACP prompt blocks.
 */
function promptBlocks(messages, images) {
  const blocks = []
  for (const message of messages) {
    const text = blockText(message.content)
    if (text.length > 0) blocks.push({ type: 'text', text })
    if (!Array.isArray(message.content)) continue
    for (const block of message.content) {
      if (block === null || typeof block !== 'object' || block.type !== 'image') continue
      const image = images?.get(block.attachment?.attachmentId)
      if (image === undefined) continue
      blocks.push({ type: 'image', data: image.data, mimeType: image.mediaType })
    }
  }
  return blocks
}

/** Serialize existing history into one prompt when a fresh ACP session is needed. */
function replayPrompt(messages, images) {
  const lines = [
    'The following is the existing conversation from DeepSeek Harness. Continue it as the assistant and answer the latest user message.',
  ]
  for (const message of messages) {
    const text = blockText(message.content)
    if (text.length === 0) continue
    const role = message.role === 'assistant' ? 'Assistant' : message.role === 'tool' ? 'Tool' : 'User'
    lines.push(`[${role}]\n${text}`)
  }
  const blocks = [{ type: 'text', text: lines.join('\n\n') }]
  for (const message of messages) {
    if (!Array.isArray(message.content)) continue
    for (const block of message.content) {
      if (block === null || typeof block !== 'object' || block.type !== 'image') continue
      const image = images?.get(block.attachment?.attachmentId)
      if (image !== undefined) blocks.push({ type: 'image', data: image.data, mimeType: image.mediaType })
    }
  }
  return blocks
}

/** Map ACP usage to the harness token shape. */
export function mapUsage(usage) {
  if (usage === null || typeof usage !== 'object') return undefined
  const input = Number(usage.inputTokens ?? 0)
  const cached = Number(usage.cachedReadTokens ?? 0)
  const output = Number(usage.outputTokens ?? 0)
  const thoughts = Number(usage.thoughtTokens ?? 0)
  return {
    // ACP reports fresh input tokens separately from cached reads.
    inputTokens: Math.max(0, input),
    outputTokens: output,
    totalTokens: Number(usage.totalTokens ?? input + cached + output),
    ...(cached > 0 ? { cacheReadTokens: cached } : {}),
    ...(thoughts > 0 ? { reasoningTokens: thoughts } : {}),
  }
}

/** Map an ACP stop reason to a harness finish reason. */
export function finishReason(stopReason) {
  if (stopReason === 'max_tokens') return { kind: 'max-tokens' }
  if (stopReason === 'cancelled') return { kind: 'aborted', failure: { message: 'Antigravity request was cancelled', code: 'ABORTED' } }
  if (stopReason === 'refusal') return { kind: 'error', failure: { message: 'Antigravity refused the request', code: 'SERVER' } }
  if (stopReason === 'max_turn_requests') return { kind: 'error', failure: { message: 'Antigravity reached its turn limit', code: 'SERVER' } }
  return { kind: 'stop' }
}

/**
 * One transport per CLI profile: a persistent ACP server plus its DSH session
 * map.
 */
export class AntigravityAcpTransport {
  /**
   * @param options - CLI path, Gemini directory, working directory, logger.
   */
  constructor(options) {
    this.cliPath = options.cliPath
    this.geminiDir = options.geminiDir
    this.cwd = options.cwd ?? options.geminiDir
    this.logger = options.logger
    this.process = new AcpProcess({
      cliPath: this.cliPath,
      geminiDir: this.geminiDir,
      cwd: this.cwd,
      logger: this.logger,
      spawnImpl: options.spawnImpl,
    })
    /** DSH session id -> ACP session state. */
    this.sessions = new Map()
    /** Serializes model turns for the account; the CLI backend is rate-limited. */
    this.lock = Promise.resolve()
  }

  /**
   * Acquire the transport's single model-turn slot.
   * @returns a release callback.
   */
  async acquire() {
    let release
    const next = new Promise((resolve) => { release = resolve })
    const previous = this.lock
    this.lock = previous.then(() => next)
    await previous
    return release
  }

  /** Authenticate through the official CLI's ACP method. */
  async authenticate(signal) {
    return await this.process.authenticate(signal)
  }

  /**
   * Ask ACP for the account's model catalog. This intentionally uses the same
   * `--gemini-dir` profile as inference; `agy models` from a shell may resolve a
   * different default profile and therefore a different account.
   */
  async listModels(signal) {
    const session = await this.process.newSession({ cwd: this.cwd, system: '', signal })
    try {
      const available = session?.models?.availableModels
      if (!Array.isArray(available) || available.length === 0) throw new AcpError('ACP session returned no models', 'SERVER')
      return catalogFromRows(available.map(model => ({
        slug: String(model.modelId ?? model.id ?? ''),
        name: String(model.name ?? model.modelId ?? model.id ?? ''),
      })).filter(model => model.slug.length > 0))
    } finally {
      await this.process.closeSession(session.sessionId)
    }
  }

  /**
   * Stream one DSH request through ACP.
   * @param options - harness request.
   * @param context - images, system prompt, wire effort, and model.
   */
  async *stream(options, context) {
    const release = await this.acquire()
    try {
      yield* this.streamUnlocked(options, context)
    } finally {
      release()
    }
  }

  /** Stream one request while the caller holds the transport lock. */
  async *streamUnlocked(options, context) {
    const sessionKey = typeof options.sessionId === 'string' && options.sessionId.length > 0
      ? options.sessionId
      : `ephemeral:${randomUUID()}`
    const system = typeof context.system === 'string' ? context.system : ''
    const messages = conversation(options)
    const users = messages.filter(message => message.role === 'user')
    let state = this.sessions.get(sessionKey)
    // A rewound/compacted history needs a fresh ACP session; the existing
    // history is replayed into it below. The DSH system prompt carries changing
    // runtime context between turns, so it must not tear down a healthy session.
    if (state !== undefined && users.length < state.userCount) {
      await this.process.closeSession(state.sessionId)
      this.sessions.delete(sessionKey)
      state = undefined
    }
    if (state === undefined) {
      const created = await this.process.newSession({ cwd: this.cwd, system, signal: options.signal })
      state = {
        sessionId: created.sessionId,
        configOptions: Array.isArray(created.configOptions) ? created.configOptions : [],
        model: undefined,
        effort: undefined,
        userCount: 0,
        ephemeral: !(typeof options.sessionId === 'string' && options.sessionId.length > 0),
      }
      this.sessions.set(sessionKey, state)
    }
    try {
      await this.configure(state, options.model, context.wireEffort ?? options.reasoningEffort, options.signal)
      const fresh = users.slice(state.userCount)
      let blocks
      if (state.userCount === 0 && messages.some(message => message.role === 'assistant')) {
        blocks = replayPrompt(messages, context.images)
      } else if (fresh.length > 0) {
        blocks = promptBlocks(fresh, context.images)
      } else {
        const last = messages.at(-1)
        blocks = last === undefined ? [{ type: 'text', text: 'Continue.' }] : promptBlocks([last], context.images)
      }
      if (blocks.length === 0) blocks = [{ type: 'text', text: 'Continue.' }]
      for await (const event of this.process.prompt(state.sessionId, blocks, options.signal)) {
        if (event.type === 'result') {
          state.userCount = users.length
          yield { type: 'result', usage: event.result?.usage, stopReason: event.result?.stopReason }
          continue
        }
        if (event.sessionUpdate === 'agent_message_chunk' && typeof event.content?.text === 'string') {
          yield { type: 'text', text: event.content.text }
        } else if (event.sessionUpdate === 'agent_thought_chunk' && typeof event.content?.text === 'string') {
          yield { type: 'reasoning', text: event.content.text }
        }
      }
    } finally {
      if (state?.ephemeral === true) {
        await this.process.closeSession(state.sessionId)
        this.sessions.delete(sessionKey)
      }
    }
  }

  /** Set the ACP session's model and reasoning level when they changed. */
  async configure(state, model, effort, signal) {
    if (typeof model !== 'string' || model.length === 0) return
    const options = Array.isArray(state.configOptions) ? state.configOptions : []
    const modelOption = options.find(option => option.id === 'model')
    if (modelOption?.options?.length > 0 && !modelOption.options.some(option => option.value === model)) {
      throw new AcpError(`ACP session does not offer model "${model}"`, 'INVALID_MODEL')
    }
    if (state.model !== model) {
      const changed = await this.process.setConfig(state.sessionId, 'model', model, signal)
      if (Array.isArray(changed?.configOptions)) state.configOptions = changed.configOptions
      state.model = model
    }
    const effortOption = state.configOptions?.find(option => option.id === 'thought_level')
    const effortValues = effortOption?.options?.map(option => option.value)
    if (typeof effort === 'string' && effort.length > 0) {
      if (Array.isArray(effortValues) && effortValues.length > 0 && !effortValues.includes(effort)) {
        throw new AcpError(`ACP session does not offer thought_level "${effort}"`, 'INVALID_MODEL')
      }
      if (state.effort !== effort) {
        const changed = await this.process.setConfig(state.sessionId, 'thought_level', effort, signal)
        if (Array.isArray(changed?.configOptions)) state.configOptions = changed.configOptions
        state.effort = effort
      }
    }
  }

  /** Close every mapped session and the server process. */
  dispose() {
    for (const state of this.sessions.values()) {
      void this.process.closeSession(state.sessionId)
    }
    this.sessions.clear()
    this.process.dispose()
  }
}

/** Shared transports keyed by CLI and profile directory. */
const transports = new Map()

/**
 * Get or create the transport for one credential.
 * @param credential - stored ACP credential.
 * @returns the transport.
 */
export function transportFor(credential, logger = undefined) {
  const key = `${credential.cliPath ?? ''}\u0000${credential.geminiDir ?? ''}`
  let transport = transports.get(key)
  if (transport === undefined) {
    transport = new AntigravityAcpTransport({
      cliPath: credential.cliPath,
      geminiDir: credential.geminiDir,
      cwd: credential.geminiDir,
      logger,
    })
    transports.set(key, transport)
  } else if (logger !== undefined) {
    transport.logger = logger
    transport.process.logger = logger
  }
  return transport
}

/** Dispose every shared transport. */
export function disposeTransports() {
  for (const transport of transports.values()) transport.dispose()
  transports.clear()
}
