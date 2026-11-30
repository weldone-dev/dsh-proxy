/**
 * Proxy health checks.
 *
 * A check proves the proxy can carry a real tunnel, not merely that its port is
 * open: HTTP and HTTPS proxies must answer `CONNECT`, SOCKS5 proxies must
 * complete greeting, optional RFC 1929 authentication and the CONNECT command.
 * Once the tunnel exists the check tries to read the exit IP through it; that
 * part is best effort, because a proxy that filters `api.ipify.org` is still a
 * working proxy.
 *
 * Everything is raw `net`/`tls`/`node:dns`, so the package needs no HTTP client
 * dependency and no proxy-aware dispatcher. The caller receives
 * `{ ok, latencyMs, exitIp?, error? }`; an unreachable or misconfigured proxy
 * never throws.
 *
 * @module dsh-proxy/probe
 */

import { lookup } from 'node:dns/promises'
import { connect as netConnect, isIP } from 'node:net'
import { connect as tlsConnect } from 'node:tls'

/** Default budget for the whole check, in milliseconds. */
export const DEFAULT_TEST_TIMEOUT_MS = 8000

/** Default exit-IP endpoint; plain text, small response, TLS. */
export const DEFAULT_EXIT_IP_TARGET = Object.freeze({
  host: 'api.ipify.org',
  port: 443,
  tls: true,
  path: '/?format=text',
})

const MAX_HEADER_BYTES = 32 * 1024
const MAX_BODY_BYTES = 64 * 1024
const USER_AGENT = 'dsh-proxy/0.1'

/** Human labels for SOCKS5 reply codes. */
const SOCKS5_ERRORS = Object.freeze({
  0x01: 'general SOCKS server failure',
  0x02: 'connection not allowed by ruleset',
  0x03: 'network unreachable',
  0x04: 'host unreachable',
  0x05: 'connection refused',
  0x06: 'TTL expired',
  0x07: 'command not supported',
  0x08: 'address type not supported',
})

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
 * @typedef {object} ProxyTestResult
 * @property {boolean} ok
 * @property {number} latencyMs
 * @property {string} [exitIp]
 * @property {string} [error]
 */

/**
 * Remaining milliseconds until one shared deadline, never below 1.
 * @param {number} deadline - `performance.now()` deadline.
 * @returns {number} milliseconds left.
 */
function remaining(deadline) {
  return Math.max(1, deadline - performance.now())
}

/** Buffered reader over a connected socket, used only during the handshake. */
class SocketReader {
  /** @type {import('node:net').Socket} */
  #socket

  #buffer = Buffer.alloc(0)
  #ended = false
  /** @type {Error | undefined} */
  #failure
  /** @type {((error?: Error) => void) | undefined} */
  #waiter
  #listeners

  /**
   * @param {import('node:net').Socket} socket - connected socket.
   */
  constructor(socket) {
    this.#socket = socket
    this.#listeners = {
      data: (/** @type {Buffer} */ chunk) => {
        this.#buffer = Buffer.concat([this.#buffer, chunk])
        this.#wake()
      },
      end: () => {
        this.#ended = true
        this.#wake()
      },
      error: (/** @type {Error} */ error) => {
        this.#failure = error
        this.#wake()
      },
      close: () => {
        this.#ended = true
        this.#wake()
      },
    }
    socket.on('data', this.#listeners.data)
    socket.once('end', this.#listeners.end)
    socket.once('error', this.#listeners.error)
    socket.once('close', this.#listeners.close)
  }

  /**
   * Wake the single pending read.
   * @param {Error} [error] - failure to deliver instead of data.
   * @returns {void}
   */
  #wake(error) {
    const waiter = this.#waiter
    if (waiter === undefined) return
    this.#waiter = undefined
    waiter(error)
  }

  /**
   * Wait for one data event, end, error or the deadline.
   * @param {number} deadline - shared deadline.
   * @returns {Promise<void>} resolution when more input may be available.
   */
  async #pull(deadline) {
    if (this.#failure !== undefined) throw this.#failure
    if (this.#ended) throw new Error('proxy closed the connection during the handshake')
    const timeout = remaining(deadline)
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#waiter = undefined
        reject(new Error('proxy handshake timed out'))
      }, timeout)
      this.#waiter = (error) => {
        clearTimeout(timer)
        if (error === undefined) resolve()
        else reject(error)
      }
    })
    if (this.#failure !== undefined) throw this.#failure
    if (this.#ended && this.#buffer.length === 0) {
      throw new Error('proxy closed the connection during the handshake')
    }
  }

  /**
   * Read exactly `length` bytes.
   * @param {number} length - byte count.
   * @param {number} deadline - shared deadline.
   * @returns {Promise<Buffer>} the bytes.
   */
  async read(length, deadline) {
    while (this.#buffer.length < length) {
      if (this.#ended) throw new Error('proxy closed the connection during the handshake')
      await this.#pull(deadline)
    }
    const value = this.#buffer.subarray(0, length)
    this.#buffer = this.#buffer.subarray(length)
    return value
  }

  /**
   * Read through one marker, consuming it.
   * @param {string} marker - ASCII marker.
   * @param {number} maxBytes - refusal bound.
   * @param {number} deadline - shared deadline.
   * @returns {Promise<string>} the bytes including the marker, as latin1.
   */
  async readUntil(marker, maxBytes, deadline) {
    const needle = Buffer.from(marker, 'latin1')
    while (true) {
      const index = this.#buffer.indexOf(needle)
      if (index >= 0) {
        const end = index + needle.length
        const value = this.#buffer.subarray(0, end)
        this.#buffer = this.#buffer.subarray(end)
        return value.toString('latin1')
      }
      if (this.#buffer.length > maxBytes) throw new Error('proxy response header is too large')
      await this.#pull(deadline)
    }
  }

  /**
   * Read the rest of a `Connection: close` body, bounded by size and deadline.
   * @param {number} maxBytes - refusal bound.
   * @param {number} deadline - shared deadline.
   * @returns {Promise<Buffer>} the bytes read.
   */
  async readToEnd(maxBytes, deadline) {
    while (!this.#ended && this.#buffer.length <= maxBytes) {
      if (remaining(deadline) <= 2) break
      try {
        await this.#pull(deadline)
      } catch {
        break
      }
    }
    if (this.#buffer.length > maxBytes) throw new Error('proxy response body is too large')
    const value = this.#buffer
    this.#buffer = Buffer.alloc(0)
    return value
  }

  /**
   * Detach the reader and hand any over-read bytes back to the socket, so a
   * nested TLS handshake sees the stream from its first byte.
   * @returns {void}
   */
  release() {
    this.#socket.off('data', this.#listeners.data)
    this.#socket.off('end', this.#listeners.end)
    this.#socket.off('error', this.#listeners.error)
    this.#socket.off('close', this.#listeners.close)
    this.#wake()
    const rest = this.#buffer
    this.#buffer = Buffer.alloc(0)
    if (rest.length > 0) {
      this.#socket.pause()
      this.#socket.unshift(rest)
    }
  }
}

/**
 * Describe one socket failure without leaking credentials.
 * @param {unknown} error - caught value.
 * @param {ProxyConnection} connection - proxy being checked.
 * @returns {Error} the diagnostic error.
 */
function connectError(error, connection) {
  const code = /** @type {NodeJS.ErrnoException} */ (error).code
  const where = `${connection.host}:${String(connection.port)}`
  if (code === 'ECONNREFUSED') return new Error(`connection refused by ${where}`)
  if (code === 'ENOTFOUND') return new Error(`host not found: ${connection.host}`)
  if (code === 'EAI_AGAIN') return new Error(`temporary DNS failure for ${connection.host}`)
  if (code === 'ETIMEDOUT') return new Error(`connection to ${where} timed out`)
  if (code === 'ECONNRESET') return new Error(`connection to ${where} was reset`)
  return new Error(`cannot reach ${where}: ${error instanceof Error ? error.message : String(error)}`)
}

/**
 * Open the TCP or TLS connection to the proxy itself.
 * @param {ProxyConnection} connection - proxy record.
 * @param {number} deadline - shared deadline.
 * @returns {Promise<import('node:net').Socket>} the connected socket.
 */
async function connectToProxy(connection, deadline) {
  const timeout = remaining(deadline)
  return new Promise((resolve, reject) => {
    const secure = connection.protocol === 'https'
    const socket = secure
      ? tlsConnect({
        host: connection.host,
        port: connection.port,
        servername: isIP(connection.host) === 0 ? connection.host : undefined,
        timeout,
      })
      : netConnect({ host: connection.host, port: connection.port, timeout })
    let settled = false
    const finish = (/** @type {Error | undefined} */ error) => {
      if (settled) return
      settled = true
      socket.off('error', onError)
      socket.off('timeout', onTimeout)
      socket.off(secure ? 'secureConnect' : 'connect', onConnect)
      if (error === undefined) resolve(socket)
      else {
        socket.destroy()
        reject(error)
      }
    }
    const onError = (error) => finish(secure ? new Error(`TLS connection to the proxy failed: ${error.message}`) : connectError(error, connection))
    const onTimeout = () => finish(new Error(`connection to ${connection.host}:${String(connection.port)} timed out`))
    const onConnect = () => finish()
    socket.once('error', onError)
    socket.once('timeout', onTimeout)
    socket.once(secure ? 'secureConnect' : 'connect', onConnect)
  })
}

/**
 * Perform an HTTP/HTTPS `CONNECT` handshake.
 * @param {import('node:net').Socket} socket - proxy connection.
 * @param {SocketReader} reader - buffered reader over the socket.
 * @param {ProxyConnection} connection - proxy record.
 * @param {{ host: string, port: number }} target - tunnel destination.
 * @param {number} deadline - shared deadline.
 * @returns {Promise<void>} resolution after the proxy accepted the tunnel.
 */
async function httpConnect(socket, reader, connection, target, deadline) {
  const authority = `${target.host}:${String(target.port)}`
  const lines = [
    `CONNECT ${authority} HTTP/1.1`,
    `Host: ${authority}`,
    'Proxy-Connection: Keep-Alive',
  ]
  if (connection.username) {
    const token = Buffer.from(`${connection.username}:${connection.password ?? ''}`, 'utf8').toString('base64')
    lines.push(`Proxy-Authorization: Basic ${token}`)
  }
  socket.write(`${lines.join('\r\n')}\r\n\r\n`)
  const head = await reader.readUntil('\r\n\r\n', MAX_HEADER_BYTES, deadline)
  const status = /^HTTP\/1\.[01] (\d{3})/.exec(head)
  if (status === null) throw new Error('proxy sent a malformed HTTP response to CONNECT')
  const code = Number(status[1])
  if (code === 407) throw new Error('proxy rejected the credentials (HTTP 407)')
  if (code < 200 || code > 299) throw new Error(`proxy CONNECT failed with HTTP ${String(code)}`)
}

/**
 * RFC 1929 username/password sub-negotiation.
 * @param {import('node:net').Socket} socket - proxy connection.
 * @param {SocketReader} reader - buffered reader over the socket.
 * @param {ProxyConnection} connection - proxy record.
 * @param {number} deadline - shared deadline.
 * @returns {Promise<void>} resolution after authentication.
 */
async function socks5Authenticate(socket, reader, connection, deadline) {
  const username = Buffer.from(connection.username ?? '', 'utf8')
  const password = Buffer.from(connection.password ?? '', 'utf8')
  if (username.length > 255 || password.length > 255) {
    throw new Error('SOCKS5 username and password must each fit in 255 bytes')
  }
  socket.write(Buffer.concat([
    Buffer.from([0x01, username.length]),
    username,
    Buffer.from([password.length]),
    password,
  ]))
  const reply = await reader.read(2, deadline)
  if (reply[0] !== 0x01) throw new Error(`SOCKS5 proxy answered authentication with version ${String(reply[0])}`)
  if (reply[1] !== 0x00) throw new Error('SOCKS5 proxy rejected the credentials')
}

/**
 * Build the destination address field of a SOCKS5 request.
 * `socks5h` always sends the host name, so the proxy resolves it; `socks5`
 * resolves locally and sends an IP literal, matching the common meaning of the
 * two schemes.
 * @param {ProxyConnection} connection - proxy record.
 * @param {{ host: string }} target - tunnel destination.
 * @returns {Promise<Buffer>} the ATYP and address bytes.
 */
async function socks5Address(connection, target) {
  if (connection.protocol === 'socks5h') {
    const domain = Buffer.from(target.host, 'utf8')
    if (domain.length === 0 || domain.length > 255) throw new Error('SOCKS5 destination host name must fit in 255 bytes')
    return Buffer.concat([Buffer.from([0x03, domain.length]), domain])
  }
  const literal = isIP(target.host)
  if (literal === 4) {
    return Buffer.concat([Buffer.from([0x01]), Buffer.from(target.host.split('.').map(Number))])
  }
  if (literal === 6) {
    return Buffer.concat([Buffer.from([0x04]), ipv6Bytes(target.host)])
  }
  let address
  try {
    address = await lookup(target.host)
  } catch (error) {
    throw new Error(`SOCKS5 local resolution failed for ${target.host}: ${error instanceof Error ? error.message : String(error)}`)
  }
  if (address.family === 4) {
    return Buffer.concat([Buffer.from([0x01]), Buffer.from(address.address.split('.').map(Number))])
  }
  return Buffer.concat([Buffer.from([0x04]), ipv6Bytes(address.address)])
}

/**
 * Expand one IPv6 literal to its 16 bytes.
 * @param {string} address - IPv6 literal.
 * @returns {Buffer} the 16 address bytes.
 */
function ipv6Bytes(address) {
  const [head, tail = ''] = address.split('::')
  const headParts = head === '' ? [] : head.split(':')
  const tailParts = tail === '' ? [] : tail.split(':')
  // A trailing dotted-quad (`::ffff:192.0.2.1`) occupies the last two groups.
  const last = tailParts.at(-1) ?? headParts.at(-1) ?? ''
  const dotted = last.includes('.')
  if (dotted) {
    const quad = last.split('.').map(Number)
    const groups = [(quad[0] << 8) | quad[1], (quad[2] << 8) | quad[3]].map(value => value.toString(16))
    if (tailParts.length > 0) tailParts.splice(-1, 1, ...groups)
    else headParts.splice(-1, 1, ...groups)
  }
  const missing = 8 - headParts.length - tailParts.length
  const parts = [...headParts, ...Array.from({ length: Math.max(0, missing) }, () => '0'), ...tailParts]
  const bytes = Buffer.alloc(16)
  parts.slice(0, 8).forEach((part, index) => {
    const value = Number.parseInt(part === '' ? '0' : part, 16)
    bytes.writeUInt16BE(Number.isFinite(value) ? value : 0, index * 2)
  })
  return bytes
}

/**
 * Perform the SOCKS5 greeting, optional authentication and CONNECT command.
 * @param {import('node:net').Socket} socket - proxy connection.
 * @param {SocketReader} reader - buffered reader over the socket.
 * @param {ProxyConnection} connection - proxy record.
 * @param {{ host: string, port: number }} target - tunnel destination.
 * @param {number} deadline - shared deadline.
 * @returns {Promise<void>} resolution after the proxy reported success.
 */
async function socks5Connect(socket, reader, connection, target, deadline) {
  const wantsAuth = Boolean(connection.username)
  const methods = wantsAuth ? [0x00, 0x02] : [0x00]
  socket.write(Buffer.from([0x05, methods.length, ...methods]))
  const greeting = await reader.read(2, deadline)
  if (greeting[0] !== 0x05) throw new Error(`SOCKS5 proxy answered with version ${String(greeting[0])}`)
  if (greeting[1] === 0xff) throw new Error('SOCKS5 proxy accepted none of the offered authentication methods')
  if (greeting[1] === 0x02) {
    if (!wantsAuth) throw new Error('SOCKS5 proxy requires a username and password, but none is configured')
    await socks5Authenticate(socket, reader, connection, deadline)
  } else if (greeting[1] !== 0x00) {
    throw new Error(`SOCKS5 proxy selected unsupported authentication method ${String(greeting[1])}`)
  }

  const address = await socks5Address(connection, target)
  socket.write(Buffer.concat([
    Buffer.from([0x05, 0x01, 0x00]),
    address,
    Buffer.from([(target.port >> 8) & 0xff, target.port & 0xff]),
  ]))
  const reply = await reader.read(4, deadline)
  if (reply[0] !== 0x05) throw new Error(`SOCKS5 proxy answered the request with version ${String(reply[0])}`)
  if (reply[1] !== 0x00) {
    const reason = SOCKS5_ERRORS[reply[1]] ?? `error ${String(reply[1])}`
    throw new Error(`SOCKS5 CONNECT failed: ${reason}`)
  }
  if (reply[3] === 0x01) await reader.read(4 + 2, deadline)
  else if (reply[3] === 0x04) await reader.read(16 + 2, deadline)
  else if (reply[3] === 0x03) {
    const [length] = await reader.read(1, deadline)
    await reader.read(length + 2, deadline)
  } else {
    throw new Error(`SOCKS5 proxy replied with unsupported address type ${String(reply[3])}`)
  }
}

/**
 * Wrap the established tunnel in TLS to the destination.
 * @param {import('node:net').Socket} socket - tunnel socket.
 * @param {string} host - destination host name.
 * @param {number} deadline - shared deadline.
 * @returns {Promise<import('node:tls').TLSSocket>} the secured socket.
 */
async function startTls(socket, host, deadline) {
  return new Promise((resolve, reject) => {
    const secure = tlsConnect({
      socket,
      servername: isIP(host) === 0 ? host : undefined,
      rejectUnauthorized: true,
    })
    const timer = setTimeout(() => {
      secure.destroy()
      reject(new Error('TLS handshake with the destination timed out'))
    }, remaining(deadline))
    secure.once('secureConnect', () => {
      clearTimeout(timer)
      resolve(secure)
    })
    secure.once('error', (error) => {
      clearTimeout(timer)
      reject(new Error(`TLS handshake with ${host} failed: ${error.message}`))
    })
  })
}

/**
 * Read the exit IP over an established plain tunnel.
 * @param {import('node:net').Socket} socket - tunnel socket.
 * @param {SocketReader} reader - buffered reader over the socket.
 * @param {{ host: string, port: number, tls: boolean, path: string }} target - exit-IP endpoint.
 * @param {number} deadline - shared deadline.
 * @returns {Promise<string | undefined>} the IP when the endpoint returned one.
 */
async function fetchExitIp(socket, reader, target, deadline) {
  const hostHeader = target.port === 80 || target.port === 443 ? target.host : `${target.host}:${String(target.port)}`
  socket.write([
    `GET ${target.path} HTTP/1.1`,
    `Host: ${hostHeader}`,
    'Accept: text/plain',
    `User-Agent: ${USER_AGENT}`,
    'Connection: close',
    '',
    '',
  ].join('\r\n'))
  const head = await reader.readUntil('\r\n\r\n', MAX_HEADER_BYTES, deadline)
  const status = /^HTTP\/1\.[01] (\d{3})/.exec(head)
  if (status === null) throw new Error('exit IP endpoint sent a malformed HTTP response')
  const code = Number(status[1])
  if (code !== 200) throw new Error(`exit IP endpoint answered HTTP ${String(code)}`)
  const lengthHeader = /^content-length:\s*(\d+)\s*$/im.exec(head)
  let body
  if (lengthHeader === null) {
    body = await reader.readToEnd(MAX_BODY_BYTES, deadline)
  } else {
    const length = Number(lengthHeader[1])
    if (length > MAX_BODY_BYTES) throw new Error('exit IP response body is too large')
    body = await reader.read(length, deadline)
  }
  const text = body.toString('utf8').trim()
  return isIP(text) === 0 ? undefined : text
}

/**
 * Check one proxy.
 * @param {ProxyConnection} connection - full connection descriptor (password included).
 * @param {{ timeoutMs?: number, exitIpTarget?: { host?: string, port?: number, tls?: boolean, path?: string } }} [options] - budget and exit-IP endpoint.
 * @returns {Promise<ProxyTestResult>} the check outcome; never rejects for an unreachable proxy.
 */
export async function testProxy(connection, options = {}) {
  const started = performance.now()
  const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
    ? Number(options.timeoutMs)
    : DEFAULT_TEST_TIMEOUT_MS
  const deadline = started + timeoutMs
  const target = { ...DEFAULT_EXIT_IP_TARGET, ...options.exitIpTarget }
  /** @type {import('node:net').Socket | undefined} */
  let socket
  let reader
  try {
    socket = await connectToProxy(connection, deadline)
    reader = new SocketReader(socket)
    if (connection.protocol === 'http' || connection.protocol === 'https') {
      await httpConnect(socket, reader, connection, target, deadline)
    } else {
      await socks5Connect(socket, reader, connection, target, deadline)
    }
    if (target.tls) {
      reader.release()
      reader = undefined
      socket = await startTls(socket, target.host, deadline)
      reader = new SocketReader(socket)
    }
    const latencyMs = Math.round(performance.now() - started)
    let exitIp
    try {
      exitIp = await fetchExitIp(socket, reader, target, deadline)
    } catch {
      // The tunnel is proven; a filtered exit-IP endpoint does not fail the check.
    }
    return { ok: true, latencyMs, ...(exitIp === undefined ? {} : { exitIp }) }
  } catch (error) {
    return {
      ok: false,
      latencyMs: Math.round(performance.now() - started),
      error: error instanceof Error ? error.message : String(error),
    }
  } finally {
    reader?.release()
    socket?.destroy()
  }
}
