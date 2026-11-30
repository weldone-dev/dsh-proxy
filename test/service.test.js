/**
 * Service wiring tests: the Cordis service key, the password-free boundary and
 * the `proxy/changed` event. Uses a throwaway DSH home and no network.
 */

import assert from 'node:assert/strict'
import { Context } from '@deepseek-ai/cordis'
import { after, before, describe, it } from 'node:test'

import { CHANGE_EVENT, ProxyService, REMOTE_NAMESPACE, SERVICE_KEY } from '../src/service.js'
import { removeHome, tempHome } from './helpers.js'

describe('proxies service', () => {
  /** @type {string} */
  let home
  /** @type {Context} */
  let ctx
  /** @type {ProxyService} */
  let service

  before(() => {
    home = tempHome('dsh-proxy-service-')
    ctx = new Context()
    service = new ProxyService(ctx, { home, env: {} })
  })

  after(() => {
    removeHome(home)
  })

  it('registers under the documented service key and namespace', () => {
    assert.equal(SERVICE_KEY, 'proxies')
    assert.equal(REMOTE_NAMESPACE, 'proxy')
    assert.equal(service.name, 'proxies')
    assert.ok(ctx.get('proxies') instanceof ProxyService)
    assert.equal(service.typertRemote.namespace, 'proxy')
    assert.equal(service.typertRemote.serviceKey, 'proxies')
  })

  it('performs CRUD and emits proxy/changed after each mutation', async () => {
    /** @type {string[]} */
    const events = []
    const dispose = ctx.on(CHANGE_EVENT, (/** @type {{ type: string }} */ change) => events.push(change.type))

    const created = await service.create({
      title: 'Service proxy',
      protocol: 'http',
      host: '127.0.0.1',
      port: 3128,
      password: 'secret',
      tags: ['svc'],
    })
    assert.equal(created.hasPassword, true)
    assert.equal(JSON.stringify(created).includes('secret'), false)
    assert.deepEqual(await service.list(), [created])
    assert.deepEqual(await service.get(created.id), created)
    assert.equal(await service.get('missing'), null)

    const updated = await service.update(created.id, { title: 'Renamed' })
    assert.equal(updated.title, 'Renamed')

    const connection = await service.resolve(created.id)
    assert.equal(connection.password, 'secret')

    assert.equal(await service.remove(created.id), null)
    assert.deepEqual(await service.list(), [])

    dispose()
    assert.deepEqual(events, ['created', 'updated', 'removed'])
  })

  it('returns a not-found failure with its stable code', async () => {
    await assert.rejects(service.update('missing', { title: 'x' }), (error) => /** @type {{ code?: string }} */ (error).code === 'proxy/not-found')
    await assert.rejects(service.remove('missing'), (error) => /** @type {{ code?: string }} */ (error).code === 'proxy/not-found')
  })
})
