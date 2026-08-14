window.__ModuleLoader__.load({
	id: "dsh-model-check",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let react = require("react");
		let _deepseek_ai_dsh_client_ui_primitives = require("@deepseek-ai/dsh-client-ui-primitives");
		let react_jsx_runtime = require("react/jsx-runtime");
		//#region src/client/http.ts
		/** GET catalog endpoint (see src/http.ts on the host). */
		const STATUS_PATH = "/model-check/status";
		/** POST run endpoint (see src/http.ts on the host). */
		const RUN_PATH = "/model-check/run";
		function messageOf$1(error) {
			return error instanceof Error ? error.message : String(error);
		}
		/** Parse the JSON body of a fetch response, or throw a readable error. */
		async function parseJsonResponse(response) {
			let body;
			try {
				body = await response.json();
			} catch (error) {
				throw new Error(`model-check: host returned non-JSON (HTTP ${response.status}): ${messageOf$1(error)}`);
			}
			if (!response.ok) {
				const detail = typeof body === "object" && body !== null && typeof body.error?.message === "string" ? body.error.message : `HTTP ${response.status}`;
				throw new Error(`model-check: ${detail}`);
			}
			return body;
		}
		function isRecord(value) {
			return typeof value === "object" && value !== null && !Array.isArray(value);
		}
		/** Validate one catalog payload; a malformed reply is a hard error. */
		function validateCatalog(value) {
			if (!isRecord(value) || !Array.isArray(value.providers)) throw new Error("model-check: catalog reply is not a { providers: [...] } object");
			return {
				providers: value.providers.map((provider) => {
					if (!isRecord(provider) || typeof provider.id !== "string" || typeof provider.name !== "string" || !Array.isArray(provider.models)) throw new Error("model-check: catalog provider entry is malformed");
					const models = provider.models.map((model) => {
						if (!isRecord(model) || typeof model.id !== "string" || typeof model.name !== "string") throw new Error("model-check: catalog model entry is malformed");
						return {
							id: model.id,
							name: model.name
						};
					});
					return {
						id: provider.id,
						name: provider.name,
						models
					};
				}),
				notes: Array.isArray(value.notes) ? value.notes.filter((note) => typeof note === "string") : []
			};
		}
		/** Validate one check-result payload; a malformed reply is a hard error. */
		function validateResult(value) {
			if (!isRecord(value) || typeof value.checkedAt !== "string" || !isRecord(value.summary) || !Array.isArray(value.entries)) throw new Error("model-check: run reply is not a { checkedAt, summary, entries } object");
			const entries = value.entries.map((entry) => {
				if (!isRecord(entry) || typeof entry.provider !== "string" || typeof entry.model !== "string" || typeof entry.status !== "string" || typeof entry.detail !== "string" || typeof entry.latencyMs !== "number") throw new Error("model-check: run reply entry is malformed");
				return {
					provider: entry.provider,
					providerName: typeof entry.providerName === "string" ? entry.providerName : entry.provider,
					model: entry.model,
					modelName: typeof entry.modelName === "string" ? entry.modelName : entry.model,
					status: entry.status,
					...typeof entry.code === "string" ? { code: entry.code } : {},
					detail: entry.detail,
					latencyMs: entry.latencyMs,
					...isRecord(entry.usage) && typeof entry.usage.inputTokens === "number" && typeof entry.usage.outputTokens === "number" ? { usage: {
						inputTokens: entry.usage.inputTokens,
						outputTokens: entry.usage.outputTokens
					} } : {}
				};
			});
			return {
				checkedAt: value.checkedAt,
				summary: {
					total: typeof value.summary.total === "number" ? value.summary.total : entries.length,
					ok: typeof value.summary.ok === "number" ? value.summary.ok : 0,
					error: typeof value.summary.error === "number" ? value.summary.error : 0,
					timeout: typeof value.summary.timeout === "number" ? value.summary.timeout : 0,
					invalid: typeof value.summary.invalid === "number" ? value.summary.invalid : 0,
					cancelled: typeof value.summary.cancelled === "number" ? value.summary.cancelled : 0
				},
				entries,
				notes: Array.isArray(value.notes) ? value.notes.filter((note) => typeof note === "string") : []
			};
		}
		/** Fetch the live catalog (registered providers and their advertised models). */
		async function fetchCatalog(signal) {
			return validateCatalog(await parseJsonResponse(await fetch(STATUS_PATH, {
				signal,
				headers: { Accept: "application/json" }
			})));
		}
		/** Run one probe batch over the requested model set. */
		async function runCheck(request, signal) {
			return validateResult(await parseJsonResponse(await fetch(RUN_PATH, {
				method: "POST",
				signal,
				headers: {
					Accept: "application/json",
					"Content-Type": "application/json"
				},
				body: JSON.stringify(request)
			})));
		}
		//#endregion
		//#region \0dsh-css:D:\ds_workspace\dsh-model-check\src\client\ModelCheckPanel.module.css.mjs
		const css = ".lXqX_G_panel{z-index:30;border:1px solid var(--dsw-alias-divider,#80808059);background:var(--dsw-alias-surface-elevated,#fff);width:360px;max-height:min(520px,100vh - 32px);color:var(--dsw-alias-label-primary,#1f1f1f);border-radius:12px;flex-direction:column;font-size:13px;display:flex;position:fixed;bottom:16px;right:16px;overflow:hidden;box-shadow:0 8px 28px #0000003d}.lXqX_G_header{border-bottom:1px solid var(--dsw-alias-divider,#80808059);background:var(--dsw-alias-surface-soft,#80808014);align-items:center;gap:8px;padding:8px 10px;display:flex}.lXqX_G_title{font-weight:600}.lXqX_G_summary{color:var(--dsw-alias-label-tertiary,#707070);align-items:center;gap:4px;margin-left:auto;display:inline-flex}.lXqX_G_headerActions{gap:2px;display:inline-flex}.lXqX_G_iconButton{width:26px;height:26px;color:var(--dsw-alias-label-secondary,#454545);cursor:pointer;background:0 0;border:none;border-radius:6px;justify-content:center;align-items:center;padding:5px;display:inline-flex}.lXqX_G_iconButton:hover{background:var(--dsw-alias-interactive-bg-hover,#8080801f)}.lXqX_G_body{min-height:60px;padding:6px 10px;overflow-y:auto}.lXqX_G_providers{flex-direction:column;gap:8px;margin:0;padding:0;list-style:none;display:flex}.lXqX_G_providerRow{align-items:baseline;gap:6px;margin-bottom:4px;display:flex}.lXqX_G_providerName{font-weight:600}.lXqX_G_providerId{color:var(--dsw-alias-label-tertiary,#707070);font-size:11px}.lXqX_G_models{flex-direction:column;gap:2px;margin:0;padding:0;list-style:none;display:flex}.lXqX_G_modelRow{cursor:pointer;border-radius:6px;align-items:center;gap:8px;padding:3px 6px;display:flex}.lXqX_G_modelRow:hover{background:var(--dsw-alias-interactive-bg-hover,#8080801f)}.lXqX_G_modelName{text-overflow:ellipsis;white-space:nowrap;overflow:hidden}.lXqX_G_modelId{color:var(--dsw-alias-label-tertiary,#707070);text-overflow:ellipsis;white-space:nowrap;max-width:45%;margin-left:auto;font-size:11px;overflow:hidden}.lXqX_G_hint{color:var(--dsw-alias-label-tertiary,#707070);padding:4px 2px}.lXqX_G_error{background:var(--dsw-alias-danger-bg-soft,#dc26261a);color:var(--dsw-alias-danger,#dc2626);word-break:break-word;border-radius:6px;align-items:flex-start;gap:6px;margin:6px 0;padding:6px 8px;display:flex}.lXqX_G_footer{border-top:1px solid var(--dsw-alias-divider,#80808059);gap:8px;padding:8px 10px;display:flex}.lXqX_G_primary,.lXqX_G_secondary{cursor:pointer;border-radius:8px;flex:1;padding:6px 10px;font-size:13px}.lXqX_G_primary{background:var(--dsw-alias-accent,#2563eb);color:#fff;border:none}.lXqX_G_primary:hover:not(:disabled){opacity:.9}.lXqX_G_secondary{border:1px solid var(--dsw-alias-divider,#80808059);color:var(--dsw-alias-label-primary,#1f1f1f);background:0 0}.lXqX_G_secondary:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,#8080801f)}.lXqX_G_primary:disabled,.lXqX_G_secondary:disabled{cursor:default;opacity:.45}.lXqX_G_results{border-top:1px solid var(--dsw-alias-divider,#80808059);max-height:220px;overflow-y:auto}.lXqX_G_resultsHeader{color:var(--dsw-alias-label-tertiary,#707070);padding:6px 10px;font-size:12px}.lXqX_G_table{border-collapse:collapse;width:100%;font-size:12px}.lXqX_G_table th,.lXqX_G_table td{text-align:left;vertical-align:top;border-top:1px solid var(--dsw-alias-divider,#80808040);padding:4px 8px}.lXqX_G_table th{color:var(--dsw-alias-label-tertiary,#707070);font-weight:600}.lXqX_G_modelCell{max-width:130px}.lXqX_G_detailCell{word-break:break-word;max-width:160px}.lXqX_G_latencyCell{white-space:nowrap;color:var(--dsw-alias-label-secondary,#454545)}.lXqX_G_status{white-space:nowrap;border-radius:999px;padding:1px 6px;font-size:11px;display:inline-block}.lXqX_G_statusok{color:#16a34a;background:#16a34a24}.lXqX_G_statuserror{color:#dc2626;background:#dc262624}.lXqX_G_statustimeout{color:#d97706;background:#d9770624}.lXqX_G_statusinvalid,.lXqX_G_statuscancelled{color:#64748b;background:#64748b2e}.lXqX_G_badge{z-index:30;border:1px solid var(--dsw-alias-divider,#80808059);background:var(--dsw-alias-surface-elevated,#fff);color:var(--dsw-alias-label-primary,#1f1f1f);cursor:pointer;border-radius:999px;align-items:center;gap:6px;padding:8px 12px;font-size:13px;display:inline-flex;position:fixed;bottom:16px;right:16px;box-shadow:0 4px 16px #0003}.lXqX_G_badge:hover{background:var(--dsw-alias-interactive-bg-hover,#8080801f)}.lXqX_G_badgeText{text-overflow:ellipsis;white-space:nowrap;max-width:220px;overflow:hidden}";
		const tagId = "dsh-model-check/ModelCheckPanel.module.css";
		if (typeof document !== "undefined" && document.querySelector("style[data-plugin-css=" + JSON.stringify(tagId) + "]") === null) {
			const tag = document.createElement("style");
			tag.dataset.plugin = "dsh-model-check";
			tag.dataset.pluginCss = tagId;
			tag.textContent = css;
			document.head.appendChild(tag);
		}
		var ModelCheckPanel_module_css_default = {
			"error": "lXqX_G_error",
			"statuscancelled": "lXqX_G_statuscancelled",
			"panel": "lXqX_G_panel",
			"providerRow": "lXqX_G_providerRow",
			"iconButton": "lXqX_G_iconButton",
			"table": "lXqX_G_table",
			"badgeText": "lXqX_G_badgeText",
			"hint": "lXqX_G_hint",
			"footer": "lXqX_G_footer",
			"detailCell": "lXqX_G_detailCell",
			"status": "lXqX_G_status",
			"statustimeout": "lXqX_G_statustimeout",
			"statuserror": "lXqX_G_statuserror",
			"latencyCell": "lXqX_G_latencyCell",
			"modelRow": "lXqX_G_modelRow",
			"modelCell": "lXqX_G_modelCell",
			"headerActions": "lXqX_G_headerActions",
			"primary": "lXqX_G_primary",
			"resultsHeader": "lXqX_G_resultsHeader",
			"badge": "lXqX_G_badge",
			"models": "lXqX_G_models",
			"modelId": "lXqX_G_modelId",
			"results": "lXqX_G_results",
			"secondary": "lXqX_G_secondary",
			"summary": "lXqX_G_summary",
			"modelName": "lXqX_G_modelName",
			"statusinvalid": "lXqX_G_statusinvalid",
			"providerName": "lXqX_G_providerName",
			"title": "lXqX_G_title",
			"statusok": "lXqX_G_statusok",
			"body": "lXqX_G_body",
			"header": "lXqX_G_header",
			"providers": "lXqX_G_providers",
			"providerId": "lXqX_G_providerId"
		};
		//#endregion
		//#region src/client/ModelCheckPanel.tsx
		/**
		* The floating model-check panel: a small fixed window over the app frame.
		* Expanded it lists every registered provider's models with checkboxes and a
		* "test all" / "test selected" action pair; minimized it collapses to a badge
		* showing the last summary. Only the panel's own box captures pointer events,
		* so the rest of the page keeps working while a check runs in the host.
		* @module dsh-model-check/client/ModelCheckPanel
		*/
		/** localStorage key remembering the collapsed state across reloads. */
		const MINIMIZED_KEY = "dsh-model-check:minimized";
		const STATUS_LABEL = {
			ok: "可用",
			error: "错误",
			timeout: "超时",
			invalid: "无效",
			cancelled: "已取消"
		};
		function messageOf(error) {
			return error instanceof Error ? error.message : String(error);
		}
		function readMinimized() {
			try {
				return localStorage.getItem(MINIMIZED_KEY) === "1";
			} catch {
				return false;
			}
		}
		function writeMinimized(value) {
			try {
				localStorage.setItem(MINIMIZED_KEY, value ? "1" : "0");
			} catch {}
		}
		/** Status dot + label used in the result rows. */
		function StatusTag({ status }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				className: `${ModelCheckPanel_module_css_default.status} ${ModelCheckPanel_module_css_default[`status${status}`] ?? ""}`,
				"data-status": status,
				children: STATUS_LABEL[status]
			});
		}
		/** The floating panel entry. */
		function ModelCheckPanel() {
			const [minimized, setMinimized] = (0, react.useState)(readMinimized);
			const [catalog, setCatalog] = (0, react.useState)(null);
			const [selected, setSelected] = (0, react.useState)(/* @__PURE__ */ new Set());
			const [result, setResult] = (0, react.useState)(null);
			const [running, setRunning] = (0, react.useState)(false);
			const [error, setError] = (0, react.useState)(null);
			const alive = (0, react.useRef)(true);
			const inFlight = (0, react.useRef)(null);
			(0, react.useEffect)(() => () => {
				alive.current = false;
				inFlight.current?.abort();
			}, []);
			const loadCatalog = (0, react.useCallback)(async () => {
				inFlight.current?.abort();
				const controller = new AbortController();
				inFlight.current = controller;
				try {
					const next = await fetchCatalog(controller.signal);
					if (!alive.current || controller.signal.aborted) return;
					setCatalog(next);
					setError(null);
					const all = next.providers.flatMap((provider) => provider.models.map((model) => model.id));
					setSelected((previous) => {
						const kept = new Set([...previous].filter((id) => all.includes(id)));
						for (const id of all) kept.add(id);
						return kept;
					});
				} catch (caught) {
					if (alive.current && !controller.signal.aborted) setError(messageOf(caught));
				}
			}, []);
			(0, react.useEffect)(() => {
				loadCatalog();
			}, [loadCatalog]);
			const run = (0, react.useCallback)(async (models) => {
				if (running) return;
				setRunning(true);
				setError(null);
				inFlight.current?.abort();
				const controller = new AbortController();
				inFlight.current = controller;
				try {
					const next = await runCheck({ models }, controller.signal);
					if (!alive.current || controller.signal.aborted) return;
					setResult(next);
				} catch (caught) {
					if (alive.current && !controller.signal.aborted) setError(messageOf(caught));
				} finally {
					if (alive.current) setRunning(false);
				}
			}, [running]);
			const toggleModel = (0, react.useCallback)((model) => {
				setSelected((previous) => {
					const next = new Set(previous);
					if (next.has(model)) next.delete(model);
					else next.add(model);
					return next;
				});
			}, []);
			const minimize = (0, react.useCallback)(() => {
				setMinimized((value) => {
					writeMinimized(true);
					return true;
				});
			}, []);
			const expand = (0, react.useCallback)(() => {
				setMinimized((value) => {
					writeMinimized(false);
					return false;
				});
			}, []);
			(0, react.useEffect)(() => {
				if (minimized) return;
				const onKeyDown = (event) => {
					if (event.key === "Escape") minimize();
				};
				window.addEventListener("keydown", onKeyDown);
				return () => window.removeEventListener("keydown", onKeyDown);
			}, [minimized, minimize]);
			const modelCount = catalog?.providers.reduce((sum, provider) => sum + provider.models.length, 0) ?? 0;
			const summary = result === null ? modelCount === 0 ? "无可用模型列表" : `${modelCount} 个模型` : `${result.summary.ok}/${result.summary.total} 可用`;
			if (minimized) return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
				type: "button",
				className: ModelCheckPanel_module_css_default.badge,
				"aria-label": "展开模型检查窗口",
				"aria-expanded": false,
				onClick: expand,
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconCheckOutline16, {}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
					className: ModelCheckPanel_module_css_default.badgeText,
					children: ["模型检查 ", summary]
				})]
			});
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
				className: ModelCheckPanel_module_css_default.panel,
				role: "region",
				"aria-label": "模型检查",
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("header", {
						className: ModelCheckPanel_module_css_default.header,
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: ModelCheckPanel_module_css_default.title,
								children: "模型检查"
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
								className: ModelCheckPanel_module_css_default.summary,
								role: "status",
								"aria-live": "polite",
								children: [running ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconLoadingOutline16, {}) : null, running ? "测试中…" : summary]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
								className: ModelCheckPanel_module_css_default.headerActions,
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									className: ModelCheckPanel_module_css_default.iconButton,
									"aria-label": "刷新模型列表",
									title: "刷新模型列表",
									onClick: () => void loadCatalog(),
									children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconRefreshOutline16, {})
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									className: ModelCheckPanel_module_css_default.iconButton,
									"aria-label": "最小化",
									title: "最小化",
									onClick: minimize,
									children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconChevronDownOutline14, {})
								})]
							})
						]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: ModelCheckPanel_module_css_default.body,
						children: [
							catalog === null && error === null && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: ModelCheckPanel_module_css_default.hint,
								children: "正在读取模型列表…"
							}),
							error !== null && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: ModelCheckPanel_module_css_default.error,
								role: "alert",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconWarningOutline16, {}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: error })]
							}),
							catalog !== null && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("ul", {
								className: ModelCheckPanel_module_css_default.providers,
								children: catalog.providers.map((provider) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("li", {
									className: ModelCheckPanel_module_css_default.provider,
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: ModelCheckPanel_module_css_default.providerRow,
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: ModelCheckPanel_module_css_default.providerName,
											children: provider.name
										}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: ModelCheckPanel_module_css_default.providerId,
											children: provider.id
										})]
									}), provider.models.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
										className: ModelCheckPanel_module_css_default.hint,
										children: "该 provider 未公示任何模型"
									}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("ul", {
										className: ModelCheckPanel_module_css_default.models,
										children: provider.models.map((model) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("li", { children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
											className: ModelCheckPanel_module_css_default.modelRow,
											children: [
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
													type: "checkbox",
													checked: selected.has(model.id),
													disabled: running,
													onChange: () => toggleModel(model.id)
												}),
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
													className: ModelCheckPanel_module_css_default.modelName,
													children: model.name
												}),
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
													className: ModelCheckPanel_module_css_default.modelId,
													children: model.id
												})
											]
										}) }, model.id))
									})]
								}, provider.id))
							})
						]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("footer", {
						className: ModelCheckPanel_module_css_default.footer,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
							type: "button",
							className: ModelCheckPanel_module_css_default.primary,
							disabled: running || modelCount === 0,
							onClick: () => void run(catalog === null ? [] : catalog.providers.flatMap((provider) => provider.models.map((model) => model.id))),
							children: "测试全部"
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
							type: "button",
							className: ModelCheckPanel_module_css_default.secondary,
							disabled: running || selected.size === 0,
							onClick: () => void run([...selected]),
							children: [
								"测试选中（",
								selected.size,
								"）"
							]
						})]
					}),
					result !== null && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: ModelCheckPanel_module_css_default.results,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: ModelCheckPanel_module_css_default.resultsHeader,
							children: [
								result.checkedAt.slice(0, 19).replace("T", " "),
								" · ",
								result.summary.total,
								" 个模型：",
								result.summary.ok,
								" 可用，",
								result.summary.error,
								" 错误，",
								result.summary.timeout,
								" 超时，",
								result.summary.invalid,
								" 无效"
							]
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("table", {
							className: ModelCheckPanel_module_css_default.table,
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("thead", { children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("tr", { children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("th", { children: "模型" }),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("th", { children: "状态" }),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("th", { children: "详情" }),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("th", { children: "耗时" })
							] }) }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("tbody", { children: result.entries.map((entry) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("tr", { children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("td", {
									className: ModelCheckPanel_module_css_default.modelCell,
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
										className: ModelCheckPanel_module_css_default.modelName,
										children: entry.modelName
									}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: ModelCheckPanel_module_css_default.modelId,
										children: [
											entry.provider,
											" / ",
											entry.model
										]
									})]
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("td", { children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(StatusTag, { status: entry.status }) }),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("td", {
									className: ModelCheckPanel_module_css_default.detailCell,
									children: entry.detail
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("td", {
									className: ModelCheckPanel_module_css_default.latencyCell,
									children: [entry.latencyMs, "ms"]
								})
							] }, `${entry.provider}:${entry.model}`)) })]
						})]
					})
				]
			});
		}
		//#endregion
		//#region src/client/index.ts
		/** Required services: the slot registry. */
		const inject = ["slots"];
		/**
		* Client plugin body: register the floating panel.
		* @param ctx - client root context.
		*/
		function apply(ctx) {
			ctx.slots.inject("shell.overlay", () => {
				return ctx.slots.register({
					name: "shell.overlay",
					id: "model-check",
					order: 100
				}, ModelCheckPanel);
			});
		}
		//#endregion
		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});

//# sourceMappingURL=client.js.map