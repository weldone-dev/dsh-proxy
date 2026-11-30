/**
 * SQLite persistence for proxy records.
 *
 * Uses Node's built-in `node:sqlite`, so the bundle adds no native dependency
 * to the profile. The schema is created on first open and versioned with
 * `PRAGMA user_version`; WAL keeps a short-lived second process (a verification
 * instance, a CLI) from blocking the running Web Host.
 *
 * This module stores ciphertext and never sees a plaintext password.
 *
 * @module dsh-proxy/store
 */

import { chmodSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

/** Current on-disk schema version. */
export const SCHEMA_VERSION = 1

const CREATE_SCHEMA = `
CREATE TABLE IF NOT EXISTS proxies (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  protocol TEXT NOT NULL,
  host TEXT NOT NULL,
  port INTEGER NOT NULL,
  username TEXT,
  password_cipher TEXT,
  tags TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS proxies_created_at ON proxies (created_at, id);
`

/**
 * @typedef {object} ProxyRecord
 * @property {string} id
 * @property {string} title
 * @property {'socks5' | 'socks5h' | 'http' | 'https'} protocol
 * @property {string} host
 * @property {number} port
 * @property {string | null} username
 * @property {string | null} passwordCipher
 * @property {string[]} tags
 * @property {string} createdAt
 * @property {string} updatedAt
 */

/**
 * Parse the tags column.
 * @param {unknown} text - stored JSON text.
 * @returns {string[]} tags, empty for malformed content.
 */
function parseTags(text) {
  try {
    const value = JSON.parse(String(text))
    return Array.isArray(value) ? value.filter(tag => typeof tag === 'string') : []
  } catch {
    return []
  }
}

/**
 * Map one row to a record.
 * @param {Record<string, unknown>} row - SQLite row.
 * @returns {ProxyRecord} the record.
 */
function toRecord(row) {
  return {
    id: String(row.id),
    title: String(row.title),
    protocol: /** @type {ProxyRecord['protocol']} */ (String(row.protocol)),
    host: String(row.host),
    port: Number(row.port),
    username: row.username === null || row.username === undefined ? null : String(row.username),
    passwordCipher: row.password_cipher === null || row.password_cipher === undefined ? null : String(row.password_cipher),
    tags: parseTags(row.tags),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  }
}

/**
 * One open proxy database.
 */
export class ProxyStore {
  /** @type {string} */
  dbPath

  /** @type {DatabaseSync | undefined} */
  #db

  /**
   * @param {{ dbPath: string }} options - absolute database file path.
   */
  constructor({ dbPath }) {
    this.dbPath = dbPath
  }

  /** Whether the database is open. */
  get isOpen() {
    return this.#db !== undefined
  }

  /**
   * Open the database and create the schema when it is absent.
   * @returns {this} the open store.
   */
  open() {
    if (this.#db !== undefined) return this
    mkdirSync(dirname(this.dbPath), { recursive: true, mode: 0o700 })
    const db = new DatabaseSync(this.dbPath)
    try {
      db.exec('PRAGMA journal_mode = WAL')
      db.exec('PRAGMA synchronous = NORMAL')
      db.exec('PRAGMA busy_timeout = 5000')
      db.exec('PRAGMA foreign_keys = ON')
      db.exec(CREATE_SCHEMA)
      const row = /** @type {{ user_version: number }} */ (db.prepare('PRAGMA user_version').get())
      const version = Number(row.user_version)
      if (version > SCHEMA_VERSION) {
        throw new Error(`dsh-proxy: database schema version ${String(version)} is newer than ${String(SCHEMA_VERSION)}`)
      }
      if (version < SCHEMA_VERSION) db.exec(`PRAGMA user_version = ${String(SCHEMA_VERSION)}`)
    } catch (error) {
      db.close()
      throw error
    }
    this.#db = db
    this.#secureFiles()
    return this
  }

  /**
   * Restrict the database and its WAL sidecars to the owner.
   * @returns {void}
   */
  #secureFiles() {
    for (const file of [this.dbPath, `${this.dbPath}-wal`, `${this.dbPath}-shm`]) {
      try {
        chmodSync(file, 0o600)
      } catch (error) {
        if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'ENOENT') throw error
      }
    }
  }

  /**
   * The open database.
   * @returns {DatabaseSync} the connection.
   * @throws {Error} when the store was never opened.
   */
  #require() {
    if (this.#db === undefined) throw new Error('dsh-proxy: database is not open')
    return this.#db
  }

  /**
   * List every record in creation order.
   * @returns {ProxyRecord[]} records.
   */
  list() {
    const rows = this.#require()
      .prepare('SELECT * FROM proxies ORDER BY created_at ASC, id ASC')
      .all()
    return rows.map(row => toRecord(/** @type {Record<string, unknown>} */ (row)))
  }

  /**
   * Read one record.
   * @param {string} id - record id.
   * @returns {ProxyRecord | null} the record, or null when absent.
   */
  get(id) {
    const row = this.#require().prepare('SELECT * FROM proxies WHERE id = ?').get(id)
    return row === undefined ? null : toRecord(/** @type {Record<string, unknown>} */ (row))
  }

  /**
   * Insert one record.
   * @param {ProxyRecord} record - complete record.
   * @returns {void}
   */
  insert(record) {
    this.#require().prepare(`
      INSERT INTO proxies (id, title, protocol, host, port, username, password_cipher, tags, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      record.id,
      record.title,
      record.protocol,
      record.host,
      record.port,
      record.username,
      record.passwordCipher,
      JSON.stringify(record.tags),
      record.createdAt,
      record.updatedAt,
    )
    this.#secureFiles()
  }

  /**
   * Replace every mutable field of one record.
   * @param {ProxyRecord} record - record with the same id.
   * @returns {boolean} whether a row changed.
   */
  replace(record) {
    const result = this.#require().prepare(`
      UPDATE proxies
      SET title = ?, protocol = ?, host = ?, port = ?, username = ?, password_cipher = ?, tags = ?, updated_at = ?
      WHERE id = ?
    `).run(
      record.title,
      record.protocol,
      record.host,
      record.port,
      record.username,
      record.passwordCipher,
      JSON.stringify(record.tags),
      record.updatedAt,
      record.id,
    )
    this.#secureFiles()
    return Number(result.changes) > 0
  }

  /**
   * Delete one record.
   * @param {string} id - record id.
   * @returns {boolean} whether a row was removed.
   */
  delete(id) {
    const result = this.#require().prepare('DELETE FROM proxies WHERE id = ?').run(id)
    this.#secureFiles()
    return Number(result.changes) > 0
  }

  /**
   * Count stored records.
   * @returns {number} row count.
   */
  count() {
    const row = /** @type {{ count: number }} */ (this.#require().prepare('SELECT COUNT(*) AS count FROM proxies').get())
    return Number(row.count)
  }

  /**
   * Close the database. Idempotent.
   * @returns {void}
   */
  close() {
    if (this.#db === undefined) return
    this.#db.close()
    this.#db = undefined
  }
}
