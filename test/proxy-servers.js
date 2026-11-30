/**
 * Minimal local proxy servers for the health-check tests.
 *
 * They speak exactly what `src/probe.js` speaks — HTTP CONNECT and SOCKS5 with
 * optional username/password — and tunnel to a real local HTTP server, so a
 * test proves the tunnel carries bytes rather than only that a handshake was
 * accepted. No external network is involved.
 */

import { once } from 'node:events'
import { createServer as createHttpServer } from 'node:http'
import { createServer as createTcpServer, connect as tcpConnect } from 'node:net'

/**
 * Read from one socket with async helpers, preserving over-read bytes.
 * @param {import('node:net').Socket} socket - connected socket.
 * @returns {{ read: (length: number) => Promise<Buffer>, readUntil: (marker: string, maxBytes: number) => Promise<Buffer>, release: () => Buffer }} reader.
 */
function readerFor(socket) {
  let buffer = Buffer.alloc(0)
  let ended = false
  /** @type {Array<() => void>} */
  const waiters = []
  const onData = (/** @type {Buffer} */ chunk) => {
    buffer = Buffer.concat([buffer, chunk])
    flush()
  }
  const onEnd = () => {
    ended = true
    flush()
  }
  const flush = () => {
    for (const waiter of waiters.splice(0)) waiter()
  }
  socket.on('data', onData)
  socket.on('end', onEnd)
  socket.on('close', onEnd)

  const need = async (length) => {
    while (buffer.length < length && !ended) {
      await new Promise(resolve => {
        waiters.push(() => resolve(undefined))
      })
    }
    if (buffer.length < length) throw new Error('test proxy: connection closed early')
  }

  return {
    async read(length) {
      await need(length)
      const value = buffer.subarray(0, length)
      buffer = buffer.subarray(length)
      return value
    },
    async readUntil(marker, maxBytes) {
      const needle = Buffer.from(marker, 'latin1')
      while (true) {
        const index = buffer.indexOf(needle)
        if (index >= 0) {
          const end = index + needle.length
          const value = buffer.subarray(0, end)
          buffer = buffer.subarray(end)
          return value
        }
        if (buffer.length > maxBytes) throw new Error('test proxy: header too large')
        await new Promise(resolve => {
          waiters.push(() => resolve(undefined))
        })
      }
    },
    release() {
      socket.off('data', onData)
      socket.off('end', onEnd)
      socket.off('close', onEnd)
      const rest = buffer
      buffer = Buffer.alloc(0)
      return rest
    },
  }
}

/**
 * Start the HTTP origin the tunnel reaches. It answers every request with an
 * IP-shaped body, standing in for `api.ipify.org`.
 * @param {string} [ip] - body to return.
 * @returns {Promise<{ port: number, close: () => Promise<void> }>} running target.
 */
export async function startHttpTarget(ip = '203.0.113.7') {
  const server = createHttpServer((request, response) => {
    response.writeHead(200, { 'content-type': 'text/plain', 'content-length': Buffer.byteLength(ip) })
    response.end(ip)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('test target: no TCP address')
  return {
    port: address.port,
    close: () => new Promise(resolve => {
      server.close(() => resolve(undefined))
    }),
  }
}

/**
 * Split `host:port`, accepting bracketed IPv6.
 * @param {string} authority - CONNECT authority.
 * @returns {{ host: string, port: number }} destination.
 */
function splitAuthority(authority) {
  const bracketed = /^\[([^\]]+)\]:(\d+)$/.exec(authority)
  if (bracketed !== null) return { host: bracketed[1], port: Number(bracketed[2]) }
  const index = authority.lastIndexOf(':')
  if (index <= 0) throw new Error(`test proxy: malformed authority ${authority}`)
  return { host: authority.slice(0, index), port: Number(authority.slice(index + 1)) }
}

/**
 * Tunnel two sockets until both close.
 * @param {import('node:net').Socket} client - client socket.
 * @param {import('node:net').Socket} upstream - upstream socket.
 * @param {Buffer} leftover - bytes the handshake over-read.
 * @returns {void}
 */
function bridge(client, upstream, leftover) {
  if (leftover.length > 0) upstream.write(leftover)
  client.pipe(upstream)
  upstream.pipe(client)
  client.on('error', () => upstream.destroy())
  upstream.on('error', () => client.destroy())
  client.on('close', () => upstream.destroy())
  upstream.on('close', () => client.destroy())
}

/**
 * Start a local HTTP/HTTPS `CONNECT` proxy.
 * @param {{ username?: string, password?: string }} [auth] - required credentials.
 * @returns {Promise<{ port: number, close: () => Promise<void> }>} running proxy.
 */
export async function startHttpProxy(auth = {}) {
  /** @type {Set<import('node:net').Socket>} */
  const sockets = new Set()
  const server = createTcpServer(socket => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
    void handle(socket)
  })
  const handle = async (/** @type {import('node:net').Socket} */ socket) => {
    const reader = readerFor(socket)
    try {
      const head = (await reader.readUntil('\r\n\r\n', 32 * 1024)).toString('latin1')
      const lines = head.split('\r\n')
      const [method, authority] = lines[0].split(' ')
      if (method !== 'CONNECT') {
        socket.end('HTTP/1.1 405 Method Not Allowed\r\n\r\n')
        return
      }
      if (auth.username !== undefined) {
        const header = lines.find(line => /^proxy-authorization:/i.test(line))
        const expected = `Basic ${Buffer.from(`${auth.username}:${auth.password ?? ''}`, 'utf8').toString('base64')}`
        if (header === undefined || header.slice(header.indexOf(':') + 1).trim() !== expected) {
          socket.end('HTTP/1.1 407 Proxy Authentication Required\r\n\r\n')
          return
        }
      }
      const { host, port } = splitAuthority(authority)
      const upstream = tcpConnect({ host, port })
      await once(upstream, 'connect')
      socket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
      bridge(socket, upstream, reader.release())
    } catch {
      socket.destroy()
    }
  }
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('test proxy: no TCP address')
  return {
    port: address.port,
    close: () => new Promise(resolve => {
      for (const socket of sockets) socket.destroy()
      server.close(() => resolve(undefined))
    }),
  }
}

/**
 * Start a local SOCKS5 proxy with optional username/password authentication.
 * @param {{ username?: string, password?: string }} [auth] - required credentials.
 * @returns {Promise<{ port: number, close: () => Promise<void>, requests: Array<{ atyp: number, address: string, port: number }> }>} running proxy.
 */
export async function startSocks5Proxy(auth = {}) {
  /** @type {Array<{ atyp: number, address: string, port: number }>} */
  const requests = []
  /** @type {Set<import('node:net').Socket>} */
  const sockets = new Set()
  const server = createTcpServer(socket => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
    void handle(socket)
  })
  const handle = async (/** @type {import('node:net').Socket} */ socket) => {
    const reader = readerFor(socket)
    try {
      const greeting = await reader.read(2)
      if (greeting[0] !== 0x05) throw new Error('bad version')
      const methods = await reader.read(greeting[1])
      const requiresAuth = auth.username !== undefined
      let method = 0xff
      if (requiresAuth) method = methods.includes(0x02) ? 0x02 : 0xff
      else method = methods.includes(0x00) ? 0x00 : 0xff
      socket.write(Buffer.from([0x05, method]))
      if (method === 0xff) {
        socket.end()
        return
      }
      if (method === 0x02) {
        const [version, userLength] = await reader.read(2)
        const username = (await reader.read(userLength)).toString('utf8')
        const [passwordLength] = await reader.read(1)
        const password = (await reader.read(passwordLength)).toString('utf8')
        const accepted = version === 0x01 && username === auth.username && password === (auth.password ?? '')
        socket.write(Buffer.from([0x01, accepted ? 0x00 : 0x01]))
        if (!accepted) {
          socket.end()
          return
        }
      }
      const [version, command, , atyp] = await reader.read(4)
      if (version !== 0x05 || command !== 0x01) {
        socket.end(Buffer.from([0x05, 0x07, 0x00, 0x01, 0, 0, 0, 0, 0, 0]))
        return
      }
      let host
      if (atyp === 0x01) {
        host = [...await reader.read(4)].join('.')
      } else if (atyp === 0x03) {
        const [length] = await reader.read(1)
        host = (await reader.read(length)).toString('utf8')
      } else if (atyp === 0x04) {
        const bytes = await reader.read(16)
        const groups = []
        for (let index = 0; index < 16; index += 2) groups.push(bytes.readUInt16BE(index).toString(16))
        host = groups.join(':')
      } else {
        socket.end(Buffer.from([0x05, 0x08, 0x00, 0x01, 0, 0, 0, 0, 0, 0]))
        return
      }
      const [portHigh, portLow] = await reader.read(2)
      const port = (portHigh << 8) | portLow
      requests.push({ atyp, address: host, port })
      const upstream = tcpConnect({ host, port })
      await once(upstream, 'connect')
      socket.write(Buffer.from([0x05, 0x00, 0x00, 0x01, 0, 0, 0, 0, 0, 0]))
      bridge(socket, upstream, reader.release())
    } catch {
      socket.destroy()
    }
  }
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('test proxy: no TCP address')
  return {
    port: address.port,
    requests,
    close: () => new Promise(resolve => {
      for (const socket of sockets) socket.destroy()
      server.close(() => resolve(undefined))
    }),
  }
}
