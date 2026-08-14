/**
 * The `check_models` tool: probe every configured model through `ctx.llm` and
 * report which are usable. All registrations are effects of the calling fiber.
 * @module dsh-model-check/src/tool
 */
import type { Context } from '@deepseek-ai/cordis';
/** Resolved tool options (plugin config after defaulting). */
export interface CheckModelsToolOptions {
    /** Probe output cap in tokens. */
    maxTokens: number;
    /** Probe prompt text. */
    prompt: string;
    /** Per-model timeout in milliseconds. */
    timeoutMs: number;
    /** Maximum concurrent probes. */
    concurrency: number;
    /** Provider route filter; empty means every registered provider. */
    providers?: readonly string[];
    /** Model id filter; empty means every advertised model. */
    models?: readonly string[];
}
/**
 * Register the `check_models` tool and its system-prompt guidance.
 * @param ctx - the plugin context; registrations are effects scoped to it.
 * @param options - resolved tool options.
 */
export declare function applyCheckModelsTool(ctx: Context, options: CheckModelsToolOptions): void;
