/**
 * Input validation and normalization for proxy records.
 *
 * The same rules guard the Host service and the Remote endpoint, so a value a
 * UI accepts is exactly a value `ctx.proxies` accepts. Every refusal carries a
 * field path; passwords appear in no message.
 *
 * @module dsh-proxy/validate
 */

import { invalidInput } from './errors.js'

/** Protocols a proxy record may use. */
export const PROXY_PROTOCOLS = Object.freeze(['socks5', 'socks5h', 'http', 'https'])

const MAX_TITLE = 200
const MAX_HOST = 255
const MAX_USERNAME = 256
const MAX_PASSWORD = 1024
const MAX_TAGS = 32
const MAX_TAG = 64

/**
 * @typedef {object} ProxyInput
 * @property {string} title - display title.
 * @property {'socks5' | 'socks5h' | 'http' | 'https'} protocol - wire protocol.
 * @property {string} host - host name or IP literal, without brackets.
 * @property {number} port - TCP port, 1-65535.
 * @property {string | null} [username] - optional user name.
 * @property {string | null} [password] - optional password; never returned by read methods.
 * @property {string[]} [tags] - optional labels.
 */

/**
 * Normalize one title.
 * @param {unknown} value - raw value.
 * @returns {string} trimmed title.
 */
export function normalizeTitle(value) {
  if (typeof value !== 'string') invalidInput('title', 'must be a string')
  const title = value.trim()
  if (title.length === 0) invalidInput('title', 'must not be empty')
  if (title.length > MAX_TITLE) invalidInput('title', `must be at most ${String(MAX_TITLE)} characters`)
  return title
}

/**
 * Normalize one protocol.
 * @param {unknown} value - raw value.
 * @returns {'socks5' | 'socks5h' | 'http' | 'https'} the protocol.
 */
export function normalizeProtocol(value) {
  if (typeof value !== 'string' || !PROXY_PROTOCOLS.includes(value)) {
    invalidInput('protocol', `must be one of ${PROXY_PROTOCOLS.join(', ')}`)
  }
  return /** @type {'socks5' | 'socks5h' | 'http' | 'https'} */ (value)
}

/**
 * Normalize one host. Brackets around an IPv6 literal are stripped because
 * `net.connect` and `tls.connect` take the bare address.
 * @param {unknown} value - raw value.
 * @returns {string} the host.
 */
export function normalizeHost(value) {
  if (typeof value !== 'string') invalidInput('host', 'must be a string')
  let host = value.trim()
  if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1)
  if (host.length === 0) invalidInput('host', 'must not be empty')
  if (host.length > MAX_HOST) invalidInput('host', `must be at most ${String(MAX_HOST)} characters`)
  if (/[\s/\\@]/.test(host)) invalidInput('host', 'must not contain whitespace, slashes or @')
  return host
}

/**
 * Normalize one TCP port.
 * @param {unknown} value - raw value.
 * @returns {number} the port.
 */
export function normalizePort(value) {
  if (typeof value !== 'number' || !Number.isInteger(value)) invalidInput('port', 'must be an integer')
  if (value < 1 || value > 65535) invalidInput('port', 'must be between 1 and 65535')
  return value
}

/**
 * Normalize a user name.
 * @param {unknown} value - raw value; `null` clears it.
 * @returns {string | null} trimmed name or null.
 */
export function normalizeUsername(value) {
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') invalidInput('username', 'must be a string or null')
  const username = value.trim()
  if (username.length === 0) return null
  if (username.length > MAX_USERNAME) invalidInput('username', `must be at most ${String(MAX_USERNAME)} characters`)
  return username
}

/**
 * Normalize a password. Passwords are opaque: only length is checked, and the
 * value is never put in an error message.
 * @param {unknown} value - raw value; `null` clears it.
 * @returns {string | null} password or null.
 */
export function normalizePassword(value) {
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') invalidInput('password', 'must be a string or null')
  if (value.length > MAX_PASSWORD) invalidInput('password', `must be at most ${String(MAX_PASSWORD)} characters`)
  return value.length === 0 ? null : value
}

/**
 * Normalize tags: trim, drop duplicates, preserve order.
 * @param {unknown} value - raw value; `null` clears the list.
 * @returns {string[]} normalized tags.
 */
export function normalizeTags(value) {
  if (value === null || value === undefined) return []
  if (!Array.isArray(value)) invalidInput('tags', 'must be an array of strings')
  if (value.length > MAX_TAGS) invalidInput('tags', `must contain at most ${String(MAX_TAGS)} entries`)
  const tags = []
  for (const raw of value) {
    if (typeof raw !== 'string') invalidInput('tags', 'must contain only strings')
    const tag = raw.trim()
    if (tag.length === 0) continue
    if (tag.length > MAX_TAG) invalidInput('tags', `each tag must be at most ${String(MAX_TAG)} characters`)
    if (!tags.includes(tag)) tags.push(tag)
  }
  return tags
}

/**
 * Validate a complete create input.
 * @param {unknown} input - raw create input.
 * @returns {Required<Pick<ProxyInput, 'title' | 'protocol' | 'host' | 'port'>> & { username: string | null, password: string | null, tags: string[] }} normalized record fields.
 */
export function normalizeCreate(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    invalidInput('input', 'must be an object with title, protocol, host and port')
  }
  const record = /** @type {Record<string, unknown>} */ (input)
  return {
    title: normalizeTitle(record.title),
    protocol: normalizeProtocol(record.protocol),
    host: normalizeHost(record.host),
    port: normalizePort(record.port),
    username: normalizeUsername(record.username),
    password: normalizePassword(record.password),
    tags: normalizeTags(record.tags),
  }
}

/**
 * Validate a partial update. Absent and `undefined` fields keep their value;
 * `null` clears a credential, protocol and host cannot be null.
 * @param {unknown} input - raw patch.
 * @returns {{ title?: string, protocol?: string, host?: string, port?: number, username?: string | null, password?: string | null, tags?: string[] }} only the supplied fields.
 */
export function normalizePatch(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    invalidInput('input', 'must be an object with the fields to change')
  }
  const record = /** @type {Record<string, unknown>} */ (input)
  /** @type {Record<string, unknown>} */
  const patch = {}
  if (record.title !== undefined) patch.title = normalizeTitle(record.title)
  if (record.protocol !== undefined) patch.protocol = normalizeProtocol(record.protocol)
  if (record.host !== undefined) patch.host = normalizeHost(record.host)
  if (record.port !== undefined) patch.port = normalizePort(record.port)
  if (record.username !== undefined) patch.username = normalizeUsername(record.username)
  if (record.password !== undefined) patch.password = normalizePassword(record.password)
  if (record.tags !== undefined) patch.tags = normalizeTags(record.tags)
  return patch
}

/**
 * Validate a stored record after merging a patch.
 * @param {{ title: string, protocol: string, host: string, port: number }} record - merged values.
 * @returns {{ title: string, protocol: string, host: string, port: number }} validated values.
 */
export function validateRecord(record) {
  return {
    title: normalizeTitle(record.title),
    protocol: normalizeProtocol(record.protocol),
    host: normalizeHost(record.host),
    port: normalizePort(record.port),
  }
}
