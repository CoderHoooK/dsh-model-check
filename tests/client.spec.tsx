// @vitest-environment jsdom
/**
 * Browser half tier: the client plugin registers the panel entry into the
 * `shell.overlay` seat with the documented id/order, withdrawals and reloads
 * are fiber-safe, and the host-reply validators reject malformed wire
 * payloads. The slots face is a fake (the real SlotRegistry is exercised by
 * the loader/GUI composition); the component itself is only registered here,
 * not rendered.
 */

import { describe, expect, it } from 'vitest'
import { Context, Service } from '@deepseek-ai/cordis'
import { apply, inject } from '../src/client/index.ts'
import { parseJsonResponse, validateCatalog, validateResult } from '../src/client/http.ts'

/** Minimal slots service recording the plugin's registration contract. */
class FakeSlots extends Service {
  readonly registrations: Array<{ name: string; id: string; order?: number }> = []

  constructor(ctx: Context) {
    super(ctx, 'slots')
  }

  register(options: { name: string; id: string; order?: number }, _component: unknown): () => void {
    this.registrations.push({ name: options.name, id: options.id, order: options.order })
    return () => {
      const index = this.registrations.findIndex(entry => entry.id === options.id)
      if (index >= 0) this.registrations.splice(index, 1)
    }
  }

  /** The plugin waits for the seat declaration via inject; the fake declares it immediately. */
  inject(_key: string, callback: () => () => void): () => void {
    // Mirror the real SlotRegistry: the injection rides the calling fiber's
    // effect so disposal runs the callback's disposer.
    return this.ctx.effect(() => callback(), 'fake-slots: inject') as unknown as () => void
  }
}

async function bench() {
  const ctx = new Context()
  new FakeSlots(ctx)
  const fiber = ctx.plugin({ inject: [...inject], apply })
  return { ctx, fiber }
}

const CATALOG = {
  providers: [
    { id: 'a', name: 'Provider A', models: [{ id: 'a-1', name: 'A One' }] },
  ],
  notes: [],
}

const RESULT = {
  checkedAt: '2026-01-01T00:00:00.000Z',
  summary: { total: 1, ok: 1, error: 0, timeout: 0, invalid: 0, cancelled: 0 },
  entries: [{
    provider: 'a', providerName: 'Provider A', model: 'a-1', modelName: 'A One',
    status: 'ok', detail: 'reply: "ok"', latencyMs: 12,
  }],
  notes: [],
}

describe('dsh-model-check client plugin', () => {
  it('registers the panel entry at shell.overlay with the documented id and order', async () => {
    const b = await bench()
    await b.fiber.await()
    expect(b.ctx.slots.registrations).toEqual([{ name: 'shell.overlay', id: 'model-check', order: 100 }])
    await b.fiber.dispose()
  })

  it('withdraws the entry with the plugin fiber', async () => {
    const b = await bench()
    await b.fiber.await()
    await b.fiber.dispose()
    expect(b.ctx.slots.registrations).toHaveLength(0)
  })

  it('re-registers cleanly on reload (HMR safety)', async () => {
    const b = await bench()
    await b.fiber.await()
    await b.fiber.dispose()
    const reloaded = b.ctx.plugin({ inject: [...inject], apply })
    await reloaded.await()
    expect(b.ctx.slots.registrations).toEqual([{ name: 'shell.overlay', id: 'model-check', order: 100 }])
  })
})

describe('client wire validation', () => {
  it('validates a well-formed catalog', () => {
    expect(validateCatalog(structuredClone(CATALOG))).toEqual(CATALOG)
  })

  it('rejects a malformed catalog', () => {
    expect(() => validateCatalog({ providers: 'nope' })).toThrow('catalog reply')
    expect(() => validateCatalog({ providers: [{ id: 'a' }] })).toThrow('catalog provider entry')
    expect(() => validateCatalog({ providers: [{ id: 'a', name: 'A', models: [{}] }] })).toThrow('catalog model entry')
  })

  it('validates a well-formed result', () => {
    expect(validateResult(structuredClone(RESULT))).toEqual(RESULT)
  })

  it('rejects a malformed result', () => {
    expect(() => validateResult({ entries: [] })).toThrow('run reply')
    expect(() => validateResult({ ...RESULT, entries: [{ status: 'ok' }] })).toThrow('run reply entry')
  })

  it('surfaces host error payloads as readable errors', async () => {
    const response = {
      ok: false,
      status: 500,
      json: async () => ({ error: { message: 'boom' } }),
    } as unknown as Response
    await expect(parseJsonResponse(response)).rejects.toThrow('boom')
  })

  it('rejects a non-JSON host reply', async () => {
    const response = {
      ok: true,
      status: 200,
      json: async () => { throw new SyntaxError('Unexpected token') },
    } as unknown as Response
    await expect(parseJsonResponse(response)).rejects.toThrow('non-JSON')
  })
})
