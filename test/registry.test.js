/**
 * Registry tests: CRUD, password secrecy, encryption at rest, events, and
 * persistence across reopen. No network.
 */

import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { after, before, describe, it } from 'node:test'

import { ProxyRegistry } from '../src/registry.js'
import { removeHome, sampleInput, tempHome } from './helpers.js'

describe('proxy registry', () => {
  /** @type {string} */
  let home
  /** @type {ProxyRegistry} */
  let registry

  before(() => {
    home = tempHome('dsh-proxy-registry-')
    registry = new ProxyRegistry({ home, env: {} })
    registry.open()
  })

  after(() => {
    registry.close()
    removeHome(home)
  })

  it('creates, lists and reads without exposing the password', () => {
    const created = registry.create(sampleInput({ title: 'First' }))
    assert.equal(created.title, 'First')
    assert.equal(created.hasPassword, true)
    assert.equal(created.username, 'user')
    assert.deepEqual(created.tags, ['test', 'local'])
    assert.equal('password' in created, false)
    assert.equal(JSON.stringify(created).includes('s3cret-password'), false)

    const listed = registry.list()
    assert.equal(listed.length, 1)
    assert.deepEqual(listed[0], created)
    assert.deepEqual(registry.get(created.id), created)
    assert.equal(registry.get('missing'), null)
  })

  it('stores only ciphertext in SQLite', () => {
    const [view] = registry.list()
    const db = new DatabaseSync(registry.paths.dbPath, { readOnly: true })
    try {
      const row = /** @type {Record<string, unknown>} */ (db.prepare('SELECT * FROM proxies').get())
      assert.match(String(row.password_cipher), /^v1\./)
      assert.equal(String(row.password_cipher).includes('s3cret-password'), false)
      const dump = JSON.stringify(db.prepare('SELECT * FROM proxies').all())
      assert.equal(dump.includes('s3cret-password'), false)
    } finally {
      db.close()
    }
    const file = readFileSync(registry.paths.dbPath)
    assert.equal(file.includes(Buffer.from('s3cret-password')), false)
    assert.equal(view.hasPassword, true)
  })

  it('resolves the host-only descriptor with the decrypted password', () => {
    const [view] = registry.list()
    const connection = registry.resolve(view.id)
    assert.equal(connection.password, 's3cret-password')
    assert.equal(connection.username, 'user')
    assert.deepEqual(connection.tags, ['test', 'local'])
    assert.equal(connection.host, '127.0.0.1')
  })

  it('updates fields, rotates and clears the password, and skips no-op writes', () => {
    const [view] = registry.list()
    /** @type {Array<import('../src/registry.js').ProxyChange>} */
    const changes = []
    const unsubscribe = registry.onChange(change => changes.push(change))

    const updated = registry.update(view.id, { title: 'Renamed', tags: ['one'], password: 'rotated' })
    assert.equal(updated.title, 'Renamed')
    assert.deepEqual(updated.tags, ['one'])
    assert.equal(registry.resolve(view.id).password, 'rotated')
    assert.equal(changes.at(-1)?.type, 'updated')

    const beforeNoop = updated.updatedAt
    const noop = registry.update(view.id, {})
    assert.equal(noop.updatedAt, beforeNoop)

    const cleared = registry.update(view.id, { password: null, username: null })
    assert.equal(cleared.hasPassword, false)
    assert.equal(cleared.username, null)
    assert.equal(registry.resolve(view.id).password, null)

    unsubscribe()
  })

  it('validates input with a field path and a stable code', () => {
    assert.throws(
      () => registry.create(sampleInput({ port: 0 })),
      (error) => /** @type {{ code?: string, details?: { issues?: Array<{ path: string[] }> } }} */ (error).code === 'proxy/invalid-input'
        && /** @type {{ details: { issues: Array<{ path: string[] }> } }} */ (error).details.issues[0].path[0] === 'port',
    )
    assert.throws(
      () => registry.create(sampleInput({ protocol: 'ftp' })),
      (error) => /** @type {{ code?: string }} */ (error).code === 'proxy/invalid-input',
    )
    assert.throws(
      () => registry.update('missing', { title: 'x' }),
      (error) => /** @type {{ code?: string }} */ (error).code === 'proxy/not-found',
    )
  })

  it('emits one removal event with the removed view', () => {
    const [view] = registry.list()
    /** @type {Array<import('../src/registry.js').ProxyChange>} */
    const changes = []
    const unsubscribe = registry.onChange(change => changes.push(change))
    const removed = registry.remove(view.id)
    unsubscribe()
    assert.equal(removed.id, view.id)
    assert.equal(changes.length, 1)
    assert.equal(changes[0].type, 'removed')
    assert.equal(changes[0].proxy.id, view.id)
    assert.deepEqual(registry.list(), [])
    assert.throws(() => registry.resolve(view.id), (error) => /** @type {{ code?: string }} */ (error).code === 'proxy/not-found')
  })

  it('reopens the same database and key', () => {
    const created = registry.create(sampleInput({ title: 'Persisted' }))
    registry.close()
    const reopened = new ProxyRegistry({ home, env: {} })
    reopened.open()
    try {
      assert.equal(reopened.get(created.id)?.title, 'Persisted')
      assert.equal(reopened.resolve(created.id).password, 's3cret-password')
    } finally {
      reopened.close()
    }
    registry.open()
  })

  it('reports a storage failure instead of throwing from status', () => {
    const blocker = join(home, 'not-a-directory')
    writeFileSync(blocker, 'x', { mode: 0o600 })
    const broken = new ProxyRegistry({ home, dbPath: join(blocker, 'proxy.sqlite'), env: {} })
    assert.throws(() => broken.open())
    broken.markUnavailable(new Error('disk on fire'))
    assert.equal(broken.status().open, false)
    assert.match(String(broken.status().error), /disk on fire/)
    assert.throws(() => broken.list(), (error) => /** @type {{ code?: string }} */ (error).code === 'proxy/storage-unavailable')
  })
})
