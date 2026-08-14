/**
 * dsh-model-check browser half: a floating model-check panel registered into
 * the `shell.overlay` list seat (declared by ui-layout). The overlay layer is
 * click-through; only this entry's own box captures pointer events, so the
 * panel never blocks the app underneath and other tasks keep running.
 * @module dsh-model-check/client
 */
import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client';
/** Required services: the slot registry. */
export declare const inject: string[];
/**
 * Client plugin body: register the floating panel.
 * @param ctx - client root context.
 */
export declare function apply(ctx: ClientContext): void;
