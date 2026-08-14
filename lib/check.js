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
import { createUserMessage } from '@deepseek-ai/dsh-llm/message';
import { ReasoningEffortId } from '@deepseek-ai/dsh-llm';
const MAX_DETAIL_CHARS = 300;
const MAX_REPLY_PREVIEW_CHARS = 60;
/** Canonical "no thinking" effort id shared by the shipped adapters. */
const OFF_REASONING_EFFORT = ReasoningEffortId('off');
/** Render a thrown value or message as a bounded one-line detail. */
function detailOf(value) {
    const message = value instanceof Error ? value.message : String(value);
    return message.length <= MAX_DETAIL_CHARS ? message : `${message.slice(0, MAX_DETAIL_CHARS - 1)}…`;
}
/** Read a stable harness code off a thrown value when it carries one. */
function codeOf(value) {
    const code = value?.code;
    return typeof code === 'string' && code.length > 0 ? code : undefined;
}
/** One-line reply preview for a successful probe. */
function replyDetail(reply) {
    const trimmed = reply.trim();
    const preview = trimmed.length === 0 ? '(empty reply)' : JSON.stringify(trimmed.slice(0, MAX_REPLY_PREVIEW_CHARS));
    return `reply: ${preview}`;
}
/** Fold a list of entries into per-status counts. */
export function summarize(entries) {
    const summary = {
        total: entries.length,
        ok: 0,
        error: 0,
        timeout: 0,
        invalid: 0,
        cancelled: 0,
    };
    for (const entry of entries)
        summary[entry.status] += 1;
    return summary;
}
/** Terminal-finish outcome handling shared by the success and failure paths. */
function finishEntry(base, finish, state) {
    const latencyMs = Date.now() - state.started;
    const reason = finish.reason;
    if (reason.kind === 'stop' || reason.kind === 'tool-calls' || reason.kind === 'max-tokens') {
        return {
            ...base,
            status: 'ok',
            detail: replyDetail(state.reply),
            latencyMs,
            ...state.usage === undefined ? {} : { usage: state.usage },
        };
    }
    if (reason.kind === 'aborted') {
        return {
            ...base,
            status: state.cancelled ? 'cancelled' : state.timedOut ? 'timeout' : 'cancelled',
            code: reason.failure.code,
            detail: detailOf(reason.failure.message),
            latencyMs,
        };
    }
    return {
        ...base,
        status: 'error',
        code: reason.failure.code,
        detail: detailOf(reason.failure.message),
        latencyMs,
    };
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
export async function probeModel(ctx, candidate, options, execSignal) {
    const started = Date.now();
    const base = {
        provider: candidate.provider,
        providerName: candidate.providerName,
        model: candidate.model,
        modelName: candidate.modelName,
    };
    let info;
    try {
        info = await ctx.llm.resolveModelInfo(candidate.provider, candidate.model, execSignal);
    }
    catch (error) {
        return {
            ...base,
            status: 'invalid',
            code: codeOf(error) ?? 'UNKNOWN_MODEL',
            detail: detailOf(error),
            latencyMs: Date.now() - started,
        };
    }
    // Probe with thinking disabled when the model offers it: the tiny output cap
    // must produce visible text, and reasoning tokens would otherwise consume it.
    // Models without reasoning metadata (hand-declared gateway routes) skip the
    // field and keep the provider default.
    const reasoningEffort = info.reasoning?.efforts.some(effort => effort.id === OFF_REASONING_EFFORT)
        ? OFF_REASONING_EFFORT
        : undefined;
    const controller = new AbortController();
    let cancelled = false;
    let timedOut = false;
    const onExecAbort = () => {
        cancelled = true;
        controller.abort();
    };
    if (execSignal !== undefined) {
        if (execSignal.aborted) {
            return { ...base, status: 'cancelled', detail: 'cancelled before the probe started', latencyMs: Date.now() - started };
        }
        execSignal.addEventListener('abort', onExecAbort, { once: true });
    }
    const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
    }, options.timeoutMs);
    let usage;
    let reply = '';
    try {
        const message = createUserMessage({
            content: [{ type: 'text', text: options.prompt }],
            source: { kind: 'user' },
        });
        for await (const chunk of ctx.llm.stream({
            provider: candidate.provider,
            model: candidate.model,
            messages: [message],
            maxTokens: options.maxTokens,
            signal: controller.signal,
            ...reasoningEffort === undefined ? {} : { reasoningEffort },
        })) {
            if (chunk.type === 'usage') {
                usage = { inputTokens: chunk.usage.inputTokens, outputTokens: chunk.usage.outputTokens };
            }
            else if (chunk.type === 'text-delta') {
                reply += chunk.text;
            }
            else if (chunk.type === 'finish') {
                return finishEntry(base, chunk, { usage, reply, started, cancelled, timedOut });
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
        };
    }
    catch (error) {
        // Middleware and consumer failures remain thrown by `llm/stream`; classify
        // them so one broken wrapper cannot abort the whole check run.
        return {
            ...base,
            status: 'error',
            code: codeOf(error) ?? 'INTERNAL',
            detail: detailOf(error),
            latencyMs: Date.now() - started,
        };
    }
    finally {
        clearTimeout(timer);
        execSignal?.removeEventListener('abort', onExecAbort);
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
export async function enumerateCandidates(ctx, filter) {
    const notes = [];
    const candidates = [];
    const providers = ctx.llm.listProviders();
    const providerFilter = filter.providers ?? [];
    const modelFilter = filter.models ?? [];
    const missing = providerFilter.filter(id => !providers.some(provider => provider.id === id));
    if (missing.length > 0)
        notes.push(`requested provider(s) not registered: ${missing.join(', ')}`);
    for (const provider of providers) {
        if (providerFilter.length > 0 && !providerFilter.includes(provider.id))
            continue;
        let models;
        try {
            models = await ctx.llm.listModels(provider.id);
        }
        catch (error) {
            notes.push(`provider "${provider.id}" could not list models: ${detailOf(error)}`);
            continue;
        }
        if (models.length === 0) {
            notes.push(`provider "${provider.id}" advertises no models — nothing to probe`);
            continue;
        }
        for (const model of models) {
            if (modelFilter.length > 0 && !modelFilter.includes(model.id))
                continue;
            candidates.push({
                provider: provider.id,
                providerName: provider.name,
                model: model.id,
                modelName: model.name,
            });
        }
    }
    if (candidates.length === 0 && notes.length === 0) {
        notes.push('no registered provider advertises any model');
    }
    return { candidates, notes };
}
/**
 * Run a bounded number of probes concurrently.
 * @param items - work items, probed in order of completion.
 * @param limit - maximum concurrent in-flight probes.
 * @param fn - one probe.
 * @returns results in input order.
 */
export async function mapLimit(items, limit, fn) {
    const results = new Array(items.length);
    let next = 0;
    const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
        while (true) {
            const index = next++;
            if (index >= items.length)
                return;
            results[index] = await fn(items[index], index);
        }
    });
    await Promise.all(workers);
    return results;
}
/**
 * Run one full check: enumerate candidates, probe each with bounded
 * concurrency, and summarize.
 * @param ctx - context with the `llm` service mounted.
 * @param options - probe knobs, filters, and concurrency.
 * @param signal - optional caller cancellation forwarded to every probe.
 * @returns the canonical result.
 */
export async function runModelCheck(ctx, options, signal) {
    const { candidates, notes } = await enumerateCandidates(ctx, {
        providers: options.providers,
        models: options.models,
    });
    const entries = await mapLimit(candidates, options.concurrency, candidate => probeModel(ctx, candidate, options, signal));
    return {
        checkedAt: new Date().toISOString(),
        summary: summarize(entries),
        entries,
        notes,
    };
}
//# sourceMappingURL=check.js.map