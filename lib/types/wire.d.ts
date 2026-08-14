/**
 * Wire types shared by the host check engine and the browser panel. This
 * module is deliberately dependency-free and type-only: both the host and the
 * client TypeScript programs compile it, and the emitted JavaScript is empty.
 * @module dsh-model-check/src/wire
 */
/** Stable outcome of one model probe. */
export type ModelCheckStatus = 'ok' | 'error' | 'timeout' | 'invalid' | 'cancelled';
/** One probed model row (JSON-safe). */
export interface ModelCheckEntry {
    /** Provider route key. */
    provider: string;
    /** Human-readable provider name. */
    providerName: string;
    /** Exact model id. */
    model: string;
    /** Human-readable model name. */
    modelName: string;
    /** Probe outcome. */
    status: ModelCheckStatus;
    /** Stable harness failure code when the probe failed (AUTH, RATE_LIMIT, UNKNOWN_MODEL, ...). */
    code?: string;
    /** One-line human-readable detail. */
    detail: string;
    /** Wall-clock probe duration in milliseconds. */
    latencyMs: number;
    /** Adapter-reported token usage on a successful reply. */
    usage?: {
        inputTokens: number;
        outputTokens: number;
    };
}
/** Counts per status plus the total number of probed models. */
export interface ModelCheckSummary {
    total: number;
    ok: number;
    error: number;
    timeout: number;
    invalid: number;
    cancelled: number;
}
/** The complete canonical result of one check run. */
export interface ModelCheckResult {
    /** ISO-8601 timestamp of the run. */
    checkedAt: string;
    summary: ModelCheckSummary;
    entries: ModelCheckEntry[];
    /** Orientation notes: unregistered filter targets, providers advertising no models, ... */
    notes: string[];
}
/** One provider's advertised model list for the browser panel. */
export interface ModelCatalogEntry {
    /** Provider route key. */
    id: string;
    /** Human-readable provider name. */
    name: string;
    /** Advertised models with their ids and display names. */
    models: {
        id: string;
        name: string;
    }[];
}
/** The catalog the panel renders: registered providers with their models. */
export interface ModelCatalog {
    providers: ModelCatalogEntry[];
    notes: string[];
}
