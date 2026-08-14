/**
 * Real Loader/patch composition tier: boot a cordis.yml entry tree through the
 * official `boot()` helper (real cordis-plugin-loader), with this package as a
 * bare `dsh-model-check` entry alongside the real service plugins, and assert
 * the user-visible surface — the registered `check_models` tool — comes up.
 */

import { describe, expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'
import { boot } from '@deepseek-ai/dsh-app-boot'

const NAME = 'dsh-model-check-test'

const CONFIG = fileURLToPath(new URL('./fixtures/loader/cordis.yml', import.meta.url))

describe('dsh-model-check through the real Loader', () => {
  it('boots from the patch tree and registers check_models', async () => {
    const ctx = await boot(NAME, CONFIG)
    try {
      expect(ctx.tools.get('check_models')).toBeDefined()
      // The plugin's inject contract was satisfied: the tool registry lives on
      // the same context as the llm service the tool probes with.
      expect(ctx.llm).toBeDefined()
    } finally {
      await ctx.fiber.dispose()
    }
  })
})
