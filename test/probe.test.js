/**
 * Health-check tests against local HTTP CONNECT and SOCKS5 proxies. Every
 * tunnel carries a real HTTP request to a local origin, so nothing here touches
 * the network or a real proxy.
 */

import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'

import { testProxy } from '../src/probe.js'
import { startHttpProxy, startHttpTarget, startSocks5Proxy } from './proxy-servers.js'

/** @type {Awaited<ReturnType<typeof startHttpTarget>>} */
let target

before(async () => {
  target = await startHttpTarget()
})

after(async () => {
  await target.close()
})

/**
 * Build the exit-IP endpoint pointing at the local target.
 * @returns {{ host: string, port: number, tls: boolean, path: string }} endpoint.
 */
function exitIpTarget() {
  return { host: '127.0.0.1', port: target.port, tls: false, path: '/' }
}

/**
 * Build one proxy connection descriptor.
 * @param {Record<string, unknown>} overrides - fields to replace.
 * @returns {import('../src/probe.js').ProxyConnection} descriptor.
 */
function connection(overrides) {
  return {
    id: 'test',
    title: 'test',
    protocol: 'http',
    host: '127.0.0.1',
    port: 1,
    username: null,
    password: null,
    tags: [],
    ...overrides,
  }
}

describe('proxy health check', () => {
  it('checks an HTTP CONNECT proxy without credentials', async () => {
    const proxy = await startHttpProxy()
    try {
      const result = await testProxy(connection({ protocol: 'http', port: proxy.port }), {
        timeoutMs: 5000,
        exitIpTarget: exitIpTarget(),
      })
      assert.equal(result.ok, true)
      assert.equal(result.exitIp, '203.0.113.7')
      assert.equal(typeof result.latencyMs, 'number')
      assert.ok(result.latencyMs >= 0)
    } finally {
      await proxy.close()
    }
  })

  it('checks an HTTP CONNECT proxy with Basic credentials', async () => {
    const proxy = await startHttpProxy({ username: 'alice', password: 'hunter2' })
    try {
      const result = await testProxy(connection({
        protocol: 'http',
        port: proxy.port,
        username: 'alice',
        password: 'hunter2',
      }), { timeoutMs: 5000, exitIpTarget: exitIpTarget() })
      assert.equal(result.ok, true)
      assert.equal(result.exitIp, '203.0.113.7')
    } finally {
      await proxy.close()
    }
  })

  it('reports rejected HTTP credentials without throwing', async () => {
    const proxy = await startHttpProxy({ username: 'alice', password: 'hunter2' })
    try {
      const result = await testProxy(connection({
        protocol: 'http',
        port: proxy.port,
        username: 'alice',
        password: 'wrong',
      }), { timeoutMs: 5000, exitIpTarget: exitIpTarget() })
      assert.equal(result.ok, false)
      assert.match(String(result.error), /407/)
    } finally {
      await proxy.close()
    }
  })

  it('checks a SOCKS5 proxy without authentication', async () => {
    const proxy = await startSocks5Proxy()
    try {
      const result = await testProxy(connection({ protocol: 'socks5', port: proxy.port }), {
        timeoutMs: 5000,
        exitIpTarget: exitIpTarget(),
      })
      assert.equal(result.ok, true)
      assert.equal(result.exitIp, '203.0.113.7')
      assert.equal(proxy.requests.length, 1)
    } finally {
      await proxy.close()
    }
  })

  it('checks a SOCKS5 proxy with RFC 1929 authentication', async () => {
    const proxy = await startSocks5Proxy({ username: 'alice', password: 'hunter2' })
    try {
      const result = await testProxy(connection({
        protocol: 'socks5',
        port: proxy.port,
        username: 'alice',
        password: 'hunter2',
      }), { timeoutMs: 5000, exitIpTarget: exitIpTarget() })
      assert.equal(result.ok, true)
      assert.equal(result.exitIp, '203.0.113.7')
    } finally {
      await proxy.close()
    }
  })

  it('reports rejected SOCKS5 credentials without throwing', async () => {
    const proxy = await startSocks5Proxy({ username: 'alice', password: 'hunter2' })
    try {
      const result = await testProxy(connection({
        protocol: 'socks5',
        port: proxy.port,
        username: 'alice',
        password: 'wrong',
      }), { timeoutMs: 5000, exitIpTarget: exitIpTarget() })
      assert.equal(result.ok, false)
      assert.match(String(result.error), /rejected the credentials/)
    } finally {
      await proxy.close()
    }
  })

  it('sends the host name for socks5h and a resolved IP for socks5', async () => {
    const proxy = await startSocks5Proxy()
    try {
      const remote = await testProxy(connection({ protocol: 'socks5h', port: proxy.port }), {
        timeoutMs: 5000,
        exitIpTarget: exitIpTarget(),
      })
      assert.equal(remote.ok, true)
      assert.equal(proxy.requests[0].atyp, 0x03)
      assert.equal(proxy.requests[0].address, '127.0.0.1')

      const local = await testProxy(connection({ protocol: 'socks5', port: proxy.port }), {
        timeoutMs: 5000,
        exitIpTarget: exitIpTarget(),
      })
      assert.equal(local.ok, true)
      assert.equal(proxy.requests[1].atyp, 0x01)
      assert.equal(proxy.requests[1].address, '127.0.0.1')
    } finally {
      await proxy.close()
    }
  })

  it('reports an unreachable proxy instead of throwing', async () => {
    const proxy = await startHttpProxy()
    const port = proxy.port
    await proxy.close()
    const result = await testProxy(connection({ protocol: 'http', port }), {
      timeoutMs: 2000,
      exitIpTarget: exitIpTarget(),
    })
    assert.equal(result.ok, false)
    assert.equal(result.exitIp, undefined)
    assert.match(String(result.error), /refused|reachable|timed out/)
  })
})
