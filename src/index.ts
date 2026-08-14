/**
 * Probe every model configured for the registered provider routes with a tiny
 * completion and report which are usable — as the `check_models` tool and,
 * when a web surface is composed, as the HTTP routes behind the browser
 * panel (see `src/client`).
 * @module dsh-model-check
 */

import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type {} from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-system-prompt'
import type {} from '@deepseek-ai/dsh-tools'
import { applyCheckModelsTool } from './tool.js'
import { applyModelCheckHttp } from './http.js'

/** Cordis plugin name used by loader diagnostics. */
export const name = 'model-check'

/** Services required to enumerate providers and register the tool. */
export const inject = ['tools', 'llm', 'systemPrompt']

/** Plugin config; every field defaults in the schema. */
export interface Config {
  /** Master switch; `false` disables the tool. */
  enabled?: boolean
  /** Probe output cap in tokens. */
  maxTokens?: number
  /** Probe prompt text. */
  prompt?: string
  /** Per-model timeout in milliseconds. */
  timeoutMs?: number
  /** Maximum concurrent probes. */
  concurrency?: number
  /** Provider route filter; empty means every registered provider. */
  providers?: string[]
  /** Model id filter; empty means every advertised model. */
  models?: string[]
}

export const Config: z<Config> = z.object({
  enabled: z.boolean().default(true),
  maxTokens: z.number().step(1).min(1).max(4096).default(64),
  prompt: z.string().default('Reply with exactly the single word: ok'),
  timeoutMs: z.number().step(1).min(1000).max(120000).default(30000),
  concurrency: z.number().step(1).min(1).max(8).default(3),
  providers: z.array(z.string()).default([]),
  models: z.array(z.string()).default([]),
})

/** The shape after schemastery applied the defaults. */
export type ResolvedConfig = Required<Config>

/** Register the tool and the optional web routes; an `enabled: false` config mounts nothing. */
export function apply(ctx: Context, config: Config): void {
  const resolved = config as ResolvedConfig
  if (!resolved.enabled) return
  applyCheckModelsTool(ctx, {
    maxTokens: resolved.maxTokens,
    prompt: resolved.prompt,
    timeoutMs: resolved.timeoutMs,
    concurrency: resolved.concurrency,
    providers: resolved.providers,
    models: resolved.models,
  })
  applyModelCheckHttp(ctx, {
    maxTokens: resolved.maxTokens,
    prompt: resolved.prompt,
    timeoutMs: resolved.timeoutMs,
    concurrency: resolved.concurrency,
  })
}
