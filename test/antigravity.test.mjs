// Antigravity official-CLI channel tests: model parsing, ACP usage mapping, and
// the no-tools helper profile.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import antigravity from '../src/channels/antigravity.js'
import {
  AGENT_NAME,
  catalogFromRows,
  defaultGeminiDir,
  ensureAgentProfile,
  parseModelOutput,
  splitModelSlug,
} from '../src/antigravity/cli.js'
import { AcpError, finishReason, mapUsage } from '../src/antigravity/acp.js'
import { normalizeConfig } from '../src/config.js'

test('antigravity: agy models output ignores diagnostics and keeps tab rows', () => {
  const rows = parseModelOutput([
    'Fetching available models...',
    'gemini-4-neon-high\tGemini 4 Neon (High)',
    'gemini-4-neon-low\tGemini 4 Neon (Low)',
    'claude-sonnet-5-5-high\tClaude Sonnet 5.5 (High)',
    'warning: something',
  ].join('\n'))
  assert.deepEqual(rows, [
    { slug: 'gemini-4-neon-high', name: 'Gemini 4 Neon (High)' },
    { slug: 'gemini-4-neon-low', name: 'Gemini 4 Neon (Low)' },
    { slug: 'claude-sonnet-5-5-high', name: 'Claude Sonnet 5.5 (High)' },
  ])
})

test('antigravity: effort suffixes group into one model with a sorted ladder', () => {
  assert.deepEqual(splitModelSlug('gemini-4-neon-xhigh'), { family: 'gemini-4-neon', effort: 'xhigh' })
  assert.deepEqual(splitModelSlug('gemini-4-neon-high'), { family: 'gemini-4-neon', effort: 'high' })
  assert.deepEqual(splitModelSlug('gemini-pro-orchestrator-neon'), { family: 'gemini-pro-orchestrator-neon', effort: undefined })
  const models = catalogFromRows([
    { slug: 'gemini-4-neon-high', name: 'Gemini 4 Neon (High)' },
    { slug: 'gemini-4-neon-low', name: 'Gemini 4 Neon (Low)' },
    { slug: 'gemini-4-neon-xhigh', name: 'Gemini 4 Neon (XHigh)' },
    { slug: 'gemini-4-neon-medium', name: 'Gemini 4 Neon (Medium)' },
  ])
  assert.equal(models.length, 1)
  assert.equal(models[0].id, 'gemini-4-neon')
  assert.deepEqual(models[0].efforts.map(effort => effort.id), ['low', 'medium', 'high', 'xhigh'])
  assert.equal(models[0].defaultEffort, 'high')
  assert.deepEqual(models[0].inputModalities, ['text', 'image'])
})

test('antigravity: no-effort models do not inherit an unrelated reasoning ladder', () => {
  const models = catalogFromRows([
    { slug: 'gemini-pro-orchestrator', name: 'Orchestrator (Carbon)' },
  ])
  assert.equal(models[0].efforts.length, 0)
  assert.equal(antigravity.modelInfo('gemini-pro-orchestrator').reasoning.efforts.length, 0)
})

test('antigravity: session-title requests are answered locally without ACP', async () => {
  const chunks = []
  for await (const chunk of antigravity.stream({
    provider: 'google-antigravity',
    model: 'gemini-4-neon',
    purpose: 'session-title',
    messages: [{ role: 'user', content: [{ type: 'text', text: 'Explain the deployment plan\nwith details' }] }],
  }, {}, { config: {}, images: new Map() })) {
    chunks.push(chunk)
  }
  assert.equal(chunks.filter(chunk => chunk.type === 'text-delta').map(chunk => chunk.text).join(''), 'Explain the deployment plan')
  assert.deepEqual(chunks.at(-1).reason, { kind: 'stop' })
})

test('antigravity: ACP errors preserve safe quota diagnostics', () => {
  const error = new AcpError('Resource has been exhausted', 'QUOTA', {
    details: [
      { quotaMetric: 'generate_content_free_tier_requests', quotaId: 'quota-1', retryDelay: '4s' },
    ],
    requestId: 'req-123',
  }, { code: -32603, message: 'Resource has been exhausted' })
  assert.equal(error.code, 'QUOTA')
  assert.equal(error.diagnostics.quotaMetric, 'generate_content_free_tier_requests')
  assert.equal(error.diagnostics.quotaId, 'quota-1')
  assert.equal(error.diagnostics.retryDelay, '4s')
  assert.equal(error.diagnostics.requestId, 'req-123')
})

test('antigravity: ACP usage keeps cached reads separate from fresh input', () => {
  assert.deepEqual(mapUsage({
    inputTokens: 3108,
    outputTokens: 47,
    cachedReadTokens: 9409,
    thoughtTokens: 45,
    totalTokens: 12564,
  }), {
    inputTokens: 3108,
    outputTokens: 47,
    totalTokens: 12564,
    cacheReadTokens: 9409,
    reasoningTokens: 45,
  })
  assert.equal(mapUsage(undefined), undefined)
})

test('antigravity: ACP stop reasons map to harness finishes', () => {
  assert.deepEqual(finishReason('end_turn'), { kind: 'stop' })
  assert.deepEqual(finishReason('max_tokens'), { kind: 'max-tokens' })
  assert.equal(finishReason('cancelled').kind, 'aborted')
  assert.equal(finishReason('refusal').kind, 'error')
  assert.equal(finishReason('max_turn_requests').kind, 'error')
})

test('antigravity: the helper agent is a no-tools main agent', () => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-antigravity-agent-'))
  try {
    const file = ensureAgentProfile(root)
    const text = readFileSync(file, 'utf8')
    assert.match(text, new RegExp(`name: ${AGENT_NAME}`, 'u'))
    assert.match(text, /^tools: \[\]$/mu)
    assert.match(text, /^mainAgent: true$/mu)
    assert.match(text, /^commandExecutionPolicy: off$/mu)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('antigravity: plugin config exposes only the official CLI knobs', () => {
  const config = normalizeConfig({ antigravityCliPath: ' C:/agy/agy.exe ', antigravityGeminiDir: ' C:/agy/profile ' })
  assert.equal(config.antigravityCliPath, 'C:/agy/agy.exe')
  assert.equal(config.antigravityGeminiDir, 'C:/agy/profile')
  assert.equal(config.googleClientSecret, undefined)
  assert.equal(config.googleClientId, undefined)
  assert.equal(config.antigravityHost, undefined)
})

test('antigravity: the private profile defaults under DSH_HOME', () => {
  const previous = process.env.DSH_HOME
  process.env.DSH_HOME = join(tmpdir(), 'dsh-home-test')
  try {
    assert.equal(defaultGeminiDir({}), join(process.env.DSH_HOME, 'subscription-channels', 'antigravity-cli'))
  } finally {
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
  }
})

test('antigravity: fallback catalog groups the CLI families', () => {
  assert.ok(antigravity.models.some(model => model.id === 'gemini-4-neon'))
  assert.ok(antigravity.models.some(model => model.id === 'claude-sonnet-5-5'))
  assert.equal(antigravity.modelInfo('gemini-4-neon').reasoning.efforts.length, 4)
  assert.equal(antigravity.modelInfo('claude-sonnet-5-5').reasoning.defaultEffort, 'medium')
})
