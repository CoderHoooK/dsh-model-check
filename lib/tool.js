/**
 * The `check_models` tool: probe every configured model through `ctx.llm` and
 * report which are usable. All registrations are effects of the calling fiber.
 * @module dsh-model-check/src/tool
 */
import { defineTool } from '@deepseek-ai/dsh-tools';
import { runModelCheck } from './check.js';
import { renderModelCheck } from './render.js';
/** Validate bounds the parameter schema DSL cannot express. */
function assertInteger(name, value, min) {
    if (!Number.isInteger(value) || value < min)
        throw new Error(`${name} must be an integer of at least ${min}`);
}
/**
 * Register the `check_models` tool and its system-prompt guidance.
 * @param ctx - the plugin context; registrations are effects scoped to it.
 * @param options - resolved tool options.
 */
export function applyCheckModelsTool(ctx, options) {
    ctx.systemPrompt.section({
        name: 'tool:check-models',
        order: 100,
        text: 'Use the check_models tool when the user asks which configured models are usable, '
            + 'which model failed and why, or to verify provider credentials or endpoints: it probes '
            + 'each advertised model with one tiny completion and reports status, failure code, and '
            + 'latency per model.',
    });
    ctx.tools.register(defineTool({
        name: 'check_models',
        description: 'Probe every model configured for the registered provider routes (or a filtered subset) '
            + 'with a tiny completion and report which are usable. Use when the user asks whether their configured '
            + 'models work, why a model fails, or to verify provider credentials or endpoints. Each probe is a real '
            + 'billed model request with a tiny output cap, so prefer checking only the models in question.',
        parameters: {
            providers: {
                type: 'array',
                items: { type: 'string' },
                description: 'Provider route ids to check; empty means every registered provider.',
            },
            models: {
                type: 'array',
                items: { type: 'string' },
                description: 'Exact model ids to check; empty means every advertised model of the selected providers.',
            },
            max_tokens: {
                type: 'integer',
                description: `Probe output cap in tokens (default ${options.maxTokens}).`,
            },
            timeout_ms: {
                type: 'integer',
                description: `Per-model timeout in milliseconds (default ${options.timeoutMs}).`,
            },
        },
        output: {
            schema: {
                type: 'object',
                additionalProperties: false,
                properties: {
                    checkedAt: { type: 'string', required: true },
                    summary: {
                        type: 'object',
                        required: true,
                        additionalProperties: false,
                        properties: {
                            total: { type: 'integer', required: true },
                            ok: { type: 'integer', required: true },
                            error: { type: 'integer', required: true },
                            timeout: { type: 'integer', required: true },
                            invalid: { type: 'integer', required: true },
                            cancelled: { type: 'integer', required: true },
                        },
                    },
                    entries: {
                        type: 'array',
                        required: true,
                        items: {
                            type: 'object',
                            additionalProperties: false,
                            properties: {
                                provider: { type: 'string', required: true },
                                providerName: { type: 'string', required: true },
                                model: { type: 'string', required: true },
                                modelName: { type: 'string', required: true },
                                status: { type: 'string', required: true },
                                code: { type: 'string' },
                                detail: { type: 'string', required: true },
                                latencyMs: { type: 'integer', required: true },
                                usage: {
                                    type: 'object',
                                    additionalProperties: false,
                                    properties: {
                                        inputTokens: { type: 'integer', required: true },
                                        outputTokens: { type: 'integer', required: true },
                                    },
                                },
                            },
                        },
                    },
                    notes: { type: 'array', required: true, items: { type: 'string' } },
                },
            },
            render: (_args, value) => [{ type: 'text', text: renderModelCheck(value) }],
        },
        async execute(args, exec) {
            const maxTokens = args.max_tokens ?? options.maxTokens;
            const timeoutMs = args.timeout_ms ?? options.timeoutMs;
            assertInteger('max_tokens', maxTokens, 1);
            assertInteger('timeout_ms', timeoutMs, 1000);
            return runModelCheck(ctx, {
                maxTokens,
                prompt: options.prompt,
                timeoutMs,
                concurrency: options.concurrency,
                providers: args.providers ?? options.providers,
                models: args.models ?? options.models,
            }, exec.signal);
        },
        presentCall(args) {
            const providers = args.providers;
            const target = providers !== undefined && providers.length > 0 ? ` (${providers.join(', ')})` : '';
            return { card: 'generic', title: `Check configured models${target}` };
        },
    }));
}
//# sourceMappingURL=tool.js.map