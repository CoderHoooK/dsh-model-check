import z from "@deepseek-ai/schemastery";
import { defineTool } from "@deepseek-ai/dsh-tools";
import { createUserMessage } from "@deepseek-ai/dsh-llm/message";
import { ReasoningEffortId } from "@deepseek-ai/dsh-llm";
//#region lib/types/check.js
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
const MAX_DETAIL_CHARS = 300;
const MAX_REPLY_PREVIEW_CHARS = 60;
/** Canonical "no thinking" effort id shared by the shipped adapters. */
const OFF_REASONING_EFFORT = ReasoningEffortId("off");
/** Render a thrown value or message as a bounded one-line detail. */
function detailOf(value) {
	const message = value instanceof Error ? value.message : String(value);
	return message.length <= MAX_DETAIL_CHARS ? message : `${message.slice(0, MAX_DETAIL_CHARS - 1)}…`;
}
/** Read a stable harness code off a thrown value when it carries one. */
function codeOf(value) {
	const code = value?.code;
	return typeof code === "string" && code.length > 0 ? code : void 0;
}
/** One-line reply preview for a successful probe. */
function replyDetail(reply) {
	const trimmed = reply.trim();
	return `reply: ${trimmed.length === 0 ? "(empty reply)" : JSON.stringify(trimmed.slice(0, MAX_REPLY_PREVIEW_CHARS))}`;
}
/** Fold a list of entries into per-status counts. */
function summarize(entries) {
	const summary = {
		total: entries.length,
		ok: 0,
		error: 0,
		timeout: 0,
		invalid: 0,
		cancelled: 0
	};
	for (const entry of entries) summary[entry.status] += 1;
	return summary;
}
/** Terminal-finish outcome handling shared by the success and failure paths. */
function finishEntry(base, finish, state) {
	const latencyMs = Date.now() - state.started;
	const reason = finish.reason;
	if (reason.kind === "stop" || reason.kind === "tool-calls" || reason.kind === "max-tokens") return {
		...base,
		status: "ok",
		detail: replyDetail(state.reply),
		latencyMs,
		...state.usage === void 0 ? {} : { usage: state.usage }
	};
	if (reason.kind === "aborted") return {
		...base,
		status: state.cancelled ? "cancelled" : state.timedOut ? "timeout" : "cancelled",
		code: reason.failure.code,
		detail: detailOf(reason.failure.message),
		latencyMs
	};
	return {
		...base,
		status: "error",
		code: reason.failure.code,
		detail: detailOf(reason.failure.message),
		latencyMs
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
async function probeModel(ctx, candidate, options, execSignal) {
	const started = Date.now();
	const base = {
		provider: candidate.provider,
		providerName: candidate.providerName,
		model: candidate.model,
		modelName: candidate.modelName
	};
	let info;
	try {
		info = await ctx.llm.resolveModelInfo(candidate.provider, candidate.model, execSignal);
	} catch (error) {
		return {
			...base,
			status: "invalid",
			code: codeOf(error) ?? "UNKNOWN_MODEL",
			detail: detailOf(error),
			latencyMs: Date.now() - started
		};
	}
	const reasoningEffort = info.reasoning?.efforts.some((effort) => effort.id === OFF_REASONING_EFFORT) ? OFF_REASONING_EFFORT : void 0;
	const controller = new AbortController();
	let cancelled = false;
	let timedOut = false;
	const onExecAbort = () => {
		cancelled = true;
		controller.abort();
	};
	if (execSignal !== void 0) {
		if (execSignal.aborted) return {
			...base,
			status: "cancelled",
			detail: "cancelled before the probe started",
			latencyMs: Date.now() - started
		};
		execSignal.addEventListener("abort", onExecAbort, { once: true });
	}
	const timer = setTimeout(() => {
		timedOut = true;
		controller.abort();
	}, options.timeoutMs);
	let usage;
	let reply = "";
	try {
		const message = createUserMessage({
			content: [{
				type: "text",
				text: options.prompt
			}],
			source: { kind: "user" }
		});
		for await (const chunk of ctx.llm.stream({
			provider: candidate.provider,
			model: candidate.model,
			messages: [message],
			maxTokens: options.maxTokens,
			signal: controller.signal,
			...reasoningEffort === void 0 ? {} : { reasoningEffort }
		})) if (chunk.type === "usage") usage = {
			inputTokens: chunk.usage.inputTokens,
			outputTokens: chunk.usage.outputTokens
		};
		else if (chunk.type === "text-delta") reply += chunk.text;
		else if (chunk.type === "finish") return finishEntry(base, chunk, {
			usage,
			reply,
			started,
			cancelled,
			timedOut
		});
		return {
			...base,
			status: "ok",
			detail: replyDetail(reply),
			latencyMs: Date.now() - started,
			...usage === void 0 ? {} : { usage }
		};
	} catch (error) {
		return {
			...base,
			status: "error",
			code: codeOf(error) ?? "INTERNAL",
			detail: detailOf(error),
			latencyMs: Date.now() - started
		};
	} finally {
		clearTimeout(timer);
		execSignal?.removeEventListener("abort", onExecAbort);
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
async function enumerateCandidates(ctx, filter) {
	const notes = [];
	const candidates = [];
	const providers = ctx.llm.listProviders();
	const providerFilter = filter.providers ?? [];
	const modelFilter = filter.models ?? [];
	const missing = providerFilter.filter((id) => !providers.some((provider) => provider.id === id));
	if (missing.length > 0) notes.push(`requested provider(s) not registered: ${missing.join(", ")}`);
	for (const provider of providers) {
		if (providerFilter.length > 0 && !providerFilter.includes(provider.id)) continue;
		let models;
		try {
			models = await ctx.llm.listModels(provider.id);
		} catch (error) {
			notes.push(`provider "${provider.id}" could not list models: ${detailOf(error)}`);
			continue;
		}
		if (models.length === 0) {
			notes.push(`provider "${provider.id}" advertises no models — nothing to probe`);
			continue;
		}
		for (const model of models) {
			if (modelFilter.length > 0 && !modelFilter.includes(model.id)) continue;
			candidates.push({
				provider: provider.id,
				providerName: provider.name,
				model: model.id,
				modelName: model.name
			});
		}
	}
	if (candidates.length === 0 && notes.length === 0) notes.push("no registered provider advertises any model");
	return {
		candidates,
		notes
	};
}
/**
* Run a bounded number of probes concurrently.
* @param items - work items, probed in order of completion.
* @param limit - maximum concurrent in-flight probes.
* @param fn - one probe.
* @returns results in input order.
*/
async function mapLimit(items, limit, fn) {
	const results = new Array(items.length);
	let next = 0;
	const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
		while (true) {
			const index = next++;
			if (index >= items.length) return;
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
async function runModelCheck(ctx, options, signal) {
	const { candidates, notes } = await enumerateCandidates(ctx, {
		providers: options.providers,
		models: options.models
	});
	const entries = await mapLimit(candidates, options.concurrency, (candidate) => probeModel(ctx, candidate, options, signal));
	return {
		checkedAt: (/* @__PURE__ */ new Date()).toISOString(),
		summary: summarize(entries),
		entries,
		notes
	};
}
//#endregion
//#region lib/types/render.js
/**
* Pure model-facing projection of a check result: one deterministic markdown
* table plus a summary line and orientation notes.
* @module dsh-model-check/src/render
*/
/** Short user-facing label per canonical status. */
const STATUS_LABEL = {
	ok: "usable",
	error: "error",
	timeout: "timeout",
	invalid: "invalid",
	cancelled: "cancelled"
};
/** Escape markdown-table metacharacters so arbitrary model ids stay one cell. */
function cell(value) {
	return value.replaceAll("|", "\\|").replaceAll("\r", " ").replaceAll("\n", " ");
}
/**
* Render a check result as stable, compact markdown.
* @param result - the canonical check result.
* @returns the model-facing text.
*/
function renderModelCheck(result) {
	const { summary } = result;
	const lines = [
		`# Model check (${result.checkedAt})`,
		"",
		`Summary: ${summary.total} checked, ${summary.ok} usable, ${summary.error} error, ${summary.timeout} timeout, ${summary.invalid} invalid, ${summary.cancelled} cancelled.`,
		""
	];
	if (result.entries.length === 0) lines.push("No configured models to probe.");
	else {
		lines.push("| Provider | Model | Status | Code | Detail | Latency |");
		lines.push("|---|---|---|---|---|---|");
		for (const entry of result.entries) {
			const usage = entry.usage === void 0 ? "" : ` · ${entry.usage.outputTokens} out / ${entry.usage.inputTokens} in tokens`;
			lines.push(`| ${cell(entry.provider)} | ${cell(entry.model)} | ${STATUS_LABEL[entry.status]} | ${cell(entry.code ?? "")} | ${cell(entry.detail)}${usage} | ${entry.latencyMs}ms |`);
		}
	}
	if (result.notes.length > 0) {
		lines.push("", "Notes:");
		for (const note of result.notes) lines.push(`- ${note}`);
	}
	return lines.join("\n");
}
//#endregion
//#region lib/types/tool.js
/**
* The `check_models` tool: probe every configured model through `ctx.llm` and
* report which are usable. All registrations are effects of the calling fiber.
* @module dsh-model-check/src/tool
*/
/** Validate bounds the parameter schema DSL cannot express. */
function assertInteger(name, value, min) {
	if (!Number.isInteger(value) || value < min) throw new Error(`${name} must be an integer of at least ${min}`);
}
/**
* Register the `check_models` tool and its system-prompt guidance.
* @param ctx - the plugin context; registrations are effects scoped to it.
* @param options - resolved tool options.
*/
function applyCheckModelsTool(ctx, options) {
	ctx.systemPrompt.section({
		name: "tool:check-models",
		order: 100,
		text: "Use the check_models tool when the user asks which configured models are usable, which model failed and why, or to verify provider credentials or endpoints: it probes each advertised model with one tiny completion and reports status, failure code, and latency per model."
	});
	ctx.tools.register(defineTool({
		name: "check_models",
		description: "Probe every model configured for the registered provider routes (or a filtered subset) with a tiny completion and report which are usable. Use when the user asks whether their configured models work, why a model fails, or to verify provider credentials or endpoints. Each probe is a real billed model request with a tiny output cap, so prefer checking only the models in question.",
		parameters: {
			providers: {
				type: "array",
				items: { type: "string" },
				description: "Provider route ids to check; empty means every registered provider."
			},
			models: {
				type: "array",
				items: { type: "string" },
				description: "Exact model ids to check; empty means every advertised model of the selected providers."
			},
			max_tokens: {
				type: "integer",
				description: `Probe output cap in tokens (default ${options.maxTokens}).`
			},
			timeout_ms: {
				type: "integer",
				description: `Per-model timeout in milliseconds (default ${options.timeoutMs}).`
			}
		},
		output: {
			schema: {
				type: "object",
				additionalProperties: false,
				properties: {
					checkedAt: {
						type: "string",
						required: true
					},
					summary: {
						type: "object",
						required: true,
						additionalProperties: false,
						properties: {
							total: {
								type: "integer",
								required: true
							},
							ok: {
								type: "integer",
								required: true
							},
							error: {
								type: "integer",
								required: true
							},
							timeout: {
								type: "integer",
								required: true
							},
							invalid: {
								type: "integer",
								required: true
							},
							cancelled: {
								type: "integer",
								required: true
							}
						}
					},
					entries: {
						type: "array",
						required: true,
						items: {
							type: "object",
							additionalProperties: false,
							properties: {
								provider: {
									type: "string",
									required: true
								},
								providerName: {
									type: "string",
									required: true
								},
								model: {
									type: "string",
									required: true
								},
								modelName: {
									type: "string",
									required: true
								},
								status: {
									type: "string",
									required: true
								},
								code: { type: "string" },
								detail: {
									type: "string",
									required: true
								},
								latencyMs: {
									type: "integer",
									required: true
								},
								usage: {
									type: "object",
									additionalProperties: false,
									properties: {
										inputTokens: {
											type: "integer",
											required: true
										},
										outputTokens: {
											type: "integer",
											required: true
										}
									}
								}
							}
						}
					},
					notes: {
						type: "array",
						required: true,
						items: { type: "string" }
					}
				}
			},
			render: (_args, value) => [{
				type: "text",
				text: renderModelCheck(value)
			}]
		},
		async execute(args, exec) {
			const maxTokens = args.max_tokens ?? options.maxTokens;
			const timeoutMs = args.timeout_ms ?? options.timeoutMs;
			assertInteger("max_tokens", maxTokens, 1);
			assertInteger("timeout_ms", timeoutMs, 1e3);
			return runModelCheck(ctx, {
				maxTokens,
				prompt: options.prompt,
				timeoutMs,
				concurrency: options.concurrency,
				providers: args.providers ?? options.providers,
				models: args.models ?? options.models
			}, exec.signal);
		},
		presentCall(args) {
			const providers = args.providers;
			return {
				card: "generic",
				title: `Check configured models${providers !== void 0 && providers.length > 0 ? ` (${providers.join(", ")})` : ""}`
			};
		}
	}));
}
//#endregion
//#region lib/types/http.js
/**
* Host HTTP surface for the browser panel: a catalog endpoint (GET) and a
* check-run endpoint (POST), registered on the optional `webServer` service.
* Both routes are loopback-only by composition (the shipped webserver binds
* 127.0.0.1), carry `Cache-Control: no-store`, and validate every request
* body before touching the check engine.
* @module dsh-model-check/src/http
*/
/** GET: the registered providers with their advertised models. */
const STATUS_PATH = "/model-check/status";
/** POST: run a probe batch over a filtered model set. */
const RUN_PATH = "/model-check/run";
/** Hard cap on the run-request body so a hostile client cannot buffer unbounded input. */
const MAX_BODY_BYTES = 64 * 1024;
function messageOf(error) {
	return error instanceof Error ? error.message : String(error);
}
/** Send one JSON response with an explicit no-store cache policy. */
function sendJson(res, status, value) {
	const body = JSON.stringify(value);
	res.writeHead(status, {
		"Content-Type": "application/json; charset=utf-8",
		"Cache-Control": "no-store"
	});
	res.end(body);
}
/** Read and parse a size-capped JSON request body. */
async function readJsonBody(req) {
	const chunks = [];
	let total = 0;
	for await (const chunk of req) {
		total += chunk.length;
		if (total > MAX_BODY_BYTES) throw new Error(`request body exceeds ${MAX_BODY_BYTES} bytes`);
		chunks.push(chunk);
	}
	return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
function stringArray(value, name) {
	if (value === void 0) return void 0;
	if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) throw new Error(`${name} must be an array of strings`);
	return value;
}
function integerIn(value, name, min, max) {
	if (value === void 0) return void 0;
	if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) throw new Error(`${name} must be an integer from ${min} through ${max}`);
	return value;
}
/** Validate a run request, returning a canonical value or a 400 message. */
function parseRunRequest(body) {
	if (typeof body !== "object" || body === null || Array.isArray(body)) throw new Error("body must be a JSON object");
	const raw = body;
	return {
		providers: stringArray(raw.providers, "providers"),
		models: stringArray(raw.models, "models"),
		maxTokens: integerIn(raw.maxTokens, "maxTokens", 1, 4096),
		timeoutMs: integerIn(raw.timeoutMs, "timeoutMs", 1e3, 12e4)
	};
}
/** Build the live catalog: registered providers with their advertised models. */
async function buildCatalog(ctx) {
	const notes = [];
	const providers = ctx.llm.listProviders().map((provider) => ({
		id: provider.id,
		name: provider.name,
		models: []
	}));
	for (const provider of providers) {
		try {
			provider.models = (await ctx.llm.listModels(provider.id)).map((model) => ({
				id: model.id,
				name: model.name
			}));
		} catch (error) {
			notes.push(`provider "${provider.id}" could not list models: ${messageOf(error)}`);
		}
		if (provider.models.length === 0) notes.push(`provider "${provider.id}" advertises no models — nothing to probe`);
	}
	return {
		providers,
		notes
	};
}
async function handleStatus(ctx, _req, res) {
	try {
		sendJson(res, 200, await buildCatalog(ctx));
	} catch (error) {
		sendJson(res, 500, { error: { message: messageOf(error) } });
	}
}
async function handleRun(ctx, options, req, res) {
	if (req.method !== "POST") {
		sendJson(res, 405, { error: { message: `method ${req.method ?? "(none)"} not allowed; use POST` } });
		return;
	}
	let request;
	try {
		request = parseRunRequest(await readJsonBody(req));
	} catch (error) {
		sendJson(res, 400, { error: { message: messageOf(error) } });
		return;
	}
	const controller = new AbortController();
	const onClose = () => controller.abort();
	req.on("close", onClose);
	try {
		const result = await runModelCheck(ctx, {
			maxTokens: request.maxTokens ?? options.maxTokens,
			prompt: options.prompt,
			timeoutMs: request.timeoutMs ?? options.timeoutMs,
			concurrency: options.concurrency,
			providers: request.providers,
			models: request.models
		}, controller.signal);
		if (controller.signal.aborted) return;
		sendJson(res, 200, result);
	} catch (error) {
		if (controller.signal.aborted) return;
		sendJson(res, 500, { error: { message: messageOf(error) } });
	} finally {
		req.off("close", onClose);
	}
}
/**
* Register the two HTTP routes when the `webServer` service is composed.
* Without a web surface the plugin keeps working as a tool only.
* @param ctx - the plugin context (may acquire `webServer` later).
* @param options - resolved plugin knobs for the run endpoint.
*/
function applyModelCheckHttp(ctx, options) {
	ctx.inject(["webServer"], (httpCtx) => {
		httpCtx.effect(() => {
			const disposers = [httpCtx.webServer.register({
				kind: "exact",
				path: STATUS_PATH,
				handler: (req, res) => handleStatus(ctx, req, res)
			}), httpCtx.webServer.register({
				kind: "exact",
				path: RUN_PATH,
				handler: (req, res) => handleRun(ctx, options, req, res)
			})];
			return () => {
				for (const disposer of disposers) disposer();
			};
		}, "model-check: web routes");
	});
}
//#endregion
//#region lib/types/index.js
/**
* Probe every model configured for the registered provider routes with a tiny
* completion and report which are usable — as the `check_models` tool and,
* when a web surface is composed, as the HTTP routes behind the browser
* panel (see `src/client`).
* @module dsh-model-check
*/
/** Cordis plugin name used by loader diagnostics. */
const name = "model-check";
/** Services required to enumerate providers and register the tool. */
const inject = [
	"tools",
	"llm",
	"systemPrompt"
];
const Config = z.object({
	enabled: z.boolean().default(true),
	maxTokens: z.number().step(1).min(1).max(4096).default(64),
	prompt: z.string().default("Reply with exactly the single word: ok"),
	timeoutMs: z.number().step(1).min(1e3).max(12e4).default(3e4),
	concurrency: z.number().step(1).min(1).max(8).default(3),
	providers: z.array(z.string()).default([]),
	models: z.array(z.string()).default([])
});
/** Register the tool and the optional web routes; an `enabled: false` config mounts nothing. */
function apply(ctx, config) {
	const resolved = config;
	if (!resolved.enabled) return;
	applyCheckModelsTool(ctx, {
		maxTokens: resolved.maxTokens,
		prompt: resolved.prompt,
		timeoutMs: resolved.timeoutMs,
		concurrency: resolved.concurrency,
		providers: resolved.providers,
		models: resolved.models
	});
	applyModelCheckHttp(ctx, {
		maxTokens: resolved.maxTokens,
		prompt: resolved.prompt,
		timeoutMs: resolved.timeoutMs,
		concurrency: resolved.concurrency
	});
}
//#endregion
export { Config, apply, inject, name };
