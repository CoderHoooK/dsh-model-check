/**
 * tsdown config: reuse the harness's shared client-bundle preset so the
 * browser half lands in lib/client.js wrapped in the __ModuleLoader__ handoff
 * (CSS Modules inlined, purity gate enforced, platform modules external).
 * The node half (lib/index.js) is bundled from the tsc-emitted lib/types.
 */
import { clientBundle } from '../../soft/deepseek-harness-master/packages/client/tsdown.client.ts'

export default clientBundle('dsh-model-check', ['lib/types/index.js'])
