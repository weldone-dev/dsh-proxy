/**
 * Password encryption at rest.
 *
 * Passwords are encrypted with AES-256-GCM before they reach SQLite. The
 * 32-byte key comes from `$DSH_PROXY_KEY` when that variable is non-empty, else
 * from `$DSH_HOME/proxy.key`, which is generated on first use and kept at mode
 * `0600`. A record's ciphertext carries its own IV and authentication tag, so a
 * key rotation is observable as a decryption failure rather than silent
 * corruption.
 *
 * Ciphertext format: `v1.<iv-base64>.<tag-base64>.<ciphertext-base64>`.
 *
 * @module dsh-proxy/secrets
 */

import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

/** Node cipher name; GCM supplies authenticity and confidentiality together. */
const ALGORITHM = 'aes-256-gcm'

/** AES-256 key length in bytes. */
export const KEY_BYTES = 32

const IV_BYTES = 12
const TAG_BYTES = 16
const PREFIX = 'v1'

/**
 * Decode a key from hex or base64 text.
 * @param {string} text - key material.
 * @param {string} source - label used in the error message, never the value.
 * @returns {Buffer} the 32-byte key.
 */
export function decodeKey(text, source) {
  const trimmed = text.trim()
  if (trimmed.length === 0) throw new Error(`dsh-proxy: ${source} is empty`)
  const key = /^[0-9a-fA-F]{64}$/.test(trimmed)
    ? Buffer.from(trimmed, 'hex')
    : Buffer.from(trimmed, 'base64')
  if (key.length !== KEY_BYTES) {
    throw new Error(`dsh-proxy: ${source} must provide ${String(KEY_BYTES)} bytes as 64 hex characters or base64`)
  }
  return key
}

/**
 * Load the key from the environment or the key file, generating the file on
 * first use. The environment wins, which also lets a deployment inject a
 * secret without writing key material to disk.
 * @param {{ keyFile: string, keyEnv: string, env?: Record<string, string | undefined> }} options - key file, env name and environment.
 * @returns {{ key: Buffer, source: 'env' | 'file' }} the key material and where it came from.
 */
export function loadOrCreateKey({ keyFile, keyEnv, env = process.env }) {
  const fromEnv = env[keyEnv]?.trim()
  if (fromEnv) return { key: decodeKey(fromEnv, keyEnv), source: 'env' }

  try {
    return { key: decodeKey(readFileSync(keyFile, 'utf8'), keyFile), source: 'file' }
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'ENOENT') throw error
  }

  mkdirSync(dirname(keyFile), { recursive: true, mode: 0o700 })
  const key = randomBytes(KEY_BYTES)
  try {
    writeFileSync(keyFile, `${key.toString('hex')}\n`, { mode: 0o600, flag: 'wx' })
  } catch (error) {
    // Another process won the creation race; its key is the durable one.
    if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'EEXIST') throw error
    return { key: decodeKey(readFileSync(keyFile, 'utf8'), keyFile), source: 'file' }
  }
  chmodSync(keyFile, 0o600)
  return { key, source: 'file' }
}

/**
 * AES-256-GCM envelope around one password.
 */
export class SecretBox {
  /** @type {Buffer} */
  #key

  /**
   * @param {Buffer} key - exactly 32 bytes.
   */
  constructor(key) {
    if (!Buffer.isBuffer(key) || key.length !== KEY_BYTES) {
      throw new Error(`dsh-proxy: secret box requires a ${String(KEY_BYTES)}-byte key`)
    }
    this.#key = key
  }

  /**
   * Encrypt one password.
   * @param {string} plaintext - password to protect.
   * @returns {string} the versioned ciphertext envelope.
   */
  encrypt(plaintext) {
    const iv = randomBytes(IV_BYTES)
    const cipher = createCipheriv(ALGORITHM, this.#key, iv)
    const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
    const tag = cipher.getAuthTag()
    return [PREFIX, iv.toString('base64'), tag.toString('base64'), ciphertext.toString('base64')].join('.')
  }

  /**
   * Decrypt one password envelope.
   * @param {string} payload - envelope produced by {@link encrypt}.
   * @returns {string} the plaintext password.
   * @throws {Error} when the envelope is malformed or authentication fails.
   */
  decrypt(payload) {
    if (typeof payload !== 'string') throw new Error('dsh-proxy: password ciphertext is not a string')
    const parts = payload.split('.')
    if (parts.length !== 4 || parts[0] !== PREFIX) {
      throw new Error('dsh-proxy: unsupported password ciphertext format')
    }
    const iv = Buffer.from(parts[1], 'base64')
    const tag = Buffer.from(parts[2], 'base64')
    const ciphertext = Buffer.from(parts[3], 'base64')
    if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) {
      throw new Error('dsh-proxy: password ciphertext has an invalid IV or tag')
    }
    try {
      const decipher = createDecipheriv(ALGORITHM, this.#key, iv)
      decipher.setAuthTag(tag)
      return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8')
    } catch (error) {
      throw new Error('dsh-proxy: password decryption failed (wrong DSH_PROXY_KEY or corrupted record)', { cause: error })
    }
  }
}
