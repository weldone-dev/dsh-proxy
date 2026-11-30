/**
 * Remote contract tests: the exposed endpoint set, strict codecs, and the
 * guarantee that `resolve` never becomes a Remote endpoint.
 */

import assert from 'node:assert/strict'
import { createTypertRemoteInfo } from '@deepseek-ai/dsh-typert-protocol'
import { describe, it } from 'node:test'
import { z } from 'zod'

import { PROXY_PROTOCOLS as CONTRACT_PROTOCOLS, REMOTE_ENDPOINTS, remoteSpec } from '../src/remote-contract.js'
import { ProxyService } from '../src/service.js'
import { PROXY_PROTOCOLS } from '../src/validate.js'

const info = createTypertRemoteInfo(remoteSpec, z)

describe('Remote contract', () => {
  it('keeps the wire protocol list aligned with validation', () => {
    assert.deepEqual([...CONTRACT_PROTOCOLS], [...PROXY_PROTOCOLS])
  })

  it('exposes exactly the documented endpoints', () => {
    assert.deepEqual([...REMOTE_ENDPOINTS].sort(), [
      'proxy/create',
      'proxy/get',
      'proxy/list',
      'proxy/remove',
      'proxy/test',
      'proxy/update',
    ])
    const endpoints = info.descriptors.map(descriptor => `${descriptor.namespace}/${descriptor.method}`)
    assert.deepEqual(endpoints.sort(), [...REMOTE_ENDPOINTS].sort())
  })

  it('binds every endpoint to the proxies service in the proxy namespace', () => {
    for (const descriptor of info.descriptors) {
      assert.equal(descriptor.service, 'proxies')
      assert.equal(descriptor.namespace, 'proxy')
      assert.equal(descriptor.invocation.kind, 'direct')
      assert.equal(descriptor.result.mode, 'strict')
      for (const parameter of descriptor.parameters) {
        assert.equal(parameter.source, 'json')
        assert.equal(parameter.codec.mode, 'strict')
      }
    }
  })

  it('does not expose resolve', () => {
    assert.equal(REMOTE_ENDPOINTS.includes('proxy/resolve'), false)
    assert.equal(info.descriptors.some(descriptor => descriptor.method === 'resolve'), false)
    assert.equal(typeof ProxyService.prototype.resolve, 'function')
  })

  it('parses create input strictly', () => {
    const method = info.methods['proxy/create']
    assert.ok(method !== undefined)
    const input = method.input({ strict: true })
    const parsed = input.create().parse({
      input: {
        title: 'P',
        protocol: 'http',
        host: '127.0.0.1',
        port: 8080,
        password: 'secret',
        tags: ['x'],
      },
    })
    assert.equal(parsed.input.title, 'P')
    assert.throws(() => input.create().parse({
      input: {
        title: 'P',
        protocol: 'http',
        host: '127.0.0.1',
        port: 8080,
        extra: true,
      },
    }))
    assert.throws(() => input.create().parse({
      input: {
        title: 'P',
        protocol: 'ftp',
        host: '127.0.0.1',
        port: 8080,
      },
    }))
  })

  it('accepts an empty update patch', () => {
    const method = info.methods['proxy/update']
    assert.ok(method !== undefined)
    const input = method.input({ strict: true })
    assert.deepEqual(input.create().parse({ id: 'p1', input: {} }), { id: 'p1', input: {} })
  })
})
