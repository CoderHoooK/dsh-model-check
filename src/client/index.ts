/**
 * dsh-model-check browser half: a floating model-check panel registered into
 * the `shell.overlay` list seat (declared by ui-layout). The overlay layer is
 * click-through; only this entry's own box captures pointer events, so the
 * panel never blocks the app underneath and other tasks keep running.
 * @module dsh-model-check/client
 */

import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client'
// Type-only: pulls the ui-layout SlotMap merge ('shell.overlay' seat).
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import { ModelCheckPanel } from './ModelCheckPanel.tsx'

/** Required services: the slot registry. */
export const inject = ['slots']

/**
 * Client plugin body: register the floating panel.
 * @param ctx - client root context.
 */
export function apply(ctx: ClientContext): void {
  ctx.slots.inject('shell.overlay', () => {
    const dispose = ctx.slots.register({
      name: 'shell.overlay',
      id: 'model-check',
      order: 100,
    }, ModelCheckPanel)
    return dispose
  })
}
