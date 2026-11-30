/**
 * dsh-proxy Web client entry.
 *
 * Declared by `dsh.client` in package.json and exported as `./client`.
 * Registers:
 * - the `proxy` Remote contribution (mounted into `ctx.remote`);
 * - the proxy panel (`main[key=proxy]`);
 * - the sidebar launcher (`sidebar.panellist`).
 *
 * The panel owns the proxy list, create/edit dialog and delete confirmation.
 * It never receives a password from the Host: only the form sends one.
 */
import React from 'react'

import TYPERT_REMOTE from './remote.js'
import { ProxyGlyph } from './icons.jsx'
import { ProxyPanel } from './ProxyPanel.jsx'
import { ProxyClientStore } from './store.js'

export const name = 'dsh-proxy-client'

/** Panel id doubles as the `main` key and the `sidebar.panellist` id. */
export const PANEL_ID = 'proxy'

/** The Remote namespace is mounted by this plugin; the rest are peer services. */
export const inject = ['slots', 'remote', 'remoteAccess']

/**
 * Bind the mounted `proxy` namespace to the stable callback surface the panel
 * receives through the slot `inject` face. Each call returns the client Remote
 * result envelope (`{ ok, value }` or `{ ok: false, error }`).
 * @param {import('@deepseek-ai/cordis').Context} ctx
 */
export function createProxyApi(ctx) {
  const call = (method, ...args) => {
    const namespace = ctx.get('remote.proxy')
    if (namespace === undefined || namespace === null) {
      return Promise.resolve({
        ok: false,
        error: { code: 'gateway/service-unavailable', message: 'Remote namespace "proxy" is not mounted' },
      })
    }
    return namespace[method](...args)
  }
  return {
    list: () => call('list'),
    create: input => call('create', input),
    update: (id, input) => call('update', id, input),
    delete: id => call('delete', id),
    test: id => call('test', id),
  }
}

/** @param {import('@deepseek-ai/cordis').Context} ctx */
export async function apply(ctx) {
  // Mount the shared contribution; its lifetime is this fiber's.
  await ctx.remote.$mount(TYPERT_REMOTE)

  ctx.effect(() => ctx.remoteAccess.whenAccess('proxy/list', () => {
    const store = new ProxyClientStore(createProxyApi(ctx))

    const disposeMain = ctx.slots.inject('main', () => ctx.slots.register({
      name: 'main',
      key: PANEL_ID,
      inject: () => ({ store }),
    }, ProxyPanel))

    const disposeIcon = ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
      name: 'sidebar.panellist',
      id: PANEL_ID,
      order: 21,
      label: () => 'Прокси',
    }, ProxyPanelIcon))

    return () => {
      disposeIcon()
      disposeMain()
      store.dispose()
    }
  }), 'dsh-proxy: proxy list panel and sidebar entry')
}

/** Sidebar row glyph; the row label is projected from the registration. */
function ProxyPanelIcon({ size, active }) {
  return <ProxyGlyph size={size} active={active} />
}
