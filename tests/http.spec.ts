/**
 * Host HTTP tier: run-request validation, catalog building over a fake
 * `llm` service, and the route registration against a fake `webServer`.
 */

import { describe, expect, it } from 'vitest'
import { Context, Service } from '@deepseek-ai/cordis'
import type { LlmModelInfo, LlmProviderInfo } from '@deepseek-ai/dsh-llm'
import { applyModelCheckHttp, buildCatalog, parseRunRequest, RUN_PATH, STATUS_PATH } from '../src/http.ts'

interface FakeLlm {
  listProviders(): LlmProviderInfo[]
  listModels(provider: string): Promise<LlmModelInfo[]>
}

function makeLlm(): FakeLlm {
  return {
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
  }
}

describe('parseRunRequest', () => {
  it('accepts an empty object and optional filters', () => {
    expect(parseRunRequest({})).toEqual({})
    const parsed = parseRunRequest({ providers: ['a'], models: ['a-1'], maxTokens: 32, timeoutMs: 5000 })
    expect(parsed).toEqual({ providers: ['a'], models: ['a-1'], maxTokens: 32, timeoutMs: 5000 })
  })

  it('rejects non-object bodies', () => {
    expect(() => parseRunRequest(null)).toThrow('body must be a JSON object')
    expect(() => parseRunRequest([1])).toThrow('body must be a JSON object')
    expect(() => parseRunRequest('x')).toThrow('body must be a JSON object')
  })

  it('rejects malformed filters and out-of-range knobs', () => {
    expect(() => parseRunRequest({ providers: 'a' })).toThrow('providers must be an array of strings')
    expect(() => parseRunRequest({ models: [1] })).toThrow('models must be an array of strings')
    expect(() => parseRunRequest({ maxTokens: 0 })).toThrow('maxTokens must be an integer from 1 through 4096')
    expect(() => parseRunRequest({ timeoutMs: 10 })).toThrow('timeoutMs must be an integer from 1000 through 120000')
    expect(() => parseRunRequest({ maxTokens: 1.5 })).toThrow('maxTokens must be an integer from 1 through 4096')
  })
})

describe('buildCatalog', () => {
  it('groups registered providers with their advertised models', async () => {
    const ctx = { llm: makeLlm() } as unknown as Context
    const catalog = await buildCatalog(ctx)
    expect(catalog.providers).toEqual([
      { id: 'a', name: 'Provider A', models: [{ id: 'a-1', name: 'A One' }, { id: 'a-2', name: 'A Two' }] },
      { id: 'b', name: 'Provider B', models: [] },
    ])
    expect(catalog.notes.some(note => note.includes('"b"') && note.includes('advertises no models'))).toBe(true)
  })
})

/** Minimal stand-in for the webServer service. */
class FakeWebServer extends Service {
  readonly routes: { kind: 'exact' | 'prefix'; path: string }[] = []

  constructor(ctx: Context) {
    super(ctx, 'webServer')
  }

  register(route: { kind: 'exact' | 'prefix'; path: string }): () => void {
    this.routes.push(route)
    return () => {
      this.routes.splice(this.routes.indexOf(route), 1)
    }
  }
}

const HTTP_OPTIONS = { maxTokens: 64, prompt: 'ping', timeoutMs: 30000, concurrency: 3 }

describe('applyModelCheckHttp', () => {
  it('registers the two exact routes when webServer is composed', async () => {
    const ctx = new Context()
    const ws = new FakeWebServer(ctx)
    await ctx.plugin({ name: 'model-check-http', apply: (inner) => applyModelCheckHttp(inner, HTTP_OPTIONS) })
    await new Promise(resolve => setTimeout(resolve, 10))
    expect(ws.routes.map(route => route.path).sort()).toEqual([RUN_PATH, STATUS_PATH].sort())
    expect(ws.routes.every(route => route.kind === 'exact')).toBe(true)
    await ctx.fiber.dispose()
  })

  it('registers nothing without webServer (tool-only composition)', async () => {
    const ctx = new Context()
    await ctx.plugin({ name: 'model-check-http', apply: (inner) => applyModelCheckHttp(inner, HTTP_OPTIONS) })
    await new Promise(resolve => setTimeout(resolve, 10))
    // No crash and no routes anywhere: the optional service simply never binds.
    await ctx.fiber.dispose()
  })
})
