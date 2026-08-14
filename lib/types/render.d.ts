/**
 * Pure model-facing projection of a check result: one deterministic markdown
 * table plus a summary line and orientation notes.
 * @module dsh-model-check/src/render
 */
import type { ModelCheckResult } from './check.js';
/**
 * Render a check result as stable, compact markdown.
 * @param result - the canonical check result.
 * @returns the model-facing text.
 */
export declare function renderModelCheck(result: ModelCheckResult): string;
