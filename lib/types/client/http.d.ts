/**
 * Browser-side HTTP client for the host `model-check` routes: same-origin
 * fetches with response-shape validation, so a broken host reply becomes a
 * typed error instead of a crash later.
 * @module dsh-model-check/client/http
 */
import type { ModelCatalog, ModelCheckResult } from '../wire.ts';
/** GET catalog endpoint (see src/http.ts on the host). */
export declare const STATUS_PATH = "/model-check/status";
/** POST run endpoint (see src/http.ts on the host). */
export declare const RUN_PATH = "/model-check/run";
/** One run request the panel sends; empty filters mean "everything". */
export interface RunRequest {
    providers?: string[];
    models?: string[];
    maxTokens?: number;
    timeoutMs?: number;
}
/** Parse the JSON body of a fetch response, or throw a readable error. */
export declare function parseJsonResponse(response: Response): Promise<unknown>;
/** Validate one catalog payload; a malformed reply is a hard error. */
export declare function validateCatalog(value: unknown): ModelCatalog;
/** Validate one check-result payload; a malformed reply is a hard error. */
export declare function validateResult(value: unknown): ModelCheckResult;
/** Fetch the live catalog (registered providers and their advertised models). */
export declare function fetchCatalog(signal?: AbortSignal): Promise<ModelCatalog>;
/** Run one probe batch over the requested model set. */
export declare function runCheck(request: RunRequest, signal?: AbortSignal): Promise<ModelCheckResult>;
