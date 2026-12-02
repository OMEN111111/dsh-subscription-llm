/**
 * Official Antigravity CLI (`agy`) integration helpers.
 *
 * The plugin never owns an Antigravity OAuth client or token: it locates the
 * user's official CLI, keeps a private Gemini config directory for the helper
 * agent, and asks the CLI which models the signed-in account may use.
 */
import { execFile, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

/** Name of the no-tools agent the plugin registers with the CLI. */
export const AGENT_NAME = 'dsh-chat'

/** Effort suffixes `agy models` appends to a model family slug. */
const EFFORT_SUFFIXES = ['xhigh', 'max', 'high', 'medium', 'low']

/** Effort display labels used by the CLI's own menus. */
const EFFORT_LABELS = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra',
  max: 'Max',
}

/** A model entry used when the CLI cannot be queried yet. */
const FALLBACK_ROWS = [
  ['gemini-4-neon-high', 'Gemini 4 Neon (High)'],
  ['gemini-4-neon-xhigh', 'Gemini 4 Neon (XHigh)'],
  ['gemini-4-neon-medium', 'Gemini 4 Neon (Medium)'],
  ['gemini-4-neon-low', 'Gemini 4 Neon (Low)'],
  ['gemini-4-carbon-medium', 'Gemini 4 Carbon (Medium)'],
  ['gemini-4-carbon-high', 'Gemini 4 Carbon (High)'],
  ['gemini-4-carbon-low', 'Gemini 4 Carbon (Low)'],
  ['gemini-4-hydrogen-high', 'Gemini 4 Hydrogen (High)'],
  ['gemini-4-hydrogen-xhigh', 'Gemini 4 Hydrogen (XHigh)'],
  ['gemini-4-hydrogen-medium', 'Gemini 4 Hydrogen (Medium)'],
  ['gemini-4-hydrogen-low', 'Gemini 4 Hydrogen (Low)'],
  ['gemini-pro-orchestrator-neon', 'Orchestrator (Neon)'],
  ['gemini-pro-orchestrator', 'Orchestrator (Carbon)'],
  ['gemini-pro-orchestrator-argon', 'Orchestrator (Argon)'],
  ['claude-opus-5-5-low', 'Claude Opus 5.5 (Low)'],
  ['claude-opus-5-5-medium', 'Claude Opus 5.5 (Medium)'],
  ['claude-opus-5-5-high', 'Claude Opus 5.5 (High)'],
  ['claude-sonnet-5-5-low', 'Claude Sonnet 5.5 (Low)'],
  ['claude-sonnet-5-5-medium', 'Claude Sonnet 5.5 (Medium)'],
  ['claude-sonnet-5-5-high', 'Claude Sonnet 5.5 (High)'],
]

/**
 * The plugin-owned Gemini config directory, which keeps the helper agent out of
 * the user's own `~/.gemini` customizations.
 * @param config - normalized plugin config.
 * @returns an absolute directory path.
 */
export function defaultGeminiDir(config = {}) {
  if (typeof config.antigravityGeminiDir === 'string' && config.antigravityGeminiDir.trim().length > 0) {
    return config.antigravityGeminiDir.trim()
  }
  const home = typeof process.env.DSH_HOME === 'string' && process.env.DSH_HOME.trim().length > 0
    ? process.env.DSH_HOME.trim()
    : join(homedir(), '.dsh')
  return join(home, 'subscription-channels', 'antigravity-cli')
}

/**
 * Environment every `agy` child receives. Disabling the auto-updater keeps a
 * background update from replacing the binary while DSH is using it; the user
 * can still update the CLI from a terminal.
 * @param extra - additional environment entries.
 * @returns the child environment.
 */
export function cliEnvironment(extra = {}) {
  return {
    ...process.env,
    AGY_CLI_DISABLE_AUTO_UPDATE: 'true',
    NO_COLOR: '1',
    ...extra,
  }
}

/**
 * Standard installation locations for the official CLI.
 * @returns candidate executable paths, most specific first.
 */
function standardCliPaths() {
  const paths = []
  if (process.platform === 'win32') {
    const local = process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local')
    paths.push(join(local, 'agy', 'bin', 'agy.exe'))
    paths.push(join(homedir(), 'AppData', 'Local', 'agy', 'bin', 'agy.exe'))
    // Some distributions unpack the official binary beside the Antigravity app.
    paths.push(join(local, 'Programs', 'antigravity', 'resources', 'bin', 'agy.exe'))
  } else {
    paths.push(join(homedir(), '.local', 'bin', 'agy'))
    paths.push('/usr/local/bin/agy')
    paths.push('/opt/homebrew/bin/agy')
  }
  return paths
}

/**
 * Some local tool managers cache the official CLI under a versioned folder
 * instead of installing it on PATH. Accept that layout as a last-resort
 * discovery source without requiring it to exist.
 * @returns candidate executable paths from local tool caches.
 */
function cachedCliPaths() {
  if (process.platform !== 'win32') return []
  const root = join(homedir(), '.t3', 'tools', 'antigravity-acp', 'win32-x64')
  const paths = []
  try {
    const active = JSON.parse(readFileSync(join(root, 'active.json'), 'utf8'))
    if (typeof active.releaseId === 'string' && active.releaseId.length > 0) {
      paths.push(join(root, 'versions', active.releaseId, 'agy.exe'))
    }
  } catch (_noActiveRelease) {
    /* fall through to the version folders */
  }
  try {
    for (const version of readdirSync(join(root, 'versions'))) {
      paths.push(join(root, 'versions', String(version), 'agy.exe'))
    }
  } catch (_noToolCache) {
    /* no cache on this machine */
  }
  return paths
}

/**
 * Resolve a configured CLI path, accepting either the executable or its folder.
 * @param value - configured or environment path.
 * @returns the executable path when it exists.
 */
function executableFrom(value) {
  if (typeof value !== 'string' || value.trim().length === 0) return undefined
  const candidate = value.trim()
  try {
    if (statSync(candidate).isDirectory()) {
      const nested = join(candidate, process.platform === 'win32' ? 'agy.exe' : 'agy')
      return existsSync(nested) ? nested : undefined
    }
  } catch (_notADirectory) {
    return undefined
  }
  return existsSync(candidate) ? candidate : undefined
}

/**
 * Locate the official CLI without launching it.
 * @param config - normalized plugin config.
 * @returns the executable path, or undefined.
 */
export function resolveCli(config = {}) {
  const explicit = [
    config.antigravityCliPath,
    process.env.DSH_ANTIGRAVITY_CLI_PATH,
    process.env.AGY_PATH,
  ]
  for (const value of explicit) {
    const executable = executableFrom(value)
    if (executable !== undefined) return executable
  }
  for (const candidate of standardCliPaths()) {
    const executable = executableFrom(candidate)
    if (executable !== undefined) return executable
  }
  for (const candidate of cachedCliPaths()) {
    const executable = executableFrom(candidate)
    if (executable !== undefined) return executable
  }
  return undefined
}

/**
 * Locate the CLI, consulting PATH as a last resort.
 * @param config - normalized plugin config.
 * @returns the executable path, or undefined.
 */
export async function locateCli(config = {}) {
  const direct = resolveCli(config)
  if (direct !== undefined) return direct
  const command = process.platform === 'win32' ? 'where.exe' : 'which'
  try {
    const { stdout } = await execFileAsync(command, ['agy'], { timeout: 5_000, windowsHide: true })
    for (const line of String(stdout).split(/\r?\n/u)) {
      const candidate = line.trim()
      if (candidate.length > 0 && existsSync(candidate)) return candidate
    }
  } catch (_notOnPath) {
    /* no CLI on PATH */
  }
  return undefined
}

/**
 * Write the no-tools helper agent into the plugin-owned workspace.
 *
 * The ACP process uses the user's normal `~/.gemini` CLI profile for auth and
 * settings, while this workspace-local agent keeps its tool set empty. Using
 * `--gemini-dir` here would create a separate profile with a separate cached
 * account, which is exactly the account mismatch this plugin avoids.
 *
 * `tools: []` is what keeps `agy` from executing its own shell/file/browser
 * tools; the model answers as a chat model and DSH remains the only agent loop.
 * @param geminiDir - plugin-owned workspace directory.
 * @returns the agent definition path.
 */
export function ensureAgentProfile(geminiDir) {
  const folder = join(geminiDir, '.agents', 'agents', AGENT_NAME)
  mkdirSync(folder, { recursive: true })
  const file = join(folder, 'agent.md')
  const content = `---
name: ${AGENT_NAME}
description: DeepSeek Harness chat bridge. Answers as a plain model and never uses tools.
tools: []
mainAgent: true
subagent: false
commandExecutionPolicy: off
---

You are a plain chat model used by DeepSeek Harness. Answer the user's messages directly. Never use tools, never edit files, and never run commands.
`
  try {
    if (readFileSync(file, 'utf8') !== content) writeFileSync(file, content, 'utf8')
  } catch (_missingProfile) {
    writeFileSync(file, content, 'utf8')
  }
  return file
}

/**
 * Run the official CLI's terminal login flow. This is deliberately not the
 * silent ACP `authenticate` method: `agy acp --login` always presents the
 * Google account chooser and lets the human decide which account to use.
 *
 * @param options - CLI path, plugin profile, cancellation, and code prompt.
 * @returns the signed-in e-mail when the CLI log names it.
 */
export async function loginWithCli(options) {
  const { cliPath, geminiDir, signal, promptForCode } = options
  if (typeof promptForCode !== 'function') throw new Error('loginWithCli needs a code prompt')
  ensureAgentProfile(geminiDir)
  const logFile = join(geminiDir, 'login.log')
  mkdirSync(dirname(logFile), { recursive: true })
  const child = spawn(cliPath, ['acp', '--login', '--log-file', logFile], {
    cwd: geminiDir,
    env: {
      ...process.env,
      AGY_CLI_DISABLE_AUTO_UPDATE: 'true',
      NO_COLOR: '1',
    },
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  })
  let output = ''
  let url
  let urlResolve
  let urlReject
  const urlPromise = new Promise((resolve, reject) => {
    urlResolve = resolve
    urlReject = reject
  })
  const line = (value) => {
    const text = String(value).trimEnd()
    if (text.length === 0) return
    output += `${text}\n`
    if (url !== undefined) return
    const match = /https:\/\/accounts\.google\.com\/\S+/u.exec(text)
    if (match !== null) {
      url = match[0]
      urlResolve(url)
    }
  }
  const outLines = createInterface({ input: child.stdout })
  outLines.on('line', line)
  const errLines = createInterface({ input: child.stderr })
  errLines.on('line', line)
  const exitPromise = new Promise((resolve, reject) => {
    child.once('error', reject)
    child.once('exit', (code, signalName) => resolve({ code: code ?? 1, signal: signalName }))
  })
  const onAbort = () => {
    try { child.kill() } catch (_alreadyGone) { /* idempotent */ }
    urlReject(new Error('Antigravity login was cancelled'))
  }
  if (signal?.aborted === true) onAbort()
  else signal?.addEventListener?.('abort', onAbort, { once: true })
  try {
    const first = await Promise.race([
      urlPromise,
      exitPromise.then(result => {
        throw new Error(`Antigravity login exited before a browser link was printed${output.trim().length > 0 ? `: ${output.trim().slice(-400)}` : ''}`)
      }),
    ])
    if (typeof first !== 'string' || first.length === 0) throw new Error('Antigravity login did not print a browser link')
    const code = await promptForCode(first)
    const answer = String(code ?? '').trim()
    if (answer.length === 0) throw new Error('Antigravity login was cancelled')
    child.stdin.write(`${answer}\n`)
    child.stdin.end()
    const result = await exitPromise
    if (result.code !== 0) throw new Error(`Antigravity login failed${output.trim().length > 0 ? `: ${output.trim().slice(-400)}` : ''}`)
    let log = ''
    try {
      log = readFileSync(logFile, 'utf8')
    } catch (_noLog) {
      /* the CLI may log elsewhere; the login itself succeeded */
    }
    const emailPattern = /(?:applyAuthResult:\s*email=|authenticated successfully as)\s*([^\s,]+)/u
    const email = emailPattern.exec(log)?.[1] ?? emailPattern.exec(output)?.[1]
    return { email: typeof email === 'string' && email.length > 0 ? email : undefined, logFile }
  } finally {
    signal?.removeEventListener?.('abort', onAbort)
    outLines.close()
    errLines.close()
    try { child.kill() } catch (_alreadyGone) { /* idempotent */ }
  }
}

/**
 * Split one model slug into its family and optional effort suffix.
 * @param slug - CLI model id, such as `gemini-4-neon-high`.
 * @returns the family slug and effort id, if any.
 */
export function splitModelSlug(slug) {
  for (const effort of EFFORT_SUFFIXES) {
    const suffix = `-${effort}`
    if (slug.endsWith(suffix) && slug.length > suffix.length) {
      return { family: slug.slice(0, -suffix.length), effort }
    }
  }
  return { family: slug, effort: undefined }
}

/**
 * Read one `agy models` line.
 * @param line - tab-separated `slug<TAB>Name`.
 * @returns a row, or undefined for diagnostics and blank lines.
 */
function parseModelRow(line) {
  const match = /^([A-Za-z0-9][A-Za-z0-9._:-]*)\t(.+)$/u.exec(line.trim())
  if (match === null) return undefined
  return { slug: match[1], name: match[2].trim() }
}

/**
 * Parse `agy models` stdout.
 * @param text - command output.
 * @returns model rows in command order.
 */
export function parseModelOutput(text) {
  const rows = []
  for (const line of String(text ?? '').split(/\r?\n/u)) {
    const row = parseModelRow(line)
    if (row !== undefined) rows.push(row)
  }
  return rows
}

/**
 * Turn `agy models` rows into DSH model entries, grouping the per-effort slugs
 * into one model with a reasoning ladder.
 * @param rows - parsed CLI rows.
 * @returns model entries with context, capacities, efforts, and modalities.
 */
export function catalogFromRows(rows) {
  const groups = new Map()
  for (const row of rows) {
    const { family, effort } = splitModelSlug(row.slug)
    let group = groups.get(family)
    if (group === undefined) {
      group = { family, name: row.name, efforts: new Set() }
      groups.set(family, group)
    }
    if (effort !== undefined) group.efforts.add(effort)
  }
  return [...groups.values()].map((group) => {
    const baseName = group.name.replace(/\s*\((?:Low|Medium|High|XHigh|Extra|Max)\)\s*$/iu, '')
    const efforts = [...group.efforts].sort((left, right) => {
      const order = ['low', 'medium', 'high', 'xhigh', 'max']
      return order.indexOf(left) - order.indexOf(right)
    })
    const family = group.family.startsWith('gemini')
      ? 'gemini'
      : group.family.startsWith('claude')
        ? 'claude'
        : 'other'
    const defaultEffort = family === 'claude' && efforts.includes('medium')
      ? 'medium'
      : efforts.includes('high')
        ? 'high'
        : efforts.includes('medium')
          ? 'medium'
          : efforts[0]
    return {
      id: group.family,
      name: baseName,
      contextWindow: family === 'claude' ? 1_000_000 : family === 'gemini' ? 1_048_576 : 200_000,
      maxTokens: family === 'claude' ? 64_000 : family === 'gemini' ? 65_535 : 32_000,
      inputModalities: ['text', 'image'],
      efforts: efforts.map(effort => ({ id: effort, name: EFFORT_LABELS[effort] ?? effort })),
      ...defaultEffort === undefined ? {} : { defaultEffort },
      family,
    }
  })
}

/** Static fallback catalog used before the CLI answers. */
export const FALLBACK_MODELS = catalogFromRows(FALLBACK_ROWS.map(([slug, name]) => ({ slug, name })))

/**
 * Query the official CLI for the account's model list.
 * @param cliPath - `agy` executable.
 * @param geminiDir - plugin-owned Gemini directory.
 * @param signal - cancellation.
 * @returns the model catalog.
 * @throws when the CLI cannot run or returns no model rows.
 */
export async function listCliModels(cliPath, geminiDir, signal) {
  ensureAgentProfile(geminiDir)
  const { stdout, stderr } = await execFileAsync(cliPath, ['models'], {
    cwd: geminiDir,
    env: cliEnvironment(),
    timeout: 30_000,
    windowsHide: true,
    maxBuffer: 4 * 1024 * 1024,
    signal,
  })
  const rows = parseModelOutput(stdout)
  if (rows.length === 0) {
    const detail = String(stderr ?? '').trim().slice(0, 400)
    throw new Error(detail.length > 0 ? detail : 'Antigravity CLI returned no models')
  }
  return catalogFromRows(rows)
}

/**
 * A model entry's static metadata by id.
 * @param model - model id.
 * @returns the entry, or undefined.
 */
export function modelSpec(model) {
  return FALLBACK_MODELS.find(entry => entry.id === model)
}
