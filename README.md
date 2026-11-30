# dsh-proxy

Shared proxy registry for DeepSeek Harness plugins.

A proxy is not a Telegram concept: a Telegram account may use one, but so may a
browser, an LLM gateway or any other plugin that makes outbound connections.
`dsh-proxy` keeps one registry under one Cordis service, encrypts passwords at
rest, checks a proxy with a real tunnel, and exposes a password-free Remote
namespace for UI consumers.

**Status:** implemented and installed in the `web` profile. The bundle is
dual-face: a Host service plus a Web client module that adds the sidebar
**Прокси** panel. It contains no Telegram logic.

## What it owns

| Piece | Name | Consumers |
|---|---|---|
| Host service | `ctx.proxies` | Other Host plugins (`inject: ['proxies']`) |
| Remote namespace | `proxy` | Browser/UI bundles that mount the `proxy` Remote contribution |
| Web panel | `main[key=proxy]` + `sidebar.panellist id=proxy` | The client module in `src/client/` |
| Event | `proxy/changed` | Host plugins that cache proxy lists |
| Storage | `$DSH_HOME/storages/proxy.sqlite` | The service itself |
| Key | `$DSH_HOME/proxy.key` (or `$DSH_PROXY_KEY`) | The service itself |

Prefix, title, tags and protocol live in one record. Consumers store the
`proxyId`, never a password, and call `resolve(proxyId)` at connect time.

## Install

```sh
dsh plugin --profile web add /root/dsh-proxy
```

The package is a bundle: `package.json` declares `dsh.bundle.patch` and
`cordis.patch.yml` inserts the Host entry. The bundle needs its own
`node_modules` (like any out-of-tree DSH bundle):

```sh
cd /root/dsh-proxy && pnpm install
```

The package ships a prebuilt `client.js`. Rebuild it after changing
`src/client/`:

```sh
pnpm run build:client
```

On load the plugin logs one line:

```
[dsh-proxy] service "proxies" ready; remote namespace "proxy" exposes 6 methods; database=...; key=...
```

## Host service: `ctx.proxies`

```ts
interface ProxyInput {
  title: string
  protocol: 'socks5' | 'socks5h' | 'http' | 'https'
  host: string                    // host name or bare IP literal
  port: number                    // 1-65535
  username?: string | null
  password?: string | null        // omit to keep; null or '' clears
  tags?: string[]
}

interface ProxyView {              // every read method returns this shape
  id: string
  title: string
  protocol: 'socks5' | 'socks5h' | 'http' | 'https'
  host: string
  port: number
  username: string | null
  tags: string[]
  hasPassword: boolean
  createdAt: string               // ISO-8601 UTC
  updatedAt: string
}

interface ProxyConnection {        // resolve() only, host-only
  id: string
  title: string
  protocol: 'socks5' | 'socks5h' | 'http' | 'https'
  host: string
  port: number
  username: string | null
  password: string | null
  tags: string[]
}

interface ProxyTestResult {
  ok: boolean
  latencyMs: number
  exitIp?: string
  error?: string
}

ctx.proxies.list(): Promise<ProxyView[]>
ctx.proxies.get(id: string): Promise<ProxyView | null>
ctx.proxies.create(input: ProxyInput): Promise<ProxyView>
ctx.proxies.update(id: string, patch: Partial<ProxyInput>): Promise<ProxyView>
ctx.proxies.delete(id: string): Promise<null>
ctx.proxies.test(id: string): Promise<ProxyTestResult>
ctx.proxies.resolve(id: string): Promise<ProxyConnection>  // host-only, includes password
```

Rules:

- `list` returns records in creation order.
- `get` resolves `null` for an unknown id; `update`, `delete`, `resolve` and
  `test` throw `proxy/not-found`. `null` (not `undefined`) is used because
  `undefined` has no JSON wire representation.
- `update` changes only the supplied fields. `username: null` and
  `password: null` (or `''`) clear the credential; a supplied password rotates
  it. An update that changes nothing does not write and does not emit.
- `delete` resolves `null`; the mutation itself is announced by
  `proxy/changed`.
- `test` never rejects for an unreachable proxy. Only an unknown id (and a
  storage failure) reject.
- Tags are trimmed, deduplicated, and keep their order (max 32, 64 characters
  each). Titles are 1-200 characters. Hosts reject whitespace, `/`, `\` and `@`.
- `socks5h` sends the host name to the proxy; `socks5` resolves the name
  locally and sends the address. `http`/`https` use `CONNECT`; `https` means
  TLS to the proxy itself.

### Consumer example (Host plugin)

```js
export const inject = ['proxies']

export function apply(ctx) {
  // Store only the id on your own record.
  async function connect(proxyId) {
    const proxy = proxyId === null ? null : await ctx.proxies.resolve(proxyId)
    if (proxy === null) return transport.connectDirect()
    return transport.connect({
      protocol: proxy.protocol,
      host: proxy.host,
      port: proxy.port,
      username: proxy.username,
      password: proxy.password,
    })
  }

  // Optional: keep a local cache coherent.
  ctx.on('proxy/changed', ({ type, id, proxy }) => {
    if (type === 'removed') cache.delete(id)
    else cache.set(id, proxy)
  })
}
```

Never persist or log the object returned by `resolve`.

## Web UI

The client module (`dsh.client` in `package.json`, exported as `./client`)
mounts the `proxy` Remote contribution and registers one sidebar entry:
**Прокси** (globe icon, order 21, after Telegram). The panel shows every
password-free view and supports:

- create and edit with `http`, `https`, `socks5` and `socks5h`;
- optional login and password; on edit an empty password field keeps the stored
  one, a filled one rotates it, and the checkbox clears it;
- delete with confirmation;
- a real tunnel test per row, showing latency and the exit IP or the failure;
- tags, auth state and `hasPassword` badges. The password itself never reaches
  the browser.

The panel is Russian-labelled to match the rest of the Web UI. It is owner-only
under the default Remote access policy, like the rest of the namespace. The
client hides the panel body while a dialog is open; this avoids a Chromium
layer-order artifact in the modal primitive (see
[`docs/implementation.md`](docs/implementation.md#web-client-module)).

## Remote namespace: `proxy`

The Host registers six strict Typert endpoints. They are declared once in
`src/remote-contract.js`, which is exported as `dsh-proxy/remote-contract` and
imports only `zod`, so a consumer's client bundle can build the same
contribution.

| Endpoint | Input | Result |
|---|---|---|
| `proxy/list` | — | `ProxyView[]` |
| `proxy/get` | `{ id }` | `ProxyView \| null` |
| `proxy/create` | `{ input: ProxyInput }` | `ProxyView` |
| `proxy/update` | `{ id, input: Partial<ProxyInput> }` | `ProxyView` |
| `proxy/delete` | `{ id }` | `null` |
| `proxy/test` | `{ id }` | `ProxyTestResult` |

There is **no** `proxy/resolve` endpoint. Passwords never cross the Remote
carrier in either direction; responses carry `hasPassword` only. The Host
service's `resolve` remains available to in-process plugins.

### Consumer example (client bundle)

```js
import { createTypertRemoteInfo } from '@deepseek-ai/dsh-typert-protocol/remote-info'
import { z } from 'zod'
import { remoteSpec } from 'dsh-proxy/remote-contract'

const contribution = createTypertRemoteInfo(remoteSpec, z)

export const inject = ['remote']

export async function apply(ctx) {
  await ctx.remote.$mount(contribution)
  const proxy = ctx.get('remote.proxy')          // namespace service
  const result = await proxy.list()              // { ok, value } | { ok:false, error }
  if (result.ok) console.log(result.value)
}
```

If `dsh-proxy/remote-contract` cannot be resolved from the consumer package
(profile linkers differ), copy the spec: it is plain data plus `zod` factories,
with no Host imports.

### Error codes

Remote failures are `RemoteError`s, so the code survives the Gateway instead of
being folded into `gateway/internal`:

| Code | Meaning |
|---|---|
| `proxy/not-found` | No record has the id (`details.id`). |
| `proxy/invalid-input` | Field validation failed (`details.issues[0].path`). |
| `proxy/storage-unavailable` | SQLite or the key could not be opened. |
| `proxy/secret-unavailable` | Password decryption failed (wrong/rotated key, corrupted row). |

A `test` of a proxy whose password cannot be decrypted resolves
`{ ok: false, error }` instead of throwing, so a UI can render the failure.

## Storage and secrets

Paths follow DSH's own precedence: explicit config, then `$DSH_HOME`, then
`~/.dsh`.

| File | Mode | Purpose |
|---|---|---|
| `$DSH_HOME/storages/proxy.sqlite` | `0600` | Proxy records; schema created on first open |
| `$DSH_HOME/storages/proxy.sqlite-wal`, `-shm` | `0600` | SQLite WAL sidecars (transient) |
| `$DSH_HOME/proxy.key` | `0600` | 32-byte password key, generated on first use |

- Passwords are encrypted with **AES-256-GCM** before the insert. The stored
  envelope is `v1.<iv-b64>.<tag-b64>.<ciphertext-b64>`; each record gets a fresh
  12-byte IV.
- `$DSH_PROXY_KEY` overrides the key file when non-empty. It accepts 64 hex
  characters or base64 for exactly 32 bytes. With the variable set, no key file
  is created or read.
- The password is never written to a log, an error message, the SQLite file, or
  a Remote response. It exists as plaintext only inside a call:
  `create`/`update` encrypt immediately, `resolve` decrypts on demand.
- Losing the key makes stored passwords unrecoverable; metadata stays readable.
  Rotating `$DSH_PROXY_KEY` requires re-entering each password. There is no
  automatic re-encryption tool in step 1.
- The SQLite schema is versioned with `PRAGMA user_version` (currently `1`);
  an unknown newer version is refused rather than opened.

## Events

`proxy/changed` is emitted in-process after the database acknowledged the
commit:

```ts
ctx.on('proxy/changed', (change: {
  type: 'created' | 'updated' | 'removed'
  id: string
  proxy: ProxyView          // the new view, or the removed view
}) => {})
```

Listeners run synchronously and are isolated: a throwing listener is logged and
does not fail the already-durable mutation. The event is in-process only; a
second DSH process sharing the same home does not receive it.

## Health check (`test`)

1. Open TCP (or TLS for `https`) to the proxy with a short budget.
2. `http`/`https`: send `CONNECT <exit-host>:<port>`; `407` reports an
   authentication failure; any other non-2xx reports the status.
3. `socks5`/`socks5h`: greeting, optional RFC 1929 username/password
   sub-negotiation, then `CONNECT`; reply codes are translated (refused, host
   unreachable, ruleset denial, and so on).
4. After the tunnel is established, `latencyMs` is fixed.
5. Best effort: request `https://api.ipify.org/?format=text` through the tunnel
   and return the body as `exitIp`. A filtered exit-IP endpoint does not fail an
   otherwise working proxy.

The default budget is 8 seconds (`$DSH_PROXY_TEST_TIMEOUT_MS` overrides it).
TLS certificates are verified for both the `https` proxy leg and the exit-IP
leg; there is no insecure switch.

## Verification

```sh
cd /root/dsh-proxy
pnpm install
pnpm run build:client
pnpm run check
dsh plugin --profile web add /root/dsh-proxy
curl -sS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3080/
```

`pnpm run check` runs `node --check` on the Host and client artifacts and then
the test suite. The suite is offline: local HTTP targets plus local HTTP CONNECT
and SOCKS5 proxy servers exercise the probe, a throwaway `$DSH_HOME` exercises
storage and encryption, and client tests cover the store plus the built bundle's
slot registrations. The running Web Host was also exercised with a browser:
the **Прокси** sidebar row opens the panel, and create/edit/test/delete plus
password clearing were verified against the live Remote endpoints.

## Limitations and integration

See [`docs/implementation.md`](docs/implementation.md) for decisions,
failure behavior, step-2 limitations and the concrete `dsh-telegram`
integration checklist.

Short version: this package is a registry, not a process-wide HTTP dispatcher.
It cannot make arbitrary `fetch()` calls use a stored proxy; consumers resolve
a proxy and configure their own transport. Non-owner Remote principals are
denied by the default Remote access policy; the namespace is intended for the
local owner's UI in step 1.
