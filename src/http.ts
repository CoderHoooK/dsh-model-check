/**
 * Host HTTP surface for the browser panel: a catalog endpoint (GET) and a
 * check-run endpoint (POST), registered on the optional `webServer` service.
 * Both routes are loopback-only by composition (the shipped webserver binds
 * 127.0.0.1), carry `Cache-Control: no-store`, and validate every request
 * body before touching the check engine.
 * @module dsh-model-check/src/http
 */

import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-host-webserver'
import { runModelCheck } from './check.js'
import type { ModelCatalog, ModelCheckResult } from './wire.js'

/** GET: the registered providers with their advertised models. */
export const STATUS_PATH = '/model-check/status'
/** POST: run a probe batch over a filtered model set. */
export const RUN_PATH = '/model-check/run'

/** Hard cap on the run-request body so a hostile client cannot buffer unbounded input. */
const MAX_BODY_BYTES = 64 * 1024

/** One accepted run request (client overrides of the plugin defaults). */
export interface ModelCheckRunRequest {
  providers?: string[]
  models?: string[]
  maxTokens?: number
  timeoutMs?: number
}

/** Resolved plugin knobs the run endpoint falls back to. */
export interface ModelCheckHttpOptions {
  maxTokens: number
  prompt: string
  timeoutMs: number
  concurrency: number
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Send one JSON response with an explicit no-store cache policy. */
function sendJson(res: ServerResponse, status: number, value: unknown): void {
  const body = JSON.stringify(value)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(body)
}

/** Read and parse a size-capped JSON request body. */
async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of req) {
    total += (chunk as Buffer).length
    if (total > MAX_BODY_BYTES) throw new Error(`request body exceeds ${MAX_BODY_BYTES} bytes`)
    chunks.push(chunk as Buffer)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown
}

function stringArray(value: unknown, name: string): string[] | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value) || value.some(item => typeof item !== 'string')) {
    throw new Error(`${name} must be an array of strings`)
  }
  return value
}

function integerIn(value: unknown, name: string, min: number, max: number): number | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer from ${min} through ${max}`)
  }
  return value
}

/** Validate a run request, returning a canonical value or a 400 message. */
export function parseRunRequest(body: unknown): ModelCheckRunRequest {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new Error('body must be a JSON object')
  }
  const raw = body as Record<string, unknown>
  return {
    providers: stringArray(raw.providers, 'providers'),
    models: stringArray(raw.models, 'models'),
    maxTokens: integerIn(raw.maxTokens, 'maxTokens', 1, 4096),
    timeoutMs: integerIn(raw.timeoutMs, 'timeoutMs', 1000, 120000),
  }
}

/** Build the live catalog: registered providers with their advertised models. */
export async function buildCatalog(ctx: Context): Promise<ModelCatalog> {
  const notes: string[] = []
  const providers = ctx.llm.listProviders().map(provider => ({
    id: provider.id,
    name: provider.name,
    models: [] as { id: string; name: string }[],
  }))
  for (const provider of providers) {
    try {
      provider.models = (await ctx.llm.listModels(provider.id)).map(model => ({ id: model.id, name: model.name }))
    } catch (error) {
      notes.push(`provider "${provider.id}" could not list models: ${messageOf(error)}`)
    }
    if (provider.models.length === 0) {
      notes.push(`provider "${provider.id}" advertises no models — nothing to probe`)
    }
  }
  return { providers, notes }
}

async function handleStatus(ctx: Context, _req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    sendJson(res, 200, await buildCatalog(ctx))
  } catch (error) {
    sendJson(res, 500, { error: { message: messageOf(error) } })
  }
}

async function handleRun(
  ctx: Context,
  options: ModelCheckHttpOptions,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: { message: `method ${req.method ?? '(none)'} not allowed; use POST` } })
    return
  }
  let request: ModelCheckRunRequest
  try {
    request = parseRunRequest(await readJsonBody(req))
  } catch (error) {
    sendJson(res, 400, { error: { message: messageOf(error) } })
    return
  }
  // A client disconnect cancels the in-flight probes instead of running them out.
  const controller = new AbortController()
  const onClose = (): void => controller.abort()
  req.on('close', onClose)
  try {
    const result: ModelCheckResult = await runModelCheck(ctx, {
      maxTokens: request.maxTokens ?? options.maxTokens,
      prompt: options.prompt,
      timeoutMs: request.timeoutMs ?? options.timeoutMs,
      concurrency: options.concurrency,
      providers: request.providers,
      models: request.models,
    }, controller.signal)
    if (controller.signal.aborted) return // the client is gone; do not write
    sendJson(res, 200, result)
  } catch (error) {
    if (controller.signal.aborted) return
    sendJson(res, 500, { error: { message: messageOf(error) } })
  } finally {
    req.off('close', onClose)
  }
}

/**
 * Register the two HTTP routes when the `webServer` service is composed.
 * Without a web surface the plugin keeps working as a tool only.
 * @param ctx - the plugin context (may acquire `webServer` later).
 * @param options - resolved plugin knobs for the run endpoint.
 */
export function applyModelCheckHttp(ctx: Context, options: ModelCheckHttpOptions): void {
  ctx.inject(['webServer'], (httpCtx) => {
    httpCtx.effect(() => {
      const disposers = [
        httpCtx.webServer.register({
          kind: 'exact',
          path: STATUS_PATH,
          handler: (req, res) => handleStatus(ctx, req, res),
        }),
        httpCtx.webServer.register({
          kind: 'exact',
          path: RUN_PATH,
          handler: (req, res) => handleRun(ctx, options, req, res),
        }),
      ]
      return () => {
        for (const disposer of disposers) disposer()
      }
    }, 'model-check: web routes')
  })
}
