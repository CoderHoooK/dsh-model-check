/**
 * Browser-side HTTP client for the host `model-check` routes: same-origin
 * fetches with response-shape validation, so a broken host reply becomes a
 * typed error instead of a crash later.
 * @module dsh-model-check/client/http
 */

import type { ModelCatalog, ModelCheckResult } from '../wire.ts'

/** GET catalog endpoint (see src/http.ts on the host). */
export const STATUS_PATH = '/model-check/status'
/** POST run endpoint (see src/http.ts on the host). */
export const RUN_PATH = '/model-check/run'

/** One run request the panel sends; empty filters mean "everything". */
export interface RunRequest {
  providers?: string[]
  models?: string[]
  maxTokens?: number
  timeoutMs?: number
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Parse the JSON body of a fetch response, or throw a readable error. */
export async function parseJsonResponse(response: Response): Promise<unknown> {
  let body: unknown
  try {
    body = await response.json() as unknown
  } catch (error) {
    throw new Error(`model-check: host returned non-JSON (HTTP ${response.status}): ${messageOf(error)}`)
  }
  if (!response.ok) {
    const detail = typeof body === 'object' && body !== null && typeof (body as { error?: { message?: unknown } }).error?.message === 'string'
      ? (body as { error: { message: string } }).error.message
      : `HTTP ${response.status}`
    throw new Error(`model-check: ${detail}`)
  }
  return body
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Validate one catalog payload; a malformed reply is a hard error. */
export function validateCatalog(value: unknown): ModelCatalog {
  if (!isRecord(value) || !Array.isArray(value.providers)) {
    throw new Error('model-check: catalog reply is not a { providers: [...] } object')
  }
  const providers = value.providers.map((provider) => {
    if (!isRecord(provider) || typeof provider.id !== 'string' || typeof provider.name !== 'string'
      || !Array.isArray(provider.models)) {
      throw new Error('model-check: catalog provider entry is malformed')
    }
    const models = provider.models.map((model) => {
      if (!isRecord(model) || typeof model.id !== 'string' || typeof model.name !== 'string') {
        throw new Error('model-check: catalog model entry is malformed')
      }
      return { id: model.id, name: model.name }
    })
    return { id: provider.id, name: provider.name, models }
  })
  const notes = Array.isArray(value.notes) ? value.notes.filter((note): note is string => typeof note === 'string') : []
  return { providers, notes }
}

/** Validate one check-result payload; a malformed reply is a hard error. */
export function validateResult(value: unknown): ModelCheckResult {
  if (!isRecord(value) || typeof value.checkedAt !== 'string'
    || !isRecord(value.summary) || !Array.isArray(value.entries)) {
    throw new Error('model-check: run reply is not a { checkedAt, summary, entries } object')
  }
  const entries = value.entries.map((entry) => {
    if (!isRecord(entry) || typeof entry.provider !== 'string' || typeof entry.model !== 'string'
      || typeof entry.status !== 'string' || typeof entry.detail !== 'string'
      || typeof entry.latencyMs !== 'number') {
      throw new Error('model-check: run reply entry is malformed')
    }
    return {
      provider: entry.provider,
      providerName: typeof entry.providerName === 'string' ? entry.providerName : entry.provider,
      model: entry.model,
      modelName: typeof entry.modelName === 'string' ? entry.modelName : entry.model,
      status: entry.status as ModelCheckResult['entries'][number]['status'],
      ...typeof entry.code === 'string' ? { code: entry.code } : {},
      detail: entry.detail,
      latencyMs: entry.latencyMs,
      ...isRecord(entry.usage) && typeof entry.usage.inputTokens === 'number' && typeof entry.usage.outputTokens === 'number'
        ? { usage: { inputTokens: entry.usage.inputTokens, outputTokens: entry.usage.outputTokens } }
        : {},
    }
  })
  return {
    checkedAt: value.checkedAt,
    summary: {
      total: typeof value.summary.total === 'number' ? value.summary.total : entries.length,
      ok: typeof value.summary.ok === 'number' ? value.summary.ok : 0,
      error: typeof value.summary.error === 'number' ? value.summary.error : 0,
      timeout: typeof value.summary.timeout === 'number' ? value.summary.timeout : 0,
      invalid: typeof value.summary.invalid === 'number' ? value.summary.invalid : 0,
      cancelled: typeof value.summary.cancelled === 'number' ? value.summary.cancelled : 0,
    },
    entries,
    notes: Array.isArray(value.notes) ? value.notes.filter((note): note is string => typeof note === 'string') : [],
  }
}

/** Fetch the live catalog (registered providers and their advertised models). */
export async function fetchCatalog(signal?: AbortSignal): Promise<ModelCatalog> {
  const response = await fetch(STATUS_PATH, {
    signal,
    headers: { Accept: 'application/json' },
  })
  return validateCatalog(await parseJsonResponse(response))
}

/** Run one probe batch over the requested model set. */
export async function runCheck(request: RunRequest, signal?: AbortSignal): Promise<ModelCheckResult> {
  const response = await fetch(RUN_PATH, {
    method: 'POST',
    signal,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  })
  return validateResult(await parseJsonResponse(response))
}
