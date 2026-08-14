/**
 * Model usability probing: enumerate every registered provider's advertised
 * models and probe each one with a tiny completion through `ctx.llm.stream`.
 *
 * The probe never touches settings or credentials directly — the registered
 * adapters resolve their own connection facts per request, so a failed probe
 * reports the same failure code and message a real conversation would hit
 * (AUTH, MISSING_CREDENTIAL, RATE_LIMIT, QUOTA, TIMEOUT, ...).
 * @module dsh-model-check/src/check
 */

import type { Context } from '@deepseek-ai/cordis'
import { createUserMessage } from '@deepseek-ai/dsh-llm/message'
import { ReasoningEffortId } from '@deepseek-ai/dsh-llm'
import type { LlmResolvedModelInfo, StreamChunk } from '@deepseek-ai/dsh-llm'
import type { ModelCheckEntry, ModelCheckResult, ModelCheckStatus, ModelCheckSummary } from './wire.js'

export type { ModelCheckEntry, ModelCheckResult, ModelCheckStatus, ModelCheckSummary } from './wire.js'

/** Probe knobs, resolved from plugin config. */
export interface ModelCheckOptions {
  /** Probe output cap in tokens. */
  maxTokens: number
  /** Probe prompt text. */
  prompt: string
  /** Per-model timeout in milliseconds. */
  timeoutMs: number
}

/** One provider/model pair to probe. */
export interface ModelCandidate {
  provider: string
  providerName: string
  model: string
  modelName: string
}

/** Filter for {@link enumerateCandidates}; an empty list means "no filter". */
export interface CandidateFilter {
  providers?: readonly string[]
  models?: readonly string[]
}

const MAX_DETAIL_CHARS = 300
const MAX_REPLY_PREVIEW_CHARS = 60
/** Canonical "no thinking" effort id shared by the shipped adapters. */
const OFF_REASONING_EFFORT = ReasoningEffortId('off')

/** Render a thrown value or message as a bounded one-line detail. */
function detailOf(value: unknown): string {
  const message = value instanceof Error ? value.message : String(value)
  return message.length <= MAX_DETAIL_CHARS ? message : `${message.slice(0, MAX_DETAIL_CHARS - 1)}…`
}

/** Read a stable harness code off a thrown value when it carries one. */
function codeOf(value: unknown): string | undefined {
  const code = (value as { code?: unknown } | null)?.code
  return typeof code === 'string' && code.length > 0 ? code : undefined
}

/** One-line reply preview for a successful probe. */
function replyDetail(reply: string): string {
  const trimmed = reply.trim()
  const preview = trimmed.length === 0 ? '(empty reply)' : JSON.stringify(trimmed.slice(0, MAX_REPLY_PREVIEW_CHARS))
  return `reply: ${preview}`
}

/** Fold a list of entries into per-status counts. */
export function summarize(entries: readonly ModelCheckEntry[]): ModelCheckSummary {
  const summary: ModelCheckSummary = {
    total: entries.length,
    ok: 0,
    error: 0,
    timeout: 0,
    invalid: 0,
    cancelled: 0,
  }
  for (const entry of entries) summary[entry.status] += 1
  return summary
}

/** Terminal-finish outcome handling shared by the success and failure paths. */
function finishEntry(
  base: Omit<ModelCheckEntry, 'status' | 'detail' | 'latencyMs' | 'code' | 'usage'>,
  finish: Extract<StreamChunk, { type: 'finish' }>,
  state: { usage?: ModelCheckEntry['usage']; reply: string; started: number; cancelled: boolean; timedOut: boolean },
): ModelCheckEntry {
  const latencyMs = Date.now() - state.started
  const reason = finish.reason
  if (reason.kind === 'stop' || reason.kind === 'tool-calls' || reason.kind === 'max-tokens') {
    return {
      ...base,
      status: 'ok',
      detail: replyDetail(state.reply),
      latencyMs,
      ...state.usage === undefined ? {} : { usage: state.usage },
    }
  }
  if (reason.kind === 'aborted') {
    return {
      ...base,
      status: state.cancelled ? 'cancelled' : state.timedOut ? 'timeout' : 'cancelled',
      code: reason.failure.code,
      detail: detailOf(reason.failure.message),
      latencyMs,
    }
  }
  return {
    ...base,
    status: 'error',
    code: reason.failure.code,
    detail: detailOf(reason.failure.message),
    latencyMs,
  }
}

/**
 * Probe one model with a tiny completion. Exact-model identity is resolved
 * first (an unknown model fails there without any provider request); the
 * completion then streams through the same `llm/stream` seam a real
 * conversation uses, under a per-model timeout and the caller's signal.
 * @param ctx - context with the `llm` service mounted.
 * @param candidate - the provider/model pair to probe.
 * @param options - probe knobs.
 * @param execSignal - optional caller cancellation; abort maps to `cancelled`.
 * @returns the probed row.
 */
export async function probeModel(
  ctx: Context,
  candidate: ModelCandidate,
  options: ModelCheckOptions,
  execSignal?: AbortSignal,
): Promise<ModelCheckEntry> {
  const started = Date.now()
  const base: Omit<ModelCheckEntry, 'status' | 'detail' | 'latencyMs' | 'code' | 'usage'> = {
    provider: candidate.provider,
    providerName: candidate.providerName,
    model: candidate.model,
    modelName: candidate.modelName,
  }

  let info: LlmResolvedModelInfo
  try {
    info = await ctx.llm.resolveModelInfo(candidate.provider, candidate.model, execSignal)
  } catch (error) {
    return {
      ...base,
      status: 'invalid',
      code: codeOf(error) ?? 'UNKNOWN_MODEL',
      detail: detailOf(error),
      latencyMs: Date.now() - started,
    }
  }
  // Probe with thinking disabled when the model offers it: the tiny output cap
  // must produce visible text, and reasoning tokens would otherwise consume it.
  // Models without reasoning metadata (hand-declared gateway routes) skip the
  // field and keep the provider default.
  const reasoningEffort = info.reasoning?.efforts.some(effort => effort.id === OFF_REASONING_EFFORT)
    ? OFF_REASONING_EFFORT
    : undefined

  const controller = new AbortController()
  let cancelled = false
  let timedOut = false
  const onExecAbort = (): void => {
    cancelled = true
    controller.abort()
  }
  if (execSignal !== undefined) {
    if (execSignal.aborted) {
      return { ...base, status: 'cancelled', detail: 'cancelled before the probe started', latencyMs: Date.now() - started }
    }
    execSignal.addEventListener('abort', onExecAbort, { once: true })
  }
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, options.timeoutMs)

  let usage: ModelCheckEntry['usage'] | undefined
  let reply = ''
  try {
    const message = createUserMessage({
      content: [{ type: 'text', text: options.prompt }],
      source: { kind: 'user' },
    })
    for await (const chunk of ctx.llm.stream({
      provider: candidate.provider,
      model: candidate.model,
      messages: [message],
      maxTokens: options.maxTokens,
      signal: controller.signal,
      ...reasoningEffort === undefined ? {} : { reasoningEffort },
    })) {
      if (chunk.type === 'usage') {
        usage = { inputTokens: chunk.usage.inputTokens, outputTokens: chunk.usage.outputTokens }
      } else if (chunk.type === 'text-delta') {
        reply += chunk.text
      } else if (chunk.type === 'finish') {
        return finishEntry(base, chunk, { usage, reply, started, cancelled, timedOut })
      }
    }
    // A stream that ended without a terminal finish still produced a usable
    // reply; the finish chunk is the adapter contract, not a consumer demand.
    return {
      ...base,
      status: 'ok',
      detail: replyDetail(reply),
      latencyMs: Date.now() - started,
      ...usage === undefined ? {} : { usage },
    }
  } catch (error) {
    // Middleware and consumer failures remain thrown by `llm/stream`; classify
    // them so one broken wrapper cannot abort the whole check run.
    return {
      ...base,
      status: 'error',
      code: codeOf(error) ?? 'INTERNAL',
      detail: detailOf(error),
      latencyMs: Date.now() - started,
    }
  } finally {
    clearTimeout(timer)
    execSignal?.removeEventListener('abort', onExecAbort)
  }
}

/**
 * Enumerate the provider/model pairs to probe: registered providers filtered
 * by `filter.providers`, each listing models filtered by `filter.models`.
 * Providers that cannot list models or advertise none become notes, never
 * probe rows.
 * @param ctx - context with the `llm` service mounted.
 * @param filter - provider/model id filters; empty means "no filter".
 * @returns probe candidates plus orientation notes.
 */
export async function enumerateCandidates(
  ctx: Context,
  filter: CandidateFilter,
): Promise<{ candidates: ModelCandidate[]; notes: string[] }> {
  const notes: string[] = []
  const candidates: ModelCandidate[] = []
  const providers = ctx.llm.listProviders()
  const providerFilter = filter.providers ?? []
  const modelFilter = filter.models ?? []
  const missing = providerFilter.filter(id => !providers.some(provider => provider.id === id))
  if (missing.length > 0) notes.push(`requested provider(s) not registered: ${missing.join(', ')}`)
  for (const provider of providers) {
    if (providerFilter.length > 0 && !providerFilter.includes(provider.id)) continue
    let models: readonly { id: string; name: string }[]
    try {
      models = await ctx.llm.listModels(provider.id)
    } catch (error) {
      notes.push(`provider "${provider.id}" could not list models: ${detailOf(error)}`)
      continue
    }
    if (models.length === 0) {
      notes.push(`provider "${provider.id}" advertises no models — nothing to probe`)
      continue
    }
    for (const model of models) {
      if (modelFilter.length > 0 && !modelFilter.includes(model.id)) continue
      candidates.push({
        provider: provider.id,
        providerName: provider.name,
        model: model.id,
        modelName: model.name,
      })
    }
  }
  if (candidates.length === 0 && notes.length === 0) {
    notes.push('no registered provider advertises any model')
  }
  return { candidates, notes }
}

/**
 * Run a bounded number of probes concurrently.
 * @param items - work items, probed in order of completion.
 * @param limit - maximum concurrent in-flight probes.
 * @param fn - one probe.
 * @returns results in input order.
 */
export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length)
  let next = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const index = next++
      if (index >= items.length) return
      results[index] = await fn(items[index], index)
    }
  })
  await Promise.all(workers)
  return results
}

/** Full check-run options: probe knobs plus filters and concurrency. */
export interface RunModelCheckOptions extends ModelCheckOptions {
  /** Maximum concurrent probes. */
  concurrency: number
  /** Provider route filter; empty means every registered provider. */
  providers?: readonly string[]
  /** Model id filter; empty means every advertised model. */
  models?: readonly string[]
}

/**
 * Run one full check: enumerate candidates, probe each with bounded
 * concurrency, and summarize.
 * @param ctx - context with the `llm` service mounted.
 * @param options - probe knobs, filters, and concurrency.
 * @param signal - optional caller cancellation forwarded to every probe.
 * @returns the canonical result.
 */
export async function runModelCheck(
  ctx: Context,
  options: RunModelCheckOptions,
  signal?: AbortSignal,
): Promise<ModelCheckResult> {
  const { candidates, notes } = await enumerateCandidates(ctx, {
    providers: options.providers,
    models: options.models,
  })
  const entries = await mapLimit(candidates, options.concurrency, candidate =>
    probeModel(ctx, candidate, options, signal))
  return {
    checkedAt: new Date().toISOString(),
    summary: summarize(entries),
    entries,
    notes,
  }
}
