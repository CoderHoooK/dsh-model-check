/**
 * Real-service composition tier: mount the real SystemPrompt, ToolRuntime, and
 * LlmRuntime services with a scriptable in-repo adapter, then mount this
 * plugin and drive the registered `check_models` tool through the real tool
 * registry. Verifies the inject contract, tool registration, schema
 * validation, and the probe path through the real `llm/stream` seam.
 */

import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import LlmRuntime, { CallId, LlmAdapter } from '@deepseek-ai/dsh-llm'
import type { GenerateOptions, LlmModelInfo, LlmResolvedModelInfo, StreamChunk } from '@deepseek-ai/dsh-llm'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import { apply as applyModelCheck, Config as ModelCheckConfig, inject as modelCheckInject, name as modelCheckName } from '../src/index.ts'

const MODEL_CHECK_PLUGIN = {
  name: modelCheckName,
  inject: modelCheckInject,
  apply: applyModelCheck,
  Config: ModelCheckConfig,
}

const MODEL_CHECK_CONFIG = {
  enabled: true,
  maxTokens: 8,
  prompt: 'ping',
  timeoutMs: 5000,
  concurrency: 2,
}

/** In-repo adapter: canned successes and failures per model id. */
class FakeAdapter extends LlmAdapter {
  override providerInfo(provider: string) {
    return { id: provider, name: 'Fake' }
  }

  override listModels(provider: string): Promise<readonly LlmModelInfo[]> {
    return Promise.resolve([
      { provider, id: 'fake-ok', name: 'Fake OK' },
      { provider, id: 'fake-auth', name: 'Fake Auth' },
      { provider, id: 'fake-unknown', name: 'Fake Unknown' },
    ])
  }

  override resolveModel(provider: string, model: string): Promise<LlmResolvedModelInfo> {
    if (model === 'fake-unknown') {
      return Promise.reject(Object.assign(new Error('model not found'), { code: 'UNKNOWN_MODEL' }))
    }
    return Promise.resolve({ provider, id: model, name: model })
  }

  async * stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    if (options.model === 'fake-auth') {
      yield { type: 'finish', reason: { kind: 'error', failure: { message: 'invalid api key', code: 'AUTH' } } }
      return
    }
    yield { type: 'usage', usage: { inputTokens: 4, outputTokens: 2 } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}

/** Real services plus the fake adapter; the plugin itself is mounted per test. */
async function setupBase() {
  const ctx = new Context()
  await ctx.plugin(SystemPrompt, {})
  await ctx.plugin(ToolRuntime, { mode: 'native' })
  await ctx.plugin(LlmRuntime, {})
  const adapter = new FakeAdapter()
  ctx.llm.registerAdapter(['fake'], adapter)
  return ctx
}

describe('dsh-model-check in a real composition', () => {
  it('registers the tool and probes every advertised model', async () => {
    const ctx = await setupBase()
    try {
      await ctx.plugin(MODEL_CHECK_PLUGIN, MODEL_CHECK_CONFIG)
      expect(ctx.tools.get('check_models')).toBeDefined()
      const result = await ctx.tools.execute({
        signal: new AbortController().signal,
        callId: CallId('check-1'),
        name: 'check_models',
        arguments: {},
      })
      expect(result.isError).toBe(false)
      const value = result.value as {
        summary: { total: number; ok: number; error: number; invalid: number }
        entries: Array<{ model: string; status: string; code?: string }>
      }
      expect(value.entries).toHaveLength(3)
      expect(value.summary.total).toBe(3)
      expect(value.summary.ok).toBe(1)
      expect(value.summary.error).toBe(1)
      expect(value.summary.invalid).toBe(1)
      expect(value.entries.find(entry => entry.model === 'fake-ok')?.status).toBe('ok')
      expect(value.entries.find(entry => entry.model === 'fake-auth')).toMatchObject({ status: 'error', code: 'AUTH' })
      expect(value.entries.find(entry => entry.model === 'fake-unknown')).toMatchObject({ status: 'invalid', code: 'UNKNOWN_MODEL' })
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('honors per-call provider/model filters', async () => {
    const ctx = await setupBase()
    try {
      await ctx.plugin(MODEL_CHECK_PLUGIN, MODEL_CHECK_CONFIG)
      const result = await ctx.tools.execute({
        signal: new AbortController().signal,
        callId: CallId('check-2'),
        name: 'check_models',
        arguments: { models: ['fake-auth'] },
      })
      expect(result.isError).toBe(false)
      const value = result.value as { entries: Array<{ model: string }> }
      expect(value.entries.map(entry => entry.model)).toEqual(['fake-auth'])
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('rejects invalid per-call bounds', async () => {
    const ctx = await setupBase()
    try {
      await ctx.plugin(MODEL_CHECK_PLUGIN, MODEL_CHECK_CONFIG)
      const result = await ctx.tools.execute({
        signal: new AbortController().signal,
        callId: CallId('check-3'),
        name: 'check_models',
        arguments: { timeout_ms: 1 },
      })
      expect(result.isError).toBe(true)
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('unregisters the tool when the plugin fiber disposes', async () => {
    const ctx = await setupBase()
    const fiber = await ctx.plugin(MODEL_CHECK_PLUGIN, MODEL_CHECK_CONFIG)
    expect(ctx.tools.get('check_models')).toBeDefined()
    await fiber.dispose()
    expect(ctx.tools.get('check_models')).toBeUndefined()
    await ctx.fiber.dispose()
  })
})
