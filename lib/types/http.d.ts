/**
 * Host HTTP surface for the browser panel: a catalog endpoint (GET) and a
 * check-run endpoint (POST), registered on the optional `webServer` service.
 * Both routes are loopback-only by composition (the shipped webserver binds
 * 127.0.0.1), carry `Cache-Control: no-store`, and validate every request
 * body before touching the check engine.
 * @module dsh-model-check/src/http
 */
import type { Context } from '@deepseek-ai/cordis';
import type { ModelCatalog } from './wire.js';
/** GET: the registered providers with their advertised models. */
export declare const STATUS_PATH = "/model-check/status";
/** POST: run a probe batch over a filtered model set. */
export declare const RUN_PATH = "/model-check/run";
/** One accepted run request (client overrides of the plugin defaults). */
export interface ModelCheckRunRequest {
    providers?: string[];
    models?: string[];
    maxTokens?: number;
    timeoutMs?: number;
}
/** Resolved plugin knobs the run endpoint falls back to. */
export interface ModelCheckHttpOptions {
    maxTokens: number;
    prompt: string;
    timeoutMs: number;
    concurrency: number;
}
/** Validate a run request, returning a canonical value or a 400 message. */
export declare function parseRunRequest(body: unknown): ModelCheckRunRequest;
/** Build the live catalog: registered providers with their advertised models. */
export declare function buildCatalog(ctx: Context): Promise<ModelCatalog>;
/**
 * Register the two HTTP routes when the `webServer` service is composed.
 * Without a web surface the plugin keeps working as a tool only.
 * @param ctx - the plugin context (may acquire `webServer` later).
 * @param options - resolved plugin knobs for the run endpoint.
 */
export declare function applyModelCheckHttp(ctx: Context, options: ModelCheckHttpOptions): void;
