/**
 * Encryption and key-file tests: round-trip, tamper detection, permissions and
 * the environment override.
 */

import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { after, before, describe, it } from 'node:test'

import { SecretBox, decodeKey, loadOrCreateKey } from '../src/secrets.js'
import { removeHome, tempHome } from './helpers.js'

describe('password encryption', () => {
  /** @type {string} */
  let home

  before(() => {
    home = tempHome('dsh-proxy-secrets-')
  })

  after(() => {
    removeHome(home)
  })

  it('generates a 0600 key file once and reloads it', () => {
    const keyFile = join(home, 'proxy.key')
    const first = loadOrCreateKey({ keyFile, keyEnv: 'DSH_PROXY_KEY', env: {} })
    assert.equal(first.source, 'file')
    assert.equal(first.key.length, 32)
    assert.equal(statSync(keyFile).mode & 0o777, 0o600)

    const second = loadOrCreateKey({ keyFile, keyEnv: 'DSH_PROXY_KEY', env: {} })
    assert.deepEqual(second.key, first.key)
    assert.equal(readFileSync(keyFile, 'utf8').trim(), first.key.toString('hex'))
  })

  it('prefers the environment key over the file', () => {
    const keyFile = join(home, 'env.key')
    const envKey = randomBytes(32)
    const loaded = loadOrCreateKey({
      keyFile,
      keyEnv: 'DSH_PROXY_KEY',
      env: { DSH_PROXY_KEY: envKey.toString('base64') },
    })
    assert.equal(loaded.source, 'env')
    assert.deepEqual(loaded.key, envKey)
  })

  it('accepts hex and base64 keys and refuses other lengths', () => {
    const key = randomBytes(32)
    assert.deepEqual(decodeKey(key.toString('hex'), 'hex key'), key)
    assert.deepEqual(decodeKey(key.toString('base64'), 'base64 key'), key)
    assert.throws(() => decodeKey('abcd', 'short key'), /32 bytes/)
  })

  it('round-trips a unicode password and hides the plaintext', () => {
    const box = new SecretBox(randomBytes(32))
    const password = 'p@ss-word-秘密-🙂'
    const payload = box.encrypt(password)
    assert.match(payload, /^v1\./)
    assert.equal(payload.includes(password), false)
    assert.equal(box.decrypt(payload), password)
  })

  it('uses a fresh IV for every encryption', () => {
    const box = new SecretBox(randomBytes(32))
    assert.notEqual(box.encrypt('same'), box.encrypt('same'))
  })

  it('rejects a wrong key and a tampered tag', () => {
    const box = new SecretBox(randomBytes(32))
    const other = new SecretBox(randomBytes(32))
    const payload = box.encrypt('secret')
    assert.throws(() => other.decrypt(payload), /decryption failed/)

    const parts = payload.split('.')
    const tag = Buffer.from(parts[2], 'base64')
    tag[0] ^= 0xff
    parts[2] = tag.toString('base64')
    assert.throws(() => box.decrypt(parts.join('.')), /decryption failed/)
  })

  it('rejects malformed envelopes', () => {
    const box = new SecretBox(randomBytes(32))
    assert.throws(() => box.decrypt('not-a-ciphertext'), /unsupported/)
    assert.throws(() => box.decrypt('v2.a.b.c'), /unsupported/)
  })

  it('does not overwrite an existing key file', () => {
    const keyFile = join(home, 'keep.key')
    writeFileSync(keyFile, randomBytes(32).toString('hex'), { mode: 0o600 })
    const before = readFileSync(keyFile, 'utf8')
    loadOrCreateKey({ keyFile, keyEnv: 'DSH_PROXY_KEY', env: {} })
    assert.equal(readFileSync(keyFile, 'utf8'), before)
  })
})
