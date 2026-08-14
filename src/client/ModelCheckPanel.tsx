/**
 * The floating model-check panel: a small fixed window over the app frame.
 * Expanded it lists every registered provider's models with checkboxes and a
 * "test all" / "test selected" action pair; minimized it collapses to a badge
 * showing the last summary. Only the panel's own box captures pointer events,
 * so the rest of the page keeps working while a check runs in the host.
 * @module dsh-model-check/client/ModelCheckPanel
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  IconCheckOutline16, IconChevronDownOutline14,
  IconLoadingOutline16, IconRefreshOutline16, IconWarningOutline16,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { ModelCatalog, ModelCheckEntry, ModelCheckResult } from '../wire.ts'
import { fetchCatalog, runCheck } from './http.ts'
import css from './ModelCheckPanel.module.css'

/** localStorage key remembering the collapsed state across reloads. */
const MINIMIZED_KEY = 'dsh-model-check:minimized'

const STATUS_LABEL: Record<ModelCheckEntry['status'], string> = {
  ok: '可用',
  error: '错误',
  timeout: '超时',
  invalid: '无效',
  cancelled: '已取消',
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function readMinimized(): boolean {
  try {
    return localStorage.getItem(MINIMIZED_KEY) === '1'
  } catch {
    return false
  }
}

function writeMinimized(value: boolean): void {
  try {
    localStorage.setItem(MINIMIZED_KEY, value ? '1' : '0')
  } catch {
    // Storage unavailable (private mode, disabled cookies): the state just
    // lives for this page load.
  }
}

/** Status dot + label used in the result rows. */
function StatusTag({ status }: { status: ModelCheckEntry['status'] }) {
  return (
    <span className={`${css.status} ${css[`status${status}`] ?? ''}`} data-status={status}>
      {STATUS_LABEL[status]}
    </span>
  )
}

/** The floating panel entry. */
export function ModelCheckPanel() {
  const [minimized, setMinimized] = useState(readMinimized)
  const [catalog, setCatalog] = useState<ModelCatalog | null>(null)
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [result, setResult] = useState<ModelCheckResult | null>(null)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const alive = useRef(true)
  const inFlight = useRef<AbortController | null>(null)

  useEffect(() => () => {
    alive.current = false
    inFlight.current?.abort()
  }, [])

  const loadCatalog = useCallback(async () => {
    inFlight.current?.abort()
    const controller = new AbortController()
    inFlight.current = controller
    try {
      const next = await fetchCatalog(controller.signal)
      if (!alive.current || controller.signal.aborted) return
      setCatalog(next)
      setError(null)
      // Newly appeared models join the selection; the user's choices survive.
      const all = next.providers.flatMap(provider => provider.models.map(model => model.id))
      setSelected(previous => {
        const kept = new Set([...previous].filter(id => all.includes(id)))
        for (const id of all) kept.add(id)
        return kept
      })
    } catch (caught) {
      if (alive.current && !controller.signal.aborted) setError(messageOf(caught))
    }
  }, [])

  useEffect(() => {
    void loadCatalog()
  }, [loadCatalog])

  const run = useCallback(async (models: string[]) => {
    if (running) return
    setRunning(true)
    setError(null)
    inFlight.current?.abort()
    const controller = new AbortController()
    inFlight.current = controller
    try {
      const next = await runCheck({ models }, controller.signal)
      if (!alive.current || controller.signal.aborted) return
      setResult(next)
    } catch (caught) {
      // Keep the last successful snapshot on failure.
      if (alive.current && !controller.signal.aborted) setError(messageOf(caught))
    } finally {
      if (alive.current) setRunning(false)
    }
  }, [running])

  const toggleModel = useCallback((model: string) => {
    setSelected(previous => {
      const next = new Set(previous)
      if (next.has(model)) next.delete(model)
      else next.add(model)
      return next
    })
  }, [])

  const minimize = useCallback(() => {
    setMinimized(value => {
      writeMinimized(true)
      return true
    })
  }, [])

  const expand = useCallback(() => {
    setMinimized(value => {
      writeMinimized(false)
      return false
    })
  }, [])

  useEffect(() => {
    if (minimized) return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') minimize()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [minimized, minimize])

  const modelCount = catalog?.providers.reduce((sum, provider) => sum + provider.models.length, 0) ?? 0
  const summary = result === null
    ? modelCount === 0 ? '无可用模型列表' : `${modelCount} 个模型`
    : `${result.summary.ok}/${result.summary.total} 可用`

  if (minimized) {
    return (
      <button
        type="button"
        className={css.badge}
        aria-label="展开模型检查窗口"
        aria-expanded={false}
        onClick={expand}
      >
        <IconCheckOutline16 />
        <span className={css.badgeText}>模型检查 {summary}</span>
      </button>
    )
  }

  return (
    <section className={css.panel} role="region" aria-label="模型检查">
      <header className={css.header}>
        <span className={css.title}>模型检查</span>
        <span className={css.summary} role="status" aria-live="polite">
          {running ? <IconLoadingOutline16 /> : null}
          {running ? '测试中…' : summary}
        </span>
        <span className={css.headerActions}>
          <button
            type="button"
            className={css.iconButton}
            aria-label="刷新模型列表"
            title="刷新模型列表"
            onClick={() => void loadCatalog()}
          >
            <IconRefreshOutline16 />
          </button>
          <button
            type="button"
            className={css.iconButton}
            aria-label="最小化"
            title="最小化"
            onClick={minimize}
          >
            <IconChevronDownOutline14 />
          </button>
        </span>
      </header>

      <div className={css.body}>
        {catalog === null && error === null && <div className={css.hint}>正在读取模型列表…</div>}
        {error !== null && (
          <div className={css.error} role="alert">
            <IconWarningOutline16 />
            <span>{error}</span>
          </div>
        )}
        {catalog !== null && (
          <ul className={css.providers}>
            {catalog.providers.map(provider => (
              <li key={provider.id} className={css.provider}>
                <div className={css.providerRow}>
                  <span className={css.providerName}>{provider.name}</span>
                  <span className={css.providerId}>{provider.id}</span>
                </div>
                {provider.models.length === 0 ? (
                  <div className={css.hint}>该 provider 未公示任何模型</div>
                ) : (
                  <ul className={css.models}>
                    {provider.models.map(model => (
                      <li key={model.id}>
                        <label className={css.modelRow}>
                          <input
                            type="checkbox"
                            checked={selected.has(model.id)}
                            disabled={running}
                            onChange={() => toggleModel(model.id)}
                          />
                          <span className={css.modelName}>{model.name}</span>
                          <span className={css.modelId}>{model.id}</span>
                        </label>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <footer className={css.footer}>
        <button
          type="button"
          className={css.primary}
          disabled={running || modelCount === 0}
          onClick={() => void run(catalog === null ? [] : catalog.providers.flatMap(provider => provider.models.map(model => model.id)))}
        >
          测试全部
        </button>
        <button
          type="button"
          className={css.secondary}
          disabled={running || selected.size === 0}
          onClick={() => void run([...selected])}
        >
          测试选中（{selected.size}）
        </button>
      </footer>

      {result !== null && (
        <div className={css.results}>
          <div className={css.resultsHeader}>
            {result.checkedAt.slice(0, 19).replace('T', ' ')}
            {' · '}
            {result.summary.total} 个模型：{result.summary.ok} 可用，{result.summary.error} 错误，
            {result.summary.timeout} 超时，{result.summary.invalid} 无效
          </div>
          <table className={css.table}>
            <thead>
              <tr>
                <th>模型</th>
                <th>状态</th>
                <th>详情</th>
                <th>耗时</th>
              </tr>
            </thead>
            <tbody>
              {result.entries.map(entry => (
                <tr key={`${entry.provider}:${entry.model}`}>
                  <td className={css.modelCell}>
                    <div className={css.modelName}>{entry.modelName}</div>
                    <div className={css.modelId}>{entry.provider} / {entry.model}</div>
                  </td>
                  <td><StatusTag status={entry.status} /></td>
                  <td className={css.detailCell}>{entry.detail}</td>
                  <td className={css.latencyCell}>{entry.latencyMs}ms</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
