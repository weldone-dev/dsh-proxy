/**
 * Shared test fixtures. Every test gets its own DSH home under the OS temp
 * directory, so a run never touches `~/.dsh`.
 */

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * Create a throwaway home directory.
 * @param {string} [prefix] - directory prefix.
 * @returns {string} absolute temp directory.
 */
export function tempHome(prefix = 'dsh-proxy-test-') {
  return mkdtempSync(join(tmpdir(), prefix))
}

/**
 * Remove a throwaway directory tree.
 * @param {string} dir - directory to remove.
 * @returns {void}
 */
export function removeHome(dir) {
  rmSync(dir, { recursive: true, force: true })
}

/**
 * Build one valid create input.
 * @param {Record<string, unknown>} [overrides] - fields to replace.
 * @returns {Record<string, unknown>} the input.
 */
export function sampleInput(overrides = {}) {
  return {
    title: 'Test proxy',
    protocol: 'socks5',
    host: '127.0.0.1',
    port: 1080,
    username: 'user',
    password: 's3cret-password',
    tags: ['test', 'local'],
    ...overrides,
  }
}
