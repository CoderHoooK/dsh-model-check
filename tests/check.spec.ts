/**
 * Unit tier for the check engine: probe outcome classification (ok, error,
 * timeout, invalid, cancelled), enumeration with filters and notes, summary
 * counting, and the markdown projection — all against a scriptable fake
 * `ctx.llm`, no real services.
 */

import { describe, expect, it } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import type {
  GenerateOptions,
  LlmModelInfo,
  LlmProviderInfo,
  LlmResolvedModelInfo,
  StreamChunk,
} from '@deepseek-ai/dsh-llm'
import { enumerateCandidates, probeModel, runModelCheck, summarize } from '../src/check.ts'
import type { ModelCheckEntry } from '../src/check.ts'
import { renderModelCheck } from '../src/render.ts'

/** Minimal `llm` service surface the check engine touches. */
interface FakeLlm {
  listProviders(): LlmProviderInfo[]
  listModels(provider: string): Promise<LlmModelInfo[]>
  resolveModelInfo(provider: string, model: string, signal?: AbortSignal): Promise<LlmResolvedModelInfo>
  stream(options: GenerateOptions): AsyncIterable<StreamChunk>
}

function makeCtx(llm: FakeLlm): Context {
  return { llm } as unknown as Context
}

const CANDIDATE = { provider: 'fake', providerName: 'Fake', model: 'fake-model', modelName: 'Fake Model' }
const OPTIONS = { maxTokens: 8, prompt: 'ping', timeoutMs: 1000 }

function okStream(): AsyncIterable<StreamChunk> {
  return (async function* () {
    yield { type: 'usage', usage: { inputTokens: 5, outputTokens: 3 } }
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text: 'ok' }
    yield { type: 'block-end', index: 0, block: { type: 'text', text: 'ok' } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  })()
}

describe('probeModel', () => {
  it('classifies a successful completion as ok with usage and latency', async () => {
    const ctx = makeCtx({
      listProviders: () => [],
      listModels: async () => [],
      resolveModelInfo: async () => ({ provider: 'fake', id: 'fake-model', name: 'Fake Model' }),
      stream: okStream,
    })
    const entry = await probeModel(ctx, CANDIDATE, OPTIONS)
    expect(entry.status).toBe('ok')
    expect(entry.usage).toEqual({ inputTokens: 5, outputTokens: 3 })
    expect(entry.latencyMs).toBeGreaterThanOrEqual(0)
    expect(entry.detail).toContain('reply')
    expect(entry.code).toBeUndefined()
  })

  it('classifies a terminal error finish with its stable code', async () => {
    const ctx = makeCtx({
      listProviders: () => [],
      listModels: async () => [],
      resolveModelInfo: async () => ({ provider: 'fake', id: 'fake-model', name: 'Fake Model' }),
      stream: async function* () {
        yield { type: 'finish', reason: { kind: 'error', failure: { message: 'invalid api key', code: 'AUTH', status: 401 } } }
      },
    })
    const entry = await probeModel(ctx, CANDIDATE, OPTIONS)
    expect(entry.status).toBe('error')
    expect(entry.code).toBe('AUTH')
    expect(entry.detail).toContain('invalid api key')
  })

  it('classifies an adapter abort after the per-model timeout as timeout', async () => {
    const ctx = makeCtx({
      listProviders: () => [],
      listModels: async () => [],
      resolveModelInfo: async () => ({ provider: 'fake', id: 'fake-model', name: 'Fake Model' }),
      stream: async function* (options) {
        yield { type: 'usage', usage: { inputTokens: 1, outputTokens: 0 } }
        await new Promise<void>((resolve) => {
          options.signal?.addEventListener('abort', () => resolve(), { once: true })
        })
        if (options.signal?.aborted) {
          yield { type: 'finish', reason: { kind: 'aborted', failure: { message: 'aborted', code: 'ABORTED' } } }
        }
      },
    })
    const entry = await probeModel(ctx, CANDIDATE, { ...OPTIONS, timeoutMs: 30 })
    expect(entry.status).toBe('timeout')
    expect(entry.code).toBe('ABORTED')
  })

  it('classifies a caller-aborted probe as cancelled without probing', async () => {
    const controller = new AbortController()
    controller.abort()
    const ctx = makeCtx({
      listProviders: () => [],
      listModels: async () => [],
      resolveModelInfo: async () => ({ provider: 'fake', id: 'fake-model', name: 'Fake Model' }),
      stream: okStream,
    })
    const entry = await probeModel(ctx, CANDIDATE, OPTIONS, controller.signal)
    expect(entry.status).toBe('cancelled')
  })

  it('requests the off reasoning effort when the model offers it', async () => {
    const requests: GenerateOptions[] = []
    const ctx = makeCtx({
      listProviders: () => [],
      listModels: async () => [],
      resolveModelInfo: async () => ({
        provider: 'fake',
        id: 'fake-model',
        name: 'Fake Model',
        reasoning: {
          efforts: [{ id: 'off', name: 'Off' }, { id: 'high', name: 'High' }],
          defaultEffort: 'high',
        },
      }),
      stream: async function* (options) {
        requests.push(options)
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    })
    await probeModel(ctx, CANDIDATE, OPTIONS)
    expect(requests[0]?.reasoningEffort).toBe('off')
  })

  it('omits the reasoning effort for models without reasoning metadata', async () => {
    const requests: GenerateOptions[] = []
    const ctx = makeCtx({
      listProviders: () => [],
      listModels: async () => [],
      resolveModelInfo: async () => ({ provider: 'fake', id: 'fake-model', name: 'Fake Model' }),
      stream: async function* (options) {
        requests.push(options)
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    })
    await probeModel(ctx, CANDIDATE, OPTIONS)
    expect(requests[0]?.reasoningEffort).toBeUndefined()
  })

  it('classifies an unknown model as invalid with its code, without any stream', async () => {
    let streamed = false
    const ctx = makeCtx({
      listProviders: () => [],
      listModels: async () => [],
      resolveModelInfo: async () => {
        throw Object.assign(new Error('model not found'), { code: 'UNKNOWN_MODEL' })
      },
      stream: async function* () {
        streamed = true
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    })
    const entry = await probeModel(ctx, CANDIDATE, OPTIONS)
    expect(entry.status).toBe('invalid')
    expect(entry.code).toBe('UNKNOWN_MODEL')
    expect(streamed).toBe(false)
  })

  it('classifies a thrown middleware failure without aborting the run', async () => {
    const ctx = makeCtx({
      listProviders: () => [],
      listModels: async () => [],
      resolveModelInfo: async () => ({ provider: 'fake', id: 'fake-model', name: 'Fake Model' }),
      stream: async function* () {
        throw Object.assign(new Error('wrapper exploded'), { code: 'INTERNAL' })
      },
    })
    const entry = await probeModel(ctx, CANDIDATE, OPTIONS)
    expect(entry.status).toBe('error')
    expect(entry.code).toBe('INTERNAL')
  })
})

describe('enumerateCandidates', () => {
  const llm: FakeLlm = {
    listProviders: () => [
      { id: 'a', name: 'Provider A' },
      { id: 'b', name: 'Provider B' },
    ],
    listModels: async (provider) => provider === 'a'
      ? [
        { provider: 'a', id: 'a-1', name: 'A One' },
        { provider: 'a', id: 'a-2', name: 'A Two' },
      ]
      : [],
    resolveModelInfo: async () => ({ provider: 'a', id: 'a-1', name: 'A One' }),
    stream: okStream,
  }

  it('enumerates advertised models and notes providers with none', async () => {
    const { candidates, notes } = await enumerateCandidates(makeCtx(llm), {})
    expect(candidates.map(candidate => candidate.model)).toEqual(['a-1', 'a-2'])
    expect(notes.some(note => note.includes('"b"') && note.includes('advertises no models'))).toBe(true)
  })

  it('applies provider and model filters and notes unregistered targets', async () => {
    const { candidates, notes } = await enumerateCandidates(makeCtx(llm), {
      providers: ['a', 'missing'],
      models: ['a-2', 'nope'],
    })
    expect(candidates.map(candidate => candidate.model)).toEqual(['a-2'])
    expect(notes.some(note => note.includes('missing'))).toBe(true)
  })
})

describe('runModelCheck / summarize / render', () => {
  it('summarizes entries per status', () => {
    const entries: ModelCheckEntry[] = [
      { provider: 'a', providerName: 'A', model: 'a-1', modelName: 'A One', status: 'ok', detail: 'reply', latencyMs: 10 },
      { provider: 'a', providerName: 'A', model: 'a-2', modelName: 'A Two', status: 'error', code: 'AUTH', detail: 'bad key', latencyMs: 20 },
      { provider: 'b', providerName: 'B', model: 'b-1', modelName: 'B One', status: 'timeout', code: 'ABORTED', detail: 'slow', latencyMs: 30000 },
    ]
    expect(summarize(entries)).toEqual({ total: 3, ok: 1, error: 1, timeout: 1, invalid: 0, cancelled: 0 })
  })

  it('runs one full check with filters and renders a stable table', async () => {
    const ctx = makeCtx({
      listProviders: () => [{ id: 'a', name: 'Provider A' }],
      listModels: async () => [
        { provider: 'a', id: 'a-1', name: 'A One' },
        { provider: 'a', id: 'a|pipe', name: 'A Pipe' },
      ],
      resolveModelInfo: async (_provider, model) => ({ provider: 'a', id: model, name: model }),
      stream: async function* () {
        yield { type: 'usage', usage: { inputTokens: 4, outputTokens: 2 } }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    })
    const result = await runModelCheck(ctx, { ...OPTIONS, concurrency: 2 })
    expect(result.summary).toEqual({ total: 2, ok: 2, error: 0, timeout: 0, invalid: 0, cancelled: 0 })
    expect(result.entries[0].status).toBe('ok')
    const text = renderModelCheck(result)
    expect(text).toContain('2 checked, 2 usable')
    expect(text).toContain('| Provider | Model | Status | Code | Detail | Latency |')
    expect(text).toContain('a\\|pipe')
  })

  it('renders an empty run with orientation notes', () => {
    const text = renderModelCheck({
      checkedAt: '2026-01-01T00:00:00.000Z',
      summary: { total: 0, ok: 0, error: 0, timeout: 0, invalid: 0, cancelled: 0 },
      entries: [],
      notes: ['no registered provider advertises any model'],
    })
    expect(text).toContain('0 checked, 0 usable')
    expect(text).toContain('No configured models to probe.')
    expect(text).toContain('- no registered provider advertises any model')
  })
})
