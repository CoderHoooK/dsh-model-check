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
import type { Context } from '@deepseek-ai/cordis';
import type { ModelCheckEntry, ModelCheckResult, ModelCheckSummary } from './wire.js';
export type { ModelCheckEntry, ModelCheckResult, ModelCheckStatus, ModelCheckSummary } from './wire.js';
/** Probe knobs, resolved from plugin config. */
export interface ModelCheckOptions {
    /** Probe output cap in tokens. */
    maxTokens: number;
    /** Probe prompt text. */
    prompt: string;
    /** Per-model timeout in milliseconds. */
    timeoutMs: number;
}
/** One provider/model pair to probe. */
export interface ModelCandidate {
    provider: string;
    providerName: string;
    model: string;
    modelName: string;
}
/** Filter for {@link enumerateCandidates}; an empty list means "no filter". */
export interface CandidateFilter {
    providers?: readonly string[];
    models?: readonly string[];
}
/** Fold a list of entries into per-status counts. */
export declare function summarize(entries: readonly ModelCheckEntry[]): ModelCheckSummary;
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
export declare function probeModel(ctx: Context, candidate: ModelCandidate, options: ModelCheckOptions, execSignal?: AbortSignal): Promise<ModelCheckEntry>;
/**
 * Enumerate the provider/model pairs to probe: registered providers filtered
 * by `filter.providers`, each listing models filtered by `filter.models`.
 * Providers that cannot list models or advertise none become notes, never
 * probe rows.
 * @param ctx - context with the `llm` service mounted.
 * @param filter - provider/model id filters; empty means "no filter".
 * @returns probe candidates plus orientation notes.
 */
export declare function enumerateCandidates(ctx: Context, filter: CandidateFilter): Promise<{
    candidates: ModelCandidate[];
    notes: string[];
}>;
/**
 * Run a bounded number of probes concurrently.
 * @param items - work items, probed in order of completion.
 * @param limit - maximum concurrent in-flight probes.
 * @param fn - one probe.
 * @returns results in input order.
 */
export declare function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]>;
/** Full check-run options: probe knobs plus filters and concurrency. */
export interface RunModelCheckOptions extends ModelCheckOptions {
    /** Maximum concurrent probes. */
    concurrency: number;
    /** Provider route filter; empty means every registered provider. */
    providers?: readonly string[];
    /** Model id filter; empty means every advertised model. */
    models?: readonly string[];
}
/**
 * Run one full check: enumerate candidates, probe each with bounded
 * concurrency, and summarize.
 * @param ctx - context with the `llm` service mounted.
 * @param options - probe knobs, filters, and concurrency.
 * @param signal - optional caller cancellation forwarded to every probe.
 * @returns the canonical result.
 */
export declare function runModelCheck(ctx: Context, options: RunModelCheckOptions, signal?: AbortSignal): Promise<ModelCheckResult>;
