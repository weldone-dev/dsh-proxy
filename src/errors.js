/**
 * Domain errors of the proxy registry.
 *
 * Business failures are `RemoteError`s: the Host Gateway encodes them with
 * their stable code and details, so a Remote caller sees the same code it
 * would get in-process instead of a folded `gateway/internal`. Codes are
 * documented in README.md and docs/implementation.md; TypeScript consumers can
 * merge them into `RemoteErrorDetailsMap` if they want exhaustive switching.
 *
 * @module dsh-proxy/errors
 */

import { RemoteError } from '@deepseek-ai/dsh-typert-protocol'

/** Stable failure codes this package throws. */
export const PROXY_ERROR_CODES = Object.freeze({
  /** No proxy record has the requested id. */
  NOT_FOUND: 'proxy/not-found',
  /** The input failed field validation; `details.issues` lists the fields. */
  INVALID_INPUT: 'proxy/invalid-input',
  /** The SQLite store or the key could not be opened; mutations and reads fail. */
  STORAGE_UNAVAILABLE: 'proxy/storage-unavailable',
  /** A stored password could not be decrypted (wrong or rotated key, corrupted row). */
  SECRET_UNAVAILABLE: 'proxy/secret-unavailable',
})

/**
 * Build one Remote-safe domain error.
 * @param {string} code - one of {@link PROXY_ERROR_CODES}.
 * @param {string} message - human diagnostic; never includes a password.
 * @param {Record<string, unknown>} [details] - JSON details sent to the caller.
 * @returns {RemoteError} the error to throw.
 */
export function proxyError(code, message, details = {}) {
  return new RemoteError(code, `dsh-proxy: ${message}`, details)
}

/**
 * Refuse one invalid field with a `proxy/invalid-input` failure.
 * @param {string} field - dotted field path.
 * @param {string} message - what is wrong.
 * @returns {never} always throws.
 */
export function invalidInput(field, message) {
  throw proxyError(PROXY_ERROR_CODES.INVALID_INPUT, `${field}: ${message}`, {
    issues: [{ path: [field], message }],
  })
}
