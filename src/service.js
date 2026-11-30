/**
 * `proxies` Cordis Service: the host-facing face of the proxy registry.
 *
 * - Service key `proxies`, Remote namespace `proxy`.
 * - CRUD plus `test` and the host-only `resolve`; `resolve` is intentionally
 *   absent from `src/remote-contract.js`, so no Remote caller can read a
 *   password.
 * - Every committed mutation emits `proxy/changed` with the new (or removed)
 *   password-free view.
 *
 * The Service is a thin adapter: all persistence and network work lives in
 * `ProxyRegistry`, which needs no Cordis context and is unit-tested directly.
 *
 * @module dsh-proxy/service
 */

import { TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'

import { ProxyRegistry } from './registry.js'

/** Cordis service key other plugins inject. */
export const SERVICE_KEY = 'proxies'

/** Remote namespace UI consumers mount. */
export const REMOTE_NAMESPACE = 'proxy'

/** Event emitted after every committed create, update or remove. */
export const CHANGE_EVENT = 'proxy/changed'

/**
 * @typedef {import('./registry.js').ProxyView} ProxyView
 * @typedef {import('./registry.js').ProxyConnection} ProxyConnection
 * @typedef {import('./registry.js').ProxyChange} ProxyChange
 */

export class ProxyService extends TypertRemoteService {
  /** @type {ProxyRegistry} */
  registry

  /** @type {Error | undefined} */
  storageError

  /**
   * @param {import('@deepseek-ai/cordis').Context} ctx - owning plugin context.
   * @param {{ home?: string, dbPath?: string, keyFile?: string, env?: Record<string, string | undefined>, testTimeoutMs?: number }} [config] - test and deployment overrides.
   */
  constructor(ctx, config = {}) {
    super(ctx, SERVICE_KEY, { namespace: REMOTE_NAMESPACE })
    this.registry = new ProxyRegistry(config)
    try {
      this.registry.open()
      this.storageError = undefined
    } catch (error) {
      this.storageError = error instanceof Error ? error : new Error(String(error))
      this.registry.markUnavailable(this.storageError)
      console.error(`[dsh-proxy] storage is unavailable: ${this.storageError.message}`)
    }
    this.ctx.effect(() => {
      const unsubscribe = this.registry.onChange(change => {
        try {
          this.ctx.emit(CHANGE_EVENT, change)
        } catch (error) {
          console.error('[dsh-proxy] emitting proxy/changed failed:', error)
        }
      })
      return () => {
        unsubscribe()
        this.registry.close()
      }
    }, 'dsh-proxy: registry and proxy/changed lifetime')
  }

  /**
   * Open state for the plugin's ready log. Never contains key material.
   * @returns {ReturnType<ProxyRegistry['status']>} status snapshot.
   */
  storageStatus() {
    return this.registry.status()
  }

  /**
   * List every proxy as a password-free view.
   * @returns {Promise<ProxyView[]>} views in creation order.
   */
  async list() {
    return this.registry.list()
  }

  /**
   * Read one proxy.
   * @param {string} id - proxy id.
   * @returns {Promise<ProxyView | null>} the view, or null when absent.
   */
  async get(id) {
    return this.registry.get(id)
  }

  /**
   * Create one proxy.
   * @param {import('./validate.js').ProxyInput} input - create input.
   * @returns {Promise<ProxyView>} the created view.
   */
  async create(input) {
    return this.registry.create(input)
  }

  /**
   * Update one proxy.
   * @param {string} id - proxy id.
   * @param {Partial<import('./validate.js').ProxyInput>} patch - fields to change.
   * @returns {Promise<ProxyView>} the updated view.
   */
  async update(id, patch) {
    return this.registry.update(id, patch)
  }

  /**
   * Delete one proxy.
   * @param {string} id - proxy id.
   * @returns {Promise<null>} always null; deletions are broadcast as `proxy/changed`.
   */
  async delete(id) {
    this.registry.remove(id)
    return null
  }

  /**
   * Check one proxy through a real tunnel. An unreachable proxy resolves
   * `{ ok: false, error }` instead of rejecting.
   * @param {string} id - proxy id.
   * @returns {Promise<import('./probe.js').ProxyTestResult>} the check result.
   */
  async test(id) {
    return this.registry.test(id)
  }

  /**
   * Resolve the full connection descriptor, password included.
   *
   * Host-only: no Remote endpoint names this method. Consumers call it at
   * connect time and must not persist or log the returned password.
   * @param {string} id - proxy id.
   * @returns {Promise<ProxyConnection>} the descriptor.
   */
  async resolve(id) {
    return this.registry.resolve(id)
  }
}
