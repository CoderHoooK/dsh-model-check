import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * The floating model-check panel: a small fixed window over the app frame.
 * Expanded it lists every registered provider's models with checkboxes and a
 * "test all" / "test selected" action pair; minimized it collapses to a badge
 * showing the last summary. Only the panel's own box captures pointer events,
 * so the rest of the page keeps working while a check runs in the host.
 * @module dsh-model-check/client/ModelCheckPanel
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { IconCheckOutline16, IconChevronDownOutline14, IconLoadingOutline16, IconRefreshOutline16, IconWarningOutline16, } from '@deepseek-ai/dsh-client-ui-primitives';
import { fetchCatalog, runCheck } from "./http.js";
import css from './ModelCheckPanel.module.css';
/** localStorage key remembering the collapsed state across reloads. */
const MINIMIZED_KEY = 'dsh-model-check:minimized';
const STATUS_LABEL = {
    ok: '可用',
    error: '错误',
    timeout: '超时',
    invalid: '无效',
    cancelled: '已取消',
};
function messageOf(error) {
    return error instanceof Error ? error.message : String(error);
}
function readMinimized() {
    try {
        return localStorage.getItem(MINIMIZED_KEY) === '1';
    }
    catch {
        return false;
    }
}
function writeMinimized(value) {
    try {
        localStorage.setItem(MINIMIZED_KEY, value ? '1' : '0');
    }
    catch {
        // Storage unavailable (private mode, disabled cookies): the state just
        // lives for this page load.
    }
}
/** Status dot + label used in the result rows. */
function StatusTag({ status }) {
    return (_jsx("span", { className: `${css.status} ${css[`status${status}`] ?? ''}`, "data-status": status, children: STATUS_LABEL[status] }));
}
/** The floating panel entry. */
export function ModelCheckPanel() {
    const [minimized, setMinimized] = useState(readMinimized);
    const [catalog, setCatalog] = useState(null);
    const [selected, setSelected] = useState(new Set());
    const [result, setResult] = useState(null);
    const [running, setRunning] = useState(false);
    const [error, setError] = useState(null);
    const alive = useRef(true);
    const inFlight = useRef(null);
    useEffect(() => () => {
        alive.current = false;
        inFlight.current?.abort();
    }, []);
    const loadCatalog = useCallback(async () => {
        inFlight.current?.abort();
        const controller = new AbortController();
        inFlight.current = controller;
        try {
            const next = await fetchCatalog(controller.signal);
            if (!alive.current || controller.signal.aborted)
                return;
            setCatalog(next);
            setError(null);
            // Newly appeared models join the selection; the user's choices survive.
            const all = next.providers.flatMap(provider => provider.models.map(model => model.id));
            setSelected(previous => {
                const kept = new Set([...previous].filter(id => all.includes(id)));
                for (const id of all)
                    kept.add(id);
                return kept;
            });
        }
        catch (caught) {
            if (alive.current && !controller.signal.aborted)
                setError(messageOf(caught));
        }
    }, []);
    useEffect(() => {
        void loadCatalog();
    }, [loadCatalog]);
    const run = useCallback(async (models) => {
        if (running)
            return;
        setRunning(true);
        setError(null);
        inFlight.current?.abort();
        const controller = new AbortController();
        inFlight.current = controller;
        try {
            const next = await runCheck({ models }, controller.signal);
            if (!alive.current || controller.signal.aborted)
                return;
            setResult(next);
        }
        catch (caught) {
            // Keep the last successful snapshot on failure.
            if (alive.current && !controller.signal.aborted)
                setError(messageOf(caught));
        }
        finally {
            if (alive.current)
                setRunning(false);
        }
    }, [running]);
    const toggleModel = useCallback((model) => {
        setSelected(previous => {
            const next = new Set(previous);
            if (next.has(model))
                next.delete(model);
            else
                next.add(model);
            return next;
        });
    }, []);
    const minimize = useCallback(() => {
        setMinimized(value => {
            writeMinimized(true);
            return true;
        });
    }, []);
    const expand = useCallback(() => {
        setMinimized(value => {
            writeMinimized(false);
            return false;
        });
    }, []);
    useEffect(() => {
        if (minimized)
            return;
        const onKeyDown = (event) => {
            if (event.key === 'Escape')
                minimize();
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [minimized, minimize]);
    const modelCount = catalog?.providers.reduce((sum, provider) => sum + provider.models.length, 0) ?? 0;
    const summary = result === null
        ? modelCount === 0 ? '无可用模型列表' : `${modelCount} 个模型`
        : `${result.summary.ok}/${result.summary.total} 可用`;
    if (minimized) {
        return (_jsxs("button", { type: "button", className: css.badge, "aria-label": "\u5C55\u5F00\u6A21\u578B\u68C0\u67E5\u7A97\u53E3", "aria-expanded": false, onClick: expand, children: [_jsx(IconCheckOutline16, {}), _jsxs("span", { className: css.badgeText, children: ["\u6A21\u578B\u68C0\u67E5 ", summary] })] }));
    }
    return (_jsxs("section", { className: css.panel, role: "region", "aria-label": "\u6A21\u578B\u68C0\u67E5", children: [_jsxs("header", { className: css.header, children: [_jsx("span", { className: css.title, children: "\u6A21\u578B\u68C0\u67E5" }), _jsxs("span", { className: css.summary, role: "status", "aria-live": "polite", children: [running ? _jsx(IconLoadingOutline16, {}) : null, running ? '测试中…' : summary] }), _jsxs("span", { className: css.headerActions, children: [_jsx("button", { type: "button", className: css.iconButton, "aria-label": "\u5237\u65B0\u6A21\u578B\u5217\u8868", title: "\u5237\u65B0\u6A21\u578B\u5217\u8868", onClick: () => void loadCatalog(), children: _jsx(IconRefreshOutline16, {}) }), _jsx("button", { type: "button", className: css.iconButton, "aria-label": "\u6700\u5C0F\u5316", title: "\u6700\u5C0F\u5316", onClick: minimize, children: _jsx(IconChevronDownOutline14, {}) })] })] }), _jsxs("div", { className: css.body, children: [catalog === null && error === null && _jsx("div", { className: css.hint, children: "\u6B63\u5728\u8BFB\u53D6\u6A21\u578B\u5217\u8868\u2026" }), error !== null && (_jsxs("div", { className: css.error, role: "alert", children: [_jsx(IconWarningOutline16, {}), _jsx("span", { children: error })] })), catalog !== null && (_jsx("ul", { className: css.providers, children: catalog.providers.map(provider => (_jsxs("li", { className: css.provider, children: [_jsxs("div", { className: css.providerRow, children: [_jsx("span", { className: css.providerName, children: provider.name }), _jsx("span", { className: css.providerId, children: provider.id })] }), provider.models.length === 0 ? (_jsx("div", { className: css.hint, children: "\u8BE5 provider \u672A\u516C\u793A\u4EFB\u4F55\u6A21\u578B" })) : (_jsx("ul", { className: css.models, children: provider.models.map(model => (_jsx("li", { children: _jsxs("label", { className: css.modelRow, children: [_jsx("input", { type: "checkbox", checked: selected.has(model.id), disabled: running, onChange: () => toggleModel(model.id) }), _jsx("span", { className: css.modelName, children: model.name }), _jsx("span", { className: css.modelId, children: model.id })] }) }, model.id))) }))] }, provider.id))) }))] }), _jsxs("footer", { className: css.footer, children: [_jsx("button", { type: "button", className: css.primary, disabled: running || modelCount === 0, onClick: () => void run(catalog === null ? [] : catalog.providers.flatMap(provider => provider.models.map(model => model.id))), children: "\u6D4B\u8BD5\u5168\u90E8" }), _jsxs("button", { type: "button", className: css.secondary, disabled: running || selected.size === 0, onClick: () => void run([...selected]), children: ["\u6D4B\u8BD5\u9009\u4E2D\uFF08", selected.size, "\uFF09"] })] }), result !== null && (_jsxs("div", { className: css.results, children: [_jsxs("div", { className: css.resultsHeader, children: [result.checkedAt.slice(0, 19).replace('T', ' '), ' · ', result.summary.total, " \u4E2A\u6A21\u578B\uFF1A", result.summary.ok, " \u53EF\u7528\uFF0C", result.summary.error, " \u9519\u8BEF\uFF0C", result.summary.timeout, " \u8D85\u65F6\uFF0C", result.summary.invalid, " \u65E0\u6548"] }), _jsxs("table", { className: css.table, children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "\u6A21\u578B" }), _jsx("th", { children: "\u72B6\u6001" }), _jsx("th", { children: "\u8BE6\u60C5" }), _jsx("th", { children: "\u8017\u65F6" })] }) }), _jsx("tbody", { children: result.entries.map(entry => (_jsxs("tr", { children: [_jsxs("td", { className: css.modelCell, children: [_jsx("div", { className: css.modelName, children: entry.modelName }), _jsxs("div", { className: css.modelId, children: [entry.provider, " / ", entry.model] })] }), _jsx("td", { children: _jsx(StatusTag, { status: entry.status }) }), _jsx("td", { className: css.detailCell, children: entry.detail }), _jsxs("td", { className: css.latencyCell, children: [entry.latencyMs, "ms"] })] }, `${entry.provider}:${entry.model}`))) })] })] }))] }));
}
//# sourceMappingURL=ModelCheckPanel.js.map