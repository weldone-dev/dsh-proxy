/**
 * dsh-proxy Host entry.
 *
 * A dual-face bundle. The Host face owns the `proxies` Cordis Service, the
 * encrypted SQLite registry behind it, and the `proxy` Typert Remote namespace.
 * The Web face (`client.js`, built from `src/client/`) adds the sidebar
 * **Прокси** panel and mounts the same Remote contribution. There is no
 * Telegram knowledge in either face.
 *
 * Load shape:
 * - `ctx.typert.register(TYPERT)` publishes six strict Remote endpoints built
 *   from `src/remote-contract.js` (the same spec a consumer's client bundle can
 *   reuse);
 * - `new ProxyService(ctx)` registers `ctx.proxies` and opens the durable store.
 *
 * See README.md for the service contract and docs/implementation.md for the
 * decisions and limitations.
 */

import { createTypertRemoteInfo } from '@deepseek-ai/dsh-typert-protocol'
import { z } from 'zod'

import { PACKAGE, remoteSpec } from './src/remote-contract.js'
import { ProxyService, REMOTE_NAMESPACE } from './src/service.js'

export const name = 'dsh-proxy'

/** The Host contributes strict Typert descriptors, so the registry must exist. */
export const inject = ['typert']

/** Host-face contribution; `remoteSpec` is shared with any client artifact. */
const info = createTypertRemoteInfo(remoteSpec, z)

export const TYPERT = {
  package: PACKAGE,
  face: 'host',
  schemas: [],
  get invocations() {
    return info.descriptors
  },
  model: {
    services: [],
    events: [],
    objects: [],
  },
}

/**
 * @param {import('@deepseek-ai/cordis').Context} ctx
 */
export function apply(ctx) {
  ctx.typert.register(TYPERT)
  const service = new ProxyService(ctx)
  const status = service.storageStatus()
  const endpoints = info.descriptors.length
  const keyLabel = status.keySource === 'env' ? 'env:DSH_PROXY_KEY' : status.keyFile
  if (status.error !== undefined) {
    console.error(`[dsh-proxy] service "proxies" loaded without storage: ${status.error}`)
  } else {
    console.log(
      `[dsh-proxy] service "proxies" ready; remote namespace "${REMOTE_NAMESPACE}" exposes ${String(endpoints)} methods; `
      + `database=${status.dbPath}; key=${keyLabel}`,
    )
  }
  if (status.secretError !== undefined) {
    console.error(`[dsh-proxy] password encryption is unavailable: ${status.secretError}`)
  }
}
