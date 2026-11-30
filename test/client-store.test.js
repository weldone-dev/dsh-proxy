/**
 * Client store tests: state transitions behind the proxy panel, using a fake
 * Remote namespace. No DOM and no network.
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { ProxyClientStore } from '../src/client/store.js'

/**
 * Build one password-free view.
 * @param {Record<string, unknown>} [overrides] - fields to replace.
 * @returns {Record<string, unknown>} the view.
 */
function view(overrides = {}) {
  return {
    id: 'p1',
    title: 'Proxy One',
    protocol: 'socks5',
    host: '127.0.0.1',
    port: 1080,
    username: 'user',
    tags: ['test'],
    hasPassword: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

/**
 * Wait until a predicate holds.
 * @param {() => boolean} predicate - condition.
 * @param {number} timeout - bound in milliseconds.
 * @returns {Promise<void>} resolution when true.
 */
async function waitFor(predicate, timeout = 2000) {
  const start = Date.now()
  while (!predicate()) {
    if (Date.now() - start > timeout) throw new Error('timed out waiting for client store state')
    await new Promise(resolve => setTimeout(resolve, 1))
  }
}

/** @returns {Promise<ProxyClientStore>} a store whose initial list already resolved. */
async function readyStore(api) {
  const store = new ProxyClientStore(api)
  await waitFor(() => store.getSnapshot().phase !== 'loading')
  return store
}

describe('proxy client store', () => {
  it('loads, creates, updates, tests and removes rows', async () => {
    /** @type {Array<Record<string, unknown>>} */
    let rows = [view()]
    const api = {
      list: async () => ({ ok: true, value: rows }),
      create: async input => {
        const created = view({ id: 'p2', title: input.title, protocol: input.protocol, host: input.host, port: input.port, username: input.username ?? null, tags: input.tags ?? [], hasPassword: input.password !== undefined })
        rows = [...rows, created]
        return { ok: true, value: created }
      },
      update: async (id, input) => {
        const current = rows.find(row => row.id === id)
        const updated = { ...current, ...input, tags: input.tags ?? current.tags }
        rows = rows.map(row => row.id === id ? updated : row)
        return { ok: true, value: updated }
      },
      delete: async id => {
        rows = rows.filter(row => row.id !== id)
        return { ok: true, value: null }
      },
      test: async () => ({ ok: true, value: { ok: true, latencyMs: 12, exitIp: '203.0.113.7' } }),
    }

    const store = await readyStore(api)
    assert.equal(store.getSnapshot().phase, 'ready')
    assert.equal(store.getSnapshot().proxies.length, 1)

    store.openCreate()
    assert.equal(store.getSnapshot().modal?.mode, 'create')
    await store.save({
      title: 'Proxy Two',
      protocol: 'http',
      host: 'proxy.example.com',
      port: 3128,
      username: null,
      password: 'secret',
      tags: [],
    })
    assert.equal(store.getSnapshot().modal, null)
    assert.equal(store.getSnapshot().proxies.length, 2)
    assert.equal(store.getSnapshot().notice, 'Прокси добавлен')

    const second = store.getSnapshot().proxies.find(proxy => proxy.title === 'Proxy Two')
    assert.ok(second !== undefined)
    store.openEdit(second)
    await store.save({ title: 'Proxy Two Renamed' })
    assert.equal(store.getSnapshot().proxies.find(proxy => proxy.id === second.id)?.title, 'Proxy Two Renamed')

    await store.test(second.id)
    assert.equal(store.getSnapshot().tests[second.id].status, 'ok')
    assert.equal(store.getSnapshot().tests[second.id].result.exitIp, '203.0.113.7')

    store.openEdit(second)
    await store.save({ host: 'proxy2.example.com' })
    assert.equal(store.getSnapshot().tests[second.id], undefined)

    store.openDelete(second)
    await store.removeConfirmed()
    assert.equal(store.getSnapshot().proxies.length, 1)
    assert.equal(store.getSnapshot().tests[second.id], undefined)
    store.dispose()
  })

  it('surfaces list, save and test failures without throwing', async () => {
    const store = await readyStore({
      list: async () => ({ ok: false, error: { code: 'proxy/storage-unavailable', message: 'storage is unavailable' } }),
      create: async () => ({ ok: false, error: { code: 'proxy/invalid-input', message: 'title: must not be empty' } }),
      update: async () => ({ ok: false, error: { message: 'nope' } }),
      delete: async () => ({ ok: false, error: { message: 'nope' } }),
      test: async () => ({ ok: false, error: { message: 'not mounted' } }),
    })
    assert.equal(store.getSnapshot().phase, 'error')
    assert.match(store.getSnapshot().error, /storage is unavailable/)

    // Recover with a working list, then fail a save and a test.
    const failing = await readyStore({
      list: async () => ({ ok: true, value: [view()] }),
      create: async () => ({ ok: false, error: { code: 'proxy/invalid-input', message: 'bad host' } }),
      update: async () => ({ ok: false, error: { message: 'nope' } }),
      delete: async () => ({ ok: false, error: { message: 'nope' } }),
      test: async () => ({ ok: true, value: { ok: false, latencyMs: 3, error: 'connection refused' } }),
    })
    failing.openCreate()
    await failing.save({ title: 'X', protocol: 'http', host: 'bad', port: 1 })
    assert.equal(failing.getSnapshot().saving, false)
    assert.match(failing.getSnapshot().formError, /bad host/)
    assert.notEqual(failing.getSnapshot().modal, null)

    await failing.test('p1')
    assert.equal(failing.getSnapshot().tests.p1.status, 'fail')
    assert.match(failing.getSnapshot().tests.p1.result.error, /connection refused/)
    store.dispose()
    failing.dispose()
  })

  it('ignores duplicate test clicks while a check is running', async () => {
    /** @type {Array<() => void>} */
    const releases = []
    const store = await readyStore({
      list: async () => ({ ok: true, value: [view()] }),
      create: async () => ({ ok: true, value: view() }),
      update: async () => ({ ok: true, value: view() }),
      delete: async () => ({ ok: true, value: null }),
      test: async () => new Promise(resolve => {
        releases.push(() => resolve({ ok: true, value: { ok: true, latencyMs: 1 } }))
      }),
    })
    const first = store.test('p1')
    await store.test('p1')
    assert.equal(store.getSnapshot().tests.p1.status, 'running')
    assert.equal(releases.length, 1)
    releases[0]()
    await first
    assert.equal(store.getSnapshot().tests.p1.status, 'ok')
    store.dispose()
  })
})
