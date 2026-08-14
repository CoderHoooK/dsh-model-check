/**
 * Pure model-facing projection of a check result: one deterministic markdown
 * table plus a summary line and orientation notes.
 * @module dsh-model-check/src/render
 */

import type { ModelCheckEntry, ModelCheckResult } from './check.js'

/** Short user-facing label per canonical status. */
const STATUS_LABEL: Record<ModelCheckEntry['status'], string> = {
  ok: 'usable',
  error: 'error',
  timeout: 'timeout',
  invalid: 'invalid',
  cancelled: 'cancelled',
}

/** Escape markdown-table metacharacters so arbitrary model ids stay one cell. */
function cell(value: string): string {
  return value.replaceAll('|', '\\|').replaceAll('\r', ' ').replaceAll('\n', ' ')
}

/**
 * Render a check result as stable, compact markdown.
 * @param result - the canonical check result.
 * @returns the model-facing text.
 */
export function renderModelCheck(result: ModelCheckResult): string {
  const { summary } = result
  const lines: string[] = [
    `# Model check (${result.checkedAt})`,
    '',
    `Summary: ${summary.total} checked, ${summary.ok} usable, ${summary.error} error, `
      + `${summary.timeout} timeout, ${summary.invalid} invalid, ${summary.cancelled} cancelled.`,
    '',
  ]
  if (result.entries.length === 0) {
    lines.push('No configured models to probe.')
  } else {
    lines.push('| Provider | Model | Status | Code | Detail | Latency |')
    lines.push('|---|---|---|---|---|---|')
    for (const entry of result.entries) {
      const usage = entry.usage === undefined
        ? ''
        : ` · ${entry.usage.outputTokens} out / ${entry.usage.inputTokens} in tokens`
      lines.push(
        `| ${cell(entry.provider)} | ${cell(entry.model)} | ${STATUS_LABEL[entry.status]} `
        + `| ${cell(entry.code ?? '')} | ${cell(entry.detail)}${usage} | ${entry.latencyMs}ms |`,
      )
    }
  }
  if (result.notes.length > 0) {
    lines.push('', 'Notes:')
    for (const note of result.notes) lines.push(`- ${note}`)
  }
  return lines.join('\n')
}
