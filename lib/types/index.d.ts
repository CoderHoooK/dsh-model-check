/**
 * Probe every model configured for the registered provider routes with a tiny
 * completion and report which are usable — as the `check_models` tool and,
 * when a web surface is composed, as the HTTP routes behind the browser
 * panel (see `src/client`).
 * @module dsh-model-check
 */
import type { Context } from '@deepseek-ai/cordis';
import z from '@deepseek-ai/schemastery';
/** Cordis plugin name used by loader diagnostics. */
export declare const name = "model-check";
/** Services required to enumerate providers and register the tool. */
export declare const inject: string[];
/** Plugin config; every field defaults in the schema. */
export interface Config {
    /** Master switch; `false` disables the tool. */
    enabled?: boolean;
    /** Probe output cap in tokens. */
    maxTokens?: number;
    /** Probe prompt text. */
    prompt?: string;
    /** Per-model timeout in milliseconds. */
    timeoutMs?: number;
    /** Maximum concurrent probes. */
    concurrency?: number;
    /** Provider route filter; empty means every registered provider. */
    providers?: string[];
    /** Model id filter; empty means every advertised model. */
    models?: string[];
}
export declare const Config: z<Config>;
/** The shape after schemastery applied the defaults. */
export type ResolvedConfig = Required<Config>;
/** Register the tool and the optional web routes; an `enabled: false` config mounts nothing. */
export declare function apply(ctx: Context, config: Config): void;
