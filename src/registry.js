/**
 * Proxy registry: CRUD over encrypted SQLite records plus health checks.
 *
 * The registry owns every side effect (database, key, network probe) and knows
 * nothing about Cordis, so it is directly testable. `ctx.proxies` is a thin
 * Service over this object: it adds the Cordis service key, the Typert binding
 * and the `proxy/changed` event.
 *
 * Passwords only exist here in plaintext for the duration of a call: `create`
 * and `update` encrypt immediately, `resolve` decrypts on demand, and every
 * public read path builds a view with `hasPassword` instead.
 *
 * @module dsh-proxy/registry
 */

import { randomUUID } from 'node:crypto'

import { PROXY_ERROR_CODES, proxyError } from './errors.js'
import { proxyPaths } from './paths.js'
import { testProxy, DEFAULT_TEST_TIMEOUT_MS } from './probe.js'
import { SecretBox, loadOrCreateKey } from './secrets.js'
import { ProxyStore } from './store.js'
import { normalizeCreate, normalizePatch, validateRecord } from './validate.js'

/** Environment variable that overrides the health-check budget. */
export const TEST_TIMEOUT_ENV = 'DSH_PROXY_TEST_TIMEOUT_MS'

/**
 * @typedef {object} ProxyView
 * @property {string} id
 * @property {string} title
 * @property {'socks5' | 'socks5h' | 'http' | 'https'} protocol
 * @property {string} host
 * @property {number} port
 * @property {string | null} username
 * @property {string[]} tags
 * @property {boolean} hasPassword
 * @property {string} createdAt
 * @property {string} updatedAt
 */

/**
 * @typedef {object} ProxyConnection
 * @property {string} id
 * @property {string} title
 * @property {'socks5' | 'socks5h' | 'http' | 'https'} protocol
 * @property {string} host
 * @property {number} port
 * @property {string | null} username
 * @property {string | null} password
 * @property {string[]} tags
 */

/**
 * @typedef {object} ProxyChange
 * @property {'created' | 'updated' | 'removed'} type
 * @property {string} id
 * @property {ProxyView} proxy - view after the mutation, or the removed view.
 */

/**
 * Project a stored record to the public, password-free view.
 * @param {import('./store.js').ProxyRecord} record - stored record.
 * @returns {ProxyView} the public view.
 */
export function toView(record) {
  return {
    id: record.id,
    title: record.title,
    protocol: record.protocol,
    host: record.host,
    port: record.port,
    username: record.username,
    tags: [...record.tags],
    hasPassword: record.passwordCipher !== null,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  }
}

/**
 * Read the health-check budget from the environment.
 * @param {Record<string, string | undefined>} env - environment mapping.
 * @returns {number} timeout in milliseconds.
 */
function testTimeout(env) {
  const raw = env[TEST_TIMEOUT_ENV]?.trim()
  if (raw === undefined || raw === '') return DEFAULT_TEST_TIMEOUT_MS
  const value = Number(raw)
  return Number.isFinite(value) && value > 0 ? value : DEFAULT_TEST_TIMEOUT_MS
}

/**
 * One proxy registry backed by one SQLite file and one key.
 */
export class ProxyRegistry {
  /** @type {ReturnType<typeof proxyPaths>} */
  paths

  /** @type {ProxyStore} */
  #store

  /** @type {SecretBox | undefined} */
  #box

  /** @type {string | undefined} */
  #secretError

  /** @type {Error | undefined} */
  #openError

  /** @type {boolean} */
  #open = false

  /** @type {Set<(change: ProxyChange) => void>} */
  #listeners = new Set()

  /** @type {Record<string, string | undefined>} */
  #env

  /**
   * @param {{ home?: string, dbPath?: string, keyFile?: string, env?: Record<string, string | undefined>, testTimeoutMs?: number }} [options] - path, secret and probe overrides.
   */
  constructor(options = {}) {
    this.#env = options.env ?? process.env
    this.paths = proxyPaths(options)
    this.#store = new ProxyStore({ dbPath: this.paths.dbPath })
    /** @type {'env' | 'file' | 'unavailable'} */
    this.keySource = 'unavailable'
    /** @type {number | undefined} */
    this.testTimeoutMs = options.testTimeoutMs
  }

  /**
   * Open the database and the key. The database is opened even when the key is
   * unusable: metadata operations keep working, while every operation that
   * needs a password reports `proxy/secret-unavailable`.
   * @returns {this} the open registry.
   * @throws {Error} when the database cannot be opened.
   */
  open() {
    if (this.#open) return this
    this.#store.open()
    try {
      const { key, source } = loadOrCreateKey({
        keyFile: this.paths.keyFile,
        keyEnv: this.paths.keyEnv,
        env: this.#env,
      })
      this.#box = new SecretBox(key)
      this.keySource = source
      this.#secretError = undefined
    } catch (error) {
      this.#box = undefined
      this.keySource = 'unavailable'
      this.#secretError = error instanceof Error ? error.message : String(error)
    }
    this.#open = true
    return this
  }

  /**
   * Close the database. Idempotent.
   * @returns {void}
   */
  close() {
    this.#store.close()
    this.#open = false
  }

  /**
   * Open state for logs and diagnostics. Never includes key material or passwords.
   * @returns {{ open: boolean, dbPath: string, keyFile: string, keySource: string, secretError?: string, error?: string }} status.
   */
  status() {
    return {
      open: this.#open,
      dbPath: this.paths.dbPath,
      keyFile: this.paths.keyFile,
      keySource: this.keySource ?? 'unavailable',
      ...(this.#secretError === undefined ? {} : { secretError: this.#secretError }),
      ...(this.#openError === undefined ? {} : { error: this.#openError.message }),
    }
  }

  /**
   * Record an open failure reported by the owning Service.
   * @param {unknown} error - caught open failure.
   * @returns {void}
   */
  markUnavailable(error) {
    this.#openError = error instanceof Error ? error : new Error(String(error))
  }

  /**
   * Require an open registry.
   * @returns {void}
   */
  #requireOpen() {
    if (this.#open) return
    throw proxyError(
      PROXY_ERROR_CODES.STORAGE_UNAVAILABLE,
      this.#openError === undefined
        ? 'storage is not open'
        : `storage is unavailable: ${this.#openError.message}`,
    )
  }

  /**
   * Require the secret box.
   * @returns {SecretBox} the box.
   */
  #requireBox() {
    if (this.#box !== undefined) return this.#box
    throw proxyError(
      PROXY_ERROR_CODES.SECRET_UNAVAILABLE,
      this.#secretError === undefined
        ? 'the password key is unavailable'
        : `the password key is unavailable: ${this.#secretError}`,
    )
  }

  /**
   * Subscribe to committed changes.
   * @param {(change: ProxyChange) => void} listener - receives one change per mutation.
   * @returns {() => void} the unsubscriber.
   */
  onChange(listener) {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  /**
   * Notify listeners after a committed mutation. A throwing listener is
   * contained: the write is already durable and must not become an error.
   * @param {ProxyChange} change - the change.
   * @returns {void}
   */
  #notify(change) {
    for (const listener of [...this.#listeners]) {
      try {
        listener(change)
      } catch (error) {
        console.error('[dsh-proxy] a proxy/changed listener threw:', error)
      }
    }
  }

  /**
   * List every proxy as a password-free view, in creation order.
   * @returns {ProxyView[]} views.
   */
  list() {
    this.#requireOpen()
    return this.#store.list().map(toView)
  }

  /**
   * Read one proxy as a password-free view.
   * @param {string} id - proxy id.
   * @returns {ProxyView | null} the view, or null when absent.
   */
  get(id) {
    this.#requireOpen()
    const record = this.#store.get(id)
    return record === null ? null : toView(record)
  }

  /**
   * Create one proxy.
   * @param {import('./validate.js').ProxyInput} input - create input.
   * @returns {ProxyView} the created view.
   */
  create(input) {
    this.#requireOpen()
    const normalized = normalizeCreate(input)
    const now = new Date().toISOString()
    const record = {
      id: randomUUID(),
      title: normalized.title,
      protocol: normalized.protocol,
      host: normalized.host,
      port: normalized.port,
      username: normalized.username,
      passwordCipher: normalized.password === null ? null : this.#requireBox().encrypt(normalized.password),
      tags: normalized.tags,
      createdAt: now,
      updatedAt: now,
    }
    this.#store.insert(record)
    const view = toView(record)
    this.#notify({ type: 'created', id: record.id, proxy: view })
    return view
  }

  /**
   * Update one proxy. Omitting a field keeps it; `null` clears `username` or
   * `password`; supplying a password rotates it.
   * @param {string} id - proxy id.
   * @param {Partial<import('./validate.js').ProxyInput>} patch - fields to change.
   * @returns {ProxyView} the updated view.
   */
  update(id, patch) {
    this.#requireOpen()
    const current = this.#store.get(id)
    if (current === null) throw notFound(id)
    const normalized = normalizePatch(patch)
    const merged = validateRecord({
      title: normalized.title ?? current.title,
      protocol: normalized.protocol ?? current.protocol,
      host: normalized.host ?? current.host,
      port: normalized.port ?? current.port,
    })
    const username = normalized.username === undefined ? current.username : normalized.username
    let passwordCipher = current.passwordCipher
    if (normalized.password !== undefined) {
      passwordCipher = normalized.password === null ? null : this.#requireBox().encrypt(normalized.password)
    }
    const tags = normalized.tags === undefined ? current.tags : normalized.tags
    const changed = merged.title !== current.title
      || merged.protocol !== current.protocol
      || merged.host !== current.host
      || merged.port !== current.port
      || username !== current.username
      || passwordCipher !== current.passwordCipher
      || !sameTags(tags, current.tags)
    if (!changed) return toView(current)
    const record = {
      ...current,
      ...merged,
      username,
      passwordCipher,
      tags,
      updatedAt: new Date().toISOString(),
    }
    this.#store.replace(record)
    const view = toView(record)
    this.#notify({ type: 'updated', id, proxy: view })
    return view
  }

  /**
   * Remove one proxy.
   * @param {string} id - proxy id.
   * @returns {ProxyView} the removed view.
   */
  remove(id) {
    this.#requireOpen()
    const current = this.#store.get(id)
    if (current === null) throw notFound(id)
    this.#store.delete(id)
    const view = toView(current)
    this.#notify({ type: 'removed', id, proxy: view })
    return view
  }

  /**
   * Resolve the full connection descriptor, including the password. Host-only:
   * this endpoint is deliberately absent from the Remote contract.
   * @param {string} id - proxy id.
   * @returns {ProxyConnection} the connection descriptor.
   */
  resolve(id) {
    this.#requireOpen()
    const record = this.#store.get(id)
    if (record === null) throw notFound(id)
    return {
      id: record.id,
      title: record.title,
      protocol: record.protocol,
      host: record.host,
      port: record.port,
      username: record.username,
      password: decryptPassword(record, this.#requireBox()),
      tags: [...record.tags],
    }
  }

  /**
   * Check one proxy. An unreachable or misconfigured proxy yields
   * `{ ok: false, error }`; only an unknown id fails the call.
   * @param {string} id - proxy id.
   * @returns {Promise<{ ok: boolean, latencyMs: number, exitIp?: string, error?: string }>} the check result.
   */
  async test(id) {
    this.#requireOpen()
    /** @type {ProxyConnection} */
    let connection
    try {
      connection = this.resolve(id)
    } catch (error) {
      if (error instanceof Error && /** @type {{ code?: string }} */ (error).code === PROXY_ERROR_CODES.SECRET_UNAVAILABLE) {
        return { ok: false, latencyMs: 0, error: error.message }
      }
      throw error
    }
    return testProxy(connection, {
      timeoutMs: this.testTimeoutMs ?? testTimeout(this.#env),
    })
  }
}

/**
 * Decrypt one record's password.
 * @param {import('./store.js').ProxyRecord} record - stored record.
 * @param {SecretBox} box - the secret box.
 * @returns {string | null} the password, or null when absent.
 */
function decryptPassword(record, box) {
  if (record.passwordCipher === null) return null
  try {
    return box.decrypt(record.passwordCipher)
  } catch (error) {
    throw proxyError(
      PROXY_ERROR_CODES.SECRET_UNAVAILABLE,
      error instanceof Error ? error.message : String(error),
      { id: record.id },
    )
  }
}

/**
 * Compare two tag lists.
 * @param {readonly string[]} left - first list.
 * @param {readonly string[]} right - second list.
 * @returns {boolean} whether both lists are equal in order.
 */
function sameTags(left, right) {
  return left.length === right.length && left.every((tag, index) => tag === right[index])
}

/**
 * The not-found failure for one id.
 * @param {string} id - missing id.
 * @returns {import('@deepseek-ai/dsh-typert-protocol').RemoteError} the failure.
 */
function notFound(id) {
  return proxyError(PROXY_ERROR_CODES.NOT_FOUND, `no proxy with id ${JSON.stringify(id)}`, { id })
}
