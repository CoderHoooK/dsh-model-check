/**
 * Real-host HTTP tier: boot the real WebServer (OS-assigned port) beside the
 * real llm/tools/systemPrompt services and this plugin with an in-repo
 * adapter, then hit the /model-check endpoints over real HTTP.
 */

import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import WebServer from '@deepseek-ai/dsh-host-webserver'
import LlmRuntime, { LlmAdapter } from '@deepseek-ai/dsh-llm'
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

async function boot() {
  const ctx = new Context()
  await ctx.plugin(SystemPrompt, {})
  await ctx.plugin(ToolRuntime, { mode: 'native' })
  await ctx.plugin(LlmRuntime, {})
  const adapter = new FakeAdapter()
  ctx.llm.registerAdapter(['fake'], adapter)
  await ctx.plugin(WebServer, { host: '127.0.0.1', port: 0 })
  await ctx.plugin(MODEL_CHECK_PLUGIN, MODEL_CHECK_CONFIG)
  const base = `http://127.0.0.1:${ctx.webServer.port}`
  return { ctx, base }
}

describe('model-check over real HTTP', () => {
  it('serves the catalog, runs a filtered batch, and rejects bad bodies', async () => {
    const { ctx, base } = await boot()
    try {
      const catalog = await fetch(`${base}/model-check/status`).then(response => response.json() as Promise<{
        providers: Array<{ id: string; models: Array<{ id: string }> }>
      }>)
      expect(catalog.providers[0]?.id).toBe('fake')
      expect(catalog.providers[0]?.models.map(model => model.id)).toEqual(['fake-ok', 'fake-auth', 'fake-unknown'])

      const all = await fetch(`${base}/model-check/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      }).then(response => response.json() as Promise<{ summary: { total: number; ok: number; error: number; invalid: number }; entries: Array<{ model: string; status: string }> }>)
      expect(all.summary).toMatchObject({ total: 3, ok: 1, error: 1, invalid: 1 })
      expect(all.entries.map(entry => entry.model).sort()).toEqual(['fake-auth', 'fake-ok', 'fake-unknown'])

      const filtered = await fetch(`${base}/model-check/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ models: ['fake-ok'] }),
      }).then(response => response.json() as Promise<{ entries: Array<{ model: string }> }>)
      expect(filtered.entries.map(entry => entry.model)).toEqual(['fake-ok'])

      const bad = await fetch(`${base}/model-check/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ maxTokens: 0 }),
      })
      expect(bad.status).toBe(400)

      const wrongMethod = await fetch(`${base}/model-check/run`)
      expect(wrongMethod.status).toBe(405)
    } finally {
      await ctx.fiber.dispose()
    }
  })
})
