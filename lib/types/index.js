/**
 * Probe every model configured for the registered provider routes with a tiny
 * completion and report which are usable — as the `check_models` tool and,
 * when a web surface is composed, as the HTTP routes behind the browser
 * panel (see `src/client`).
 * @module dsh-model-check
 */
import z from '@deepseek-ai/schemastery';
import { applyCheckModelsTool } from './tool.js';
import { applyModelCheckHttp } from './http.js';
/** Cordis plugin name used by loader diagnostics. */
export const name = 'model-check';
/** Services required to enumerate providers and register the tool. */
export const inject = ['tools', 'llm', 'systemPrompt'];
export const Config = z.object({
    enabled: z.boolean().default(true),
    maxTokens: z.number().step(1).min(1).max(4096).default(64),
    prompt: z.string().default('Reply with exactly the single word: ok'),
    timeoutMs: z.number().step(1).min(1000).max(120000).default(30000),
    concurrency: z.number().step(1).min(1).max(8).default(3),
    providers: z.array(z.string()).default([]),
    models: z.array(z.string()).default([]),
});
/** Register the tool and the optional web routes; an `enabled: false` config mounts nothing. */
export function apply(ctx, config) {
    const resolved = config;
    if (!resolved.enabled)
        return;
    applyCheckModelsTool(ctx, {
        maxTokens: resolved.maxTokens,
        prompt: resolved.prompt,
        timeoutMs: resolved.timeoutMs,
        concurrency: resolved.concurrency,
        providers: resolved.providers,
        models: resolved.models,
    });
    applyModelCheckHttp(ctx, {
        maxTokens: resolved.maxTokens,
        prompt: resolved.prompt,
        timeoutMs: resolved.timeoutMs,
        concurrency: resolved.concurrency,
    });
}
//# sourceMappingURL=index.js.map