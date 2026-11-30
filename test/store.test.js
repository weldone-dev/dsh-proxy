/**
 * SQLite store tests: schema creation, CRUD, persistence and file permissions.
 */

import assert from 'node:assert/strict'
import { statSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { after, before, describe, it } from 'node:test'

import { proxyPaths } from '../src/paths.js'
import { ProxyStore } from '../src/store.js'
import { removeHome, tempHome } from './helpers.js'

/**
 * Build one stored record.
 * @param {string} id - record id.
 * @param {Partial<import('../src/store.js').ProxyRecord>} [overrides] - fields to replace.
 * @returns {import('../src/store.js').ProxyRecord} the record.
 */
function record(id, overrides = {}) {
  return {
    id,
    title: `Proxy ${id}`,
    protocol: 'socks5',
    host: '127.0.0.1',
    port: 1080,
    username: 'user',
    passwordCipher: 'v1.aaaa.bbbb.cccc',
    tags: ['a', 'b'],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

describe('proxy store', () => {
  /** @type {string} */
  let home
  /** @type {string} */
  let dbPath

  before(() => {
    home = tempHome('dsh-proxy-store-')
    dbPath = proxyPaths({ home }).dbPath
  })

  after(() => {
    removeHome(home)
  })

  it('creates the schema and a 0600 database file', () => {
    const store = new ProxyStore({ dbPath })
    store.open()
    assert.equal(store.count(), 0)
    assert.equal(statSync(dbPath).mode & 0o777, 0o600)
    store.close()
  })

  it('persists CRUD across reopen', () => {
    const store = new ProxyStore({ dbPath })
    store.open()
    store.insert(record('one'))
    store.insert(record('two', {
      createdAt: '2026-01-02T00:00:00.000Z',
      tags: [],
      username: null,
      passwordCipher: null,
    }))
    assert.deepEqual(store.list().map(item => item.id), ['one', 'two'])
    assert.deepEqual(store.get('one')?.tags, ['a', 'b'])
    assert.equal(store.get('two')?.passwordCipher, null)
    assert.equal(store.get('missing'), null)
    store.close()

    const reopened = new ProxyStore({ dbPath })
    reopened.open()
    assert.equal(reopened.count(), 2)
    const updated = { ...record('one'), title: 'Renamed', tags: ['c'], updatedAt: '2026-02-01T00:00:00.000Z' }
    assert.equal(reopened.replace(updated), true)
    assert.equal(reopened.get('one')?.title, 'Renamed')
    assert.deepEqual(reopened.get('one')?.tags, ['c'])
    assert.equal(reopened.delete('one'), true)
    assert.equal(reopened.delete('one'), false)
    assert.deepEqual(reopened.list().map(item => item.id), ['two'])
    reopened.close()
  })

  it('rejects a newer schema version', () => {
    const versioned = join(home, 'future.sqlite')
    const db = new DatabaseSync(versioned)
    db.exec('PRAGMA user_version = 99')
    db.close()
    const store = new ProxyStore({ dbPath: versioned })
    assert.throws(() => store.open(), /newer than/)
    store.close()
  })
})
