/**
 * Filesystem layout for the durable proxy registry.
 *
 * The registry keeps user data under the DeepSeek Harness home with the same
 * precedence the harness itself documents: an explicit override, then
 * `$DSH_HOME`, then `~/.dsh`. The layout is intentionally boring so an operator
 * can back up, inspect and restore one directory tree.
 *
 * @module dsh-proxy/paths
 */

import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

/** Environment variable that overrides the default DeepSeek Harness home. */
export const DSH_HOME_ENV = 'DSH_HOME'

/** Environment variable that supplies the 32-byte password key instead of the key file. */
export const KEY_ENV = 'DSH_PROXY_KEY'

/** Directory under the harness home that holds durable stores. */
export const STORAGE_DIR = 'storages'

/** SQLite file name of the proxy registry. */
export const DATABASE_FILE = 'proxy.sqlite'

/** File name of the generated 32-byte password key. */
export const KEY_FILE = 'proxy.key'

/**
 * Resolve the DeepSeek Harness home with the documented precedence.
 * @param {string | undefined} configured - explicit home override, highest precedence.
 * @param {Record<string, string | undefined>} [env] - environment mapping; defaults to `process.env`.
 * @returns {string} normalized absolute home path.
 */
export function resolveDshHome(configured, env = process.env) {
  const explicit = typeof configured === 'string' ? configured.trim() : ''
  const fromEnv = env[DSH_HOME_ENV]?.trim() ?? ''
  return resolve(explicit || fromEnv || join(homedir(), '.dsh'))
}

/**
 * Resolve every path the registry owns.
 * @param {{ home?: string, dbPath?: string, keyFile?: string }} [options] - path overrides.
 * @returns {{ home: string, dbPath: string, keyFile: string, keyEnv: string }} absolute paths plus the key variable name.
 */
export function proxyPaths(options = {}) {
  const home = resolveDshHome(options.home)
  return {
    home,
    dbPath: options.dbPath ? resolve(options.dbPath) : join(home, STORAGE_DIR, DATABASE_FILE),
    keyFile: options.keyFile ? resolve(options.keyFile) : join(home, KEY_FILE),
    keyEnv: KEY_ENV,
  }
}
