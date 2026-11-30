/**
 * dsh-proxy Remote contract.
 *
 * One hand-maintained spec drives both faces:
 * - the Host builds `createTypertRemoteInfo(spec, z)` in `index.js` and
 *   registers the descriptors in `ctx.typert`;
 * - any consumer's browser bundle can build the same info from this module
 *   (it imports only `zod`) and mount it through `ctx.remote.$mount()`.
 *
 * The namespace is `proxy` while the Cordis service key is `proxies`. The spec
 * deliberately omits `resolve`: passwords never cross the Remote carrier.
 *
 * This file is plain JavaScript because the bundle ships no TypeScript build;
 * the shape is the one `@deepseek-ai/dsh-typert-protocol` documents for
 * compiler-generated artifacts.
 *
 * @module dsh-proxy/remote-contract
 */

import { z } from 'zod'

/** npm package name; also the Remote contribution id. */
export const PACKAGE = 'dsh-proxy'

/** Cordis service key that owns the methods. */
export const SERVICE = 'proxies'

/** Wire namespace of the Remote contribution. */
export const NAMESPACE = 'proxy'

/** Protocols the service accepts. */
export const PROXY_PROTOCOLS = ['socks5', 'socks5h', 'http', 'https']

/** One strict Typert codec: a lazy Zod factory plus its stable type symbol. */
function codec(typeSymbol, create) {
  return { mode: 'strict', typeSymbol, create }
}

/**
 * Build a JSON parameter descriptor for a required wire field. Generated
 * artifacts carry both `codec` and `strictCodec`; a hand-maintained spec must do
 * the same so `input({ strict: true })` works for consumers that ask for the
 * strict projection.
 * @param {string} name - source parameter name and wire field.
 * @param {string} description - documentation shown to consumers.
 * @param {() => import('zod').ZodType} create - lazy schema factory.
 * @returns {object} the parameter descriptor.
 */
function jsonParameter(name, description, create) {
  const typeSymbol = `${PACKAGE}#${SERVICE}.${name}:parameter`
  return {
    name,
    wire: name,
    description,
    source: 'json',
    codec: codec(typeSymbol, create),
    strictCodec: codec(typeSymbol, create),
  }
}

/** A password-free proxy view. */
export const proxyViewSchema = () => z.object({
  id: z.string(),
  title: z.string(),
  protocol: z.enum(PROXY_PROTOCOLS),
  host: z.string(),
  port: z.number().int(),
  username: z.union([z.null(), z.string()]),
  tags: z.array(z.string()),
  hasPassword: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
})

/** Create input; unknown fields are refused rather than silently dropped. */
export const proxyInputSchema = () => z.strictObject({
  title: z.string(),
  protocol: z.enum(PROXY_PROTOCOLS),
  host: z.string(),
  port: z.number().int(),
  username: z.union([z.null(), z.string()]).optional(),
  password: z.union([z.null(), z.string()]).optional(),
  tags: z.array(z.string()).optional(),
})

/** Partial update; omitted fields keep their value, null clears a credential. */
export const proxyPatchSchema = () => proxyInputSchema().partial()

/** Health-check result; `error` is present exactly when `ok` is false. */
export const proxyTestResultSchema = () => z.object({
  ok: z.boolean(),
  latencyMs: z.number(),
  exitIp: z.string().optional(),
  error: z.string().optional(),
})

const result = (name, create) => codec(`${PACKAGE}#${SERVICE}/${name}:result`, create)

/**
 * The Typert method spec. Keys are `<namespace>/<method>`; each method must be
 * a public, non-static, non-generic instance method of the `proxies` Service.
 */
export const remoteSpec = {
  package: PACKAGE,
  methods: {
    'proxy/list': {
      service: SERVICE,
      description: 'List every configured proxy. Passwords are never returned; hasPassword reports whether one is stored.',
      invocation: { kind: 'direct' },
      parameters: [],
      result: result('list', () => z.array(proxyViewSchema())),
    },
    'proxy/get': {
      service: SERVICE,
      description: 'Return one proxy by id, or null when it does not exist.',
      invocation: { kind: 'direct' },
      parameters: [jsonParameter('id', 'Proxy id to read.', () => z.string())],
      result: result('get', () => z.union([z.null(), proxyViewSchema()])),
    },
    'proxy/create': {
      service: SERVICE,
      description: 'Create a proxy. The password is encrypted at rest and never echoed back.',
      invocation: { kind: 'direct' },
      parameters: [jsonParameter('input', 'Proxy fields to create.', proxyInputSchema)],
      result: result('create', proxyViewSchema),
    },
    'proxy/update': {
      service: SERVICE,
      description: 'Update the supplied proxy fields. Omitted fields keep their value; null clears username or password.',
      invocation: { kind: 'direct' },
      parameters: [
        jsonParameter('id', 'Proxy id to update.', () => z.string()),
        jsonParameter('input', 'Fields to change.', proxyPatchSchema),
      ],
      result: result('update', proxyViewSchema),
    },
    'proxy/remove': {
      service: SERVICE,
      description: 'Remove one proxy. Resolves null.',
      invocation: { kind: 'direct' },
      parameters: [jsonParameter('id', 'Proxy id to remove.', () => z.string())],
      result: result('remove', () => z.null()),
    },
    'proxy/test': {
      service: SERVICE,
      description: 'Check a proxy with a real CONNECT or SOCKS5 tunnel. Never fails for an unreachable proxy; inspect result.ok.',
      invocation: { kind: 'direct' },
      parameters: [jsonParameter('id', 'Proxy id to check.', () => z.string())],
      result: result('test', proxyTestResultSchema),
    },
  },
}

/** Endpoint names this contribution exposes, for diagnostics and tests. */
export const REMOTE_ENDPOINTS = Object.freeze(Object.keys(remoteSpec.methods))
