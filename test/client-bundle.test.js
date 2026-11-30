/**
 * Client bundle smoke test: build `client.js`, execute it in a sandbox with the
 * documented `window.__ModuleLoader__` contract, and verify that the plugin
 * exports mount the `proxy` Remote contribution and register the sidebar and
 * main-panel slots. This catches wrapper, export and registration regressions
 * without a browser.
 */

import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { before, describe, it } from 'node:test'
import vm from 'node:vm'
import { z } from 'zod'

const root = join(import.meta.dirname, '..')

describe('client bundle', () => {
  before(() => {
    execFileSync(process.execPath, [join(root, 'scripts', 'build-client.mjs')], { cwd: root, stdio: 'pipe' })
  })

  it('registers the proxy panel and sidebar row through the module loader', async () => {
    const code = readFileSync(join(root, 'client.js'), 'utf8')
    /** @type {{ id: string, factory: (require: (name: string) => unknown) => any } | undefined} */
    let loaded
    const sandbox = {
      window: {
        __ModuleLoader__: {
          load: (entry) => { loaded = entry },
        },
      },
      console,
      setTimeout,
      clearTimeout,
      queueMicrotask,
    }
    vm.runInNewContext(code, sandbox, { filename: 'dsh-proxy/client.js' })
    assert.ok(loaded !== undefined)
    assert.equal(loaded.id, 'dsh-proxy')

    const react = {
      createElement: () => null,
      useEffect: () => {},
      useState: () => [null, () => {}],
      useSyncExternalStore: () => ({}),
      forwardRef: value => value,
      Fragment: 'Fragment',
    }
    const primitives = new Proxy({}, { get: () => () => null })
    const plugin = loaded.factory((name) => {
      if (name === 'react') return { ...react, default: react }
      if (name === 'zod') return z
      if (name === '@deepseek-ai/dsh-client-ui-primitives') return primitives
      throw new Error(`unexpected external request: ${name}`)
    })
    assert.equal(typeof plugin.apply, 'function')

    /** @type {Array<{ options: any, component: any }>} */
    const slots = []
    /** @type {any[]} */
    const mounted = []
    /** @type {string[]} */
    const access = []
    const namespace = {
      list: async () => ({ ok: true, value: [] }),
      create: async () => ({ ok: true, value: {} }),
      update: async () => ({ ok: true, value: {} }),
      delete: async () => ({ ok: true, value: null }),
      test: async () => ({ ok: true, value: { ok: true, latencyMs: 1 } }),
    }
    const ctx = {
      remote: {
        $mount: async (info) => {
          mounted.push(info)
          assert.equal(info.descriptors.length, 6)
        },
      },
      remoteAccess: {
        whenAccess: (endpoint, callback) => {
          access.push(endpoint)
          const result = callback()
          return typeof result === 'function' ? result : () => {}
        },
      },
      slots: {
        inject: (name, callback) => callback(),
        register: (options, component) => {
          slots.push({ options, component })
          return () => {}
        },
      },
      get: key => key === 'remote.proxy' ? namespace : undefined,
      effect: callback => callback(),
    }

    await plugin.apply(ctx)

    assert.deepEqual(access, ['proxy/list'])
    const endpoints = mounted[0].descriptors.map(descriptor => `${descriptor.namespace}/${descriptor.method}`).sort()
    assert.ok(endpoints.includes('proxy/delete'))
    assert.ok(!endpoints.includes('proxy/remove'))

    const main = slots.find(slot => slot.options.name === 'main')
    assert.ok(main !== undefined)
    assert.equal(main.options.key, 'proxy')
    assert.equal(typeof main.component, 'function')

    const sidebar = slots.find(slot => slot.options.name === 'sidebar.panellist')
    assert.ok(sidebar !== undefined)
    assert.equal(sidebar.options.id, 'proxy')
    assert.equal(sidebar.options.order, 21)
    assert.equal(sidebar.options.label(), 'Прокси')
    assert.equal(typeof sidebar.component, 'function')
  })
})
