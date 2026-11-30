# dsh-proxy: implementation notes

This document records what was decided, why, and what remains. It is the
maintainer-facing companion to `README.md`.

## Scope

`dsh-proxy` is a dual-face bundle:

- Host service `ctx.proxies`: CRUD, `resolve`, `test`, change event.
- Remote namespace `proxy`: six password-free endpoints for UI consumers.
- Durable SQLite storage and AES-256-GCM password encryption.
- Web client module: the sidebar **Прокси** panel with list, create/edit,
  delete and per-row tunnel test.
- No Telegram code and no settings card.

The package must load with zero proxies and no network: nothing is contacted at
startup, and `test` is the only network path. The panel itself only calls the
local `/api` Remote route.

## Package shape

```
index.js                  Host entry: Typert contribution + ProxyService
client.js                 built browser bundle (committed artifact)
cordis.patch.yml          one insert row naming this package
scripts/build-client.mjs  esbuild wrapper for client.js
src/client/index.jsx      client entry: mount Remote, register slots
src/client/ProxyPanel.jsx panel, list rows, dialogs
src/client/ProxyFormModal.jsx create/edit form
src/client/store.js       observable list/test/dialog state
src/client/remote.js      browser-side Remote contribution
src/client/styles.css     DSH-token panel styles
src/client/icons.jsx      sidebar glyph
src/paths.js              $DSH_HOME resolution and file layout
src/secrets.js            key load/create + AES-256-GCM SecretBox
src/store.js              node:sqlite schema and row mapping
src/validate.js           input normalization and field errors
src/registry.js           side-effecting CRUD/probe engine (no Cordis)
src/probe.js              CONNECT/SOCKS5 tunnels + exit IP
src/service.js            `proxies` Cordis Service, event forwarding
src/remote-contract.js    shared Typert spec and Zod schemas
test/                     offline node --test suite including client tests
```

The layering is deliberate: `ProxyRegistry` owns IO and is testable without a
Cordis context; `ProxyService` only adds the service key, the Typert binding and
`ctx.emit`. The Host entry constructs the service directly
(`new ProxyService(ctx)`), the same pattern the shipped API gateway uses for its
client service.

## Web client module

`package.json` declares `dsh.client` (`platform: 'web'`, injects
`@deepseek-ai/dsh-client-ui-primitives`) and exports the built bundle as
`./client`. `client.js` is a classic script wrapped in
`window.__ModuleLoader__.load({ id: 'dsh-proxy', factory })`; React, Zod,
Cordis and the UI primitives stay external and come from the Web shell's module
table. `scripts/build-client.mjs` produces that wrapper with esbuild; the
artifact is committed so a local `dsh plugin add` serves it without a build step.

The entry mounts the same contribution the Host registers
(`createTypertRemoteInfo(remoteSpec, z)` from `remote-info`), then registers:

- `sidebar.panellist` id `proxy`, order 21, label `Прокси`, with a globe glyph;
- `main[key=proxy]`, injecting a `ProxyClientStore` into the panel.

It waits for `ctx.remoteAccess.whenAccess('proxy/list', …)` before registering,
matching the shipped dual-face pattern. The panel reads every row from
`proxy/list`; the create/edit form is the only place that sends a password, and
`proxy/list`/`proxy/get`/`proxy/test` never return one. Edit semantics are the
protocol's: an omitted `password` keeps the stored secret, a string rotates it,
and `null` clears it; the form exposes the clear action as a checkbox.

### The `delete` endpoint name

The Remote namespace service reserves `remove` (and other prototype names) for
uninstalling a mounted method. A client contribution that exposes
`proxy/remove` therefore fails activation with:

```
client api: method "proxy/remove" conflicts with its namespace service
```

The public endpoint is `proxy/delete` and the service method is `delete`.
`ProxyRegistry.remove` stays internal: the change event still says
`type: 'removed'`, because it describes the mutation, not the RPC name. This is
the one API name change from the initial service-only revision.

### Dialog layering workaround

The UI primitives' dialog renders its backdrop in a portal above the panel but,
in this Chromium build, panel text behind the dialog can be composited through
the dialog surface (a layer-order artifact, reproducible with a plain opaque
dialog background). The client hides the direct children of `.px-body` while a
dialog is open (`data-dialog-open`); the header and the dialog itself remain
visible/interactive. This has no security meaning: passwords are absent from
the DOM regardless. It is a rendering workaround, not an access control.

## Why a hand-maintained Typert spec instead of `@Remote` decorators

The bundle is plain JavaScript and has no TypeScript build step. Node does not
execute TypeScript decorator syntax, and the DSH plugin contract for a local
bundle is a plain ESM entry. `@deepseek-ai/dsh-typert-protocol` explicitly
supports manual contributions: `createTypertRemoteInfo(spec, zod)` builds the
same lazy descriptors a generated artifact produces, and
`TypertRemoteService` supplies the `typertRemote` binding the Gateway validates.

This is the documented equivalent used by `dsh-telegram`; it is not a private
API. The spec lives in `src/remote-contract.js`, imports only `zod`, and is
exported as `dsh-proxy/remote-contract` so a consumer's browser bundle can
mount the identical contract without a generator. Every parameter carries both
`codec` and `strictCodec`; the latter is required for `input({ strict: true })`
and was a real bug caught by `test/remote-contract.test.js`.

If a later step introduces a TypeScript build, the spec can be replaced by a
generated `typert.remote-client.js` artifact without changing the service or
the wire shapes.

## Service key vs Remote namespace

- Cordis service key: `proxies` (plural, a registry of named members).
- Remote namespace: `proxy` (the task's contract).

`TypertRemoteService` takes the namespace as an option, and the Gateway
validates that the binding's namespace equals each descriptor's namespace. The
service key is what `descriptor.service` names, so remote dispatch resolves
`ctx.get('proxies')` while clients call `proxy/*`.

`resolve` is absent from the spec on purpose. The Gateway resolves only
registered endpoints; there are no `@Remote` markers on the service, so source
mode cannot discover an undeclared method either. A `proxy/resolve` call fails
with `gateway/invocation-unavailable`. The regression test asserts that the
endpoint list contains no `resolve` and that the prototype still has the
method.

## Storage decisions

**Why `node:sqlite`.** Node 24 ships `DatabaseSync`; the DSH installation does
not carry `dsh-storage-sqlite` in this profile, and the task allows the built-in
module. Avoiding a native dependency keeps the local bundle installable and
removes a build-approval step.

**Location.** `$DSH_HOME/storages/proxy.sqlite` matches the harness's existing
`storages/` convention (`workspace.json` lives beside it). `$DSH_HOME/proxy.key`
sits at the home root, as the task suggests. Resolution follows DSH precedence:
explicit option, `$DSH_HOME`, `~/.dsh`.

**Schema.**

```sql
CREATE TABLE proxies (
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
```

Tags are a JSON array because the UI treats them as an opaque label list; no
query filters by tag in step 1. Timestamps are ISO-8601 UTC strings, which sort
lexicographically. `PRAGMA user_version` carries the schema version; a newer
version refuses to open instead of guessing. The schema is created with
`CREATE TABLE IF NOT EXISTS`, so there is no migration step for a fresh home.

**Concurrency.** WAL plus `busy_timeout = 5000` lets a second short-lived
process (a CLI, a verification instance) read or write while the Web Host owns
the file. All writes are synchronous; the in-process mutation order is the
Cordis call order. Cross-process change notification is not implemented.

**Permissions.** `storages/` is created `0700`; the database and its WAL/SHM
sidecars are chmodded `0600` after open and after each write, because SQLite
recreates sidecars with the process umask. The key file is created with
`mode: 0600, flag: 'wx'` and chmodded again, so an existing key is never
overwritten and a creation race falls back to the winner's key.

## Secrets design

**Cipher.** AES-256-GCM, 12-byte random IV per encryption, 16-byte tag. The
envelope is self-describing:

```
v1.<base64 iv>.<base64 tag>.<base64 ciphertext>
```

The version prefix allows a future format change without a schema migration.
The tag authenticates IV, ciphertext and AAD (none); tampering with any part
fails decryption, which surfaces as `proxy/secret-unavailable`.

**Key.** Precedence is `$DSH_PROXY_KEY` (non-empty) then the key file. The
variable accepts 64 hex characters or base64 for exactly 32 bytes. With the
variable set, the file is neither read nor created, so a deployment can inject
the key as a systemd secret. The service logs only `key=env:DSH_PROXY_KEY` or
the file path; it never logs key material.

**Fail-closed behavior.** If the key is missing/corrupt, the database still
opens: `list`/`get`/`delete` and password-free creates keep working, while
anything that needs plaintext fails with `proxy/secret-unavailable`. This is
better than making the whole registry unreadable because of one bad file.

**Plaintext lifetime.** `create` and `update` receive a password string from
the caller and encrypt it in the same synchronous call. `resolve` decrypts into
a returned object; the caller is responsible for not persisting it. No
plaintext is stored in a field, a log, an error, or a Remote result. Errors from
decryption deliberately do not include the ciphertext.

**Rotation.** There is no re-encryption command in step 1. Losing the key makes
stored passwords unrecoverable; changing the key requires re-entering each
password through `update`. A future `rotateKey()` would decrypt every row and
rewrite it under the new key, with the old key still required.

## Health check

The check is intentionally protocol-level:

1. **TCP/TLS connect** to `host:port`. For `https`, `tls.connect` with SNI and
   default certificate verification.
2. **HTTP/HTTPS proxy**: write
   `CONNECT <exit-target>:<port> HTTP/1.1` with `Proxy-Authorization: Basic`
   when a username is configured; parse the status line. 407 is reported as a
   credential failure, other non-2xx as the status code.
3. **SOCKS5**: greeting with `0x00` and, when a username exists, `0x02`;
   RFC 1929 sub-negotiation when selected; `CONNECT` to the exit target.
   `socks5h` sends `ATYP=3` (domain), `socks5` resolves locally with
   `dns.lookup` and sends `ATYP=1/4`. Reply codes map to readable failures.
4. **Latency** is fixed once the tunnel is established, before the optional
   exit-IP request.
5. **Exit IP**: an HTTP `GET /?format=text` to `api.ipify.org:443` through the
   tunnel, with TLS to the target. The body is validated with `net.isIP`.
   Failure here is swallowed: the tunnel is the health signal, the IP is a
   bonus.

Timeouts are one shared deadline (default 8 s, `$DSH_PROXY_TEST_TIMEOUT_MS`).
The probe is written with raw `net`/`tls`/`node:dns`; no `undici` dependency is
needed, and SOCKS5 (which `dsh-http-proxy` explicitly does not support) works.

A local-DNS lookup for `socks5` is not cancellable by the deadline; the OS
resolver bounds it. This is documented rather than hidden.

## Validation and errors

Validation lives in `src/validate.js` and runs for both host and Remote calls,
so the UI cannot smuggle a record the service would reject. Errors are
`RemoteError`s with stable codes (`proxy/not-found`, `proxy/invalid-input`,
`proxy/storage-unavailable`, `proxy/secret-unavailable`), which the Gateway
passes through unchanged. `details.issues[0].path` names the offending field;
passwords never appear in a message.

`get` uses `null` rather than `undefined` so the Remote result is JSON-safe.
`delete` resolves `null` for the same reason. This is a deliberate deviation
from the scaffold README's planned `Promise<void>`.

## Change event

`proxy/changed` is emitted after the store mutation returns, so listeners never
observe a change that is not durable. The payload includes the full
password-free view, including for `removed` (so a consumer holding the id can
find the title it just lost). Listener exceptions are caught and logged: the
commit already happened and must not become a caller-visible failure. The event
is in-process; `DomainChanged`-style cross-process push is out of scope.

## Failure behavior

| Situation | Behavior |
|---|---|
| No proxies, no network | Service loads, `list` is empty, nothing contacts the network. |
| `$DSH_HOME` unwritable | Plugin still loads; logs `loaded without storage`; calls fail `proxy/storage-unavailable`. |
| Key missing/corrupt | Metadata works; password paths fail `proxy/secret-unavailable`; `test` returns `ok:false`. |
| Unknown id | `get` → `null`; other methods → `proxy/not-found`. |
| Proxy unreachable / auth rejected | `test` → `{ ok:false, latencyMs, error }`; never throws. |
| Second process writes | WAL + busy timeout; the first process sees the new rows on its next read. |
| Newer schema on disk | Open fails with a version message; no destructive migration. |
| `dsh.client` declared, `./client` missing | Web boot activation fails loudly; run `pnpm run build:client`. |

## Tests

`node --test` runs offline:

- `secrets.test.js`: key file generation, `0600`, reuse, environment override,
  hex/base64 decoding, round-trip, unique IVs, wrong-key and tamper rejection.
- `store.test.js`: schema creation, CRUD, reopen persistence, WAL-compatible
  reads, `0600` database, newer-version refusal.
- `registry.test.js`: CRUD, password-free views, raw-SQLite ciphertext check,
  host-only `resolve`, password rotation/clearing, no-op updates, event
  sequence, not-found and validation codes, reopen with the same key, storage
  failure surface.
- `probe.test.js`: local HTTP CONNECT and SOCKS5 servers (with and without
  RFC 1929 auth), `socks5` vs `socks5h` addressing, rejected credentials,
  unreachable port. The tunnel carries a real HTTP request to a local origin.
- `remote-contract.test.js`: endpoint set (`proxy/delete`), strict codecs,
  absence of `resolve`, strict input parsing.
- `service.test.js`: Cordis service key, binding, CRUD through the service,
  `proxy/changed` delivery, not-found failures.
- `client-store.test.js`: load/create/update/delete/test state transitions,
  failure envelopes, duplicate test-click guard.
- `client-bundle.test.js`: builds `client.js`, executes the module-loader
  wrapper in a sandbox, mounts the contribution, and asserts the `Прокси`
  sidebar row plus `main[key=proxy]` registration.

A live internet proxy test is intentionally absent: the suite must run in a
sandbox and pass deterministically. The fake servers cover the protocol bytes.

## Known limitations and deferred work

- **Registry, not a dispatcher.** Stored proxies do not affect global `fetch`,
  `dsh-http-proxy`, LLM clients or child processes. Consumers must call
  `resolve` and configure their own transport. `dsh-http-proxy` remains the
  process-wide env-policy tool and does not support SOCKS.
- **No non-owner Remote access.** Descriptors declare no resources, so a
  non-owner Principal is denied by the default Remote access policy (the call
  touches `global`). The shipped panel works for the local owner; a multi-user
  deployment needs an explicit resource kind and policy first.
- **The Web panel is the only shipped UI.** Another plugin can mount the same
  Remote contribution and build its own UI; the panel is not a general proxy
  dispatcher.
- **Russian-only UI strings.** The panel matches the current Web locale but does
  not use `ctx.locale`; translating it needs locale resources.
- **In-process events only.** A second DSH process sharing the home sees rows
  but not `proxy/changed`.
- **No SOCKS5 UDP ASSOCIATE**, no proxy chaining, no PAC, no HTTP proxy for
  plain (non-CONNECT) requests beyond the tunnel check.
- **TLS verification is strict** for `https` proxies and the exit-IP leg; a
  corporate MITM proxy needs `NODE_EXTRA_CA_CERTS` in the process, which this
  package neither reads nor sets.
- **Exit-IP endpoint is fixed** to `https://api.ipify.org/?format=text` (no
  per-record override). A deployment that blocks it still gets correct
  `{ ok, latencyMs }` without `exitIp`.
- **Key rotation is manual** and there is no export/import or bulk edit.
- **No pagination/search**: `list` returns every record. Fine for tens of
  proxies; revisit for hundreds.
- **Password length** is capped at 1024 characters; the probe's SOCKS
  username/password fields are capped at 255 bytes by RFC 1929, reported as a
  normal test failure rather than a validation error.
- **Single-writer assumption for events**: in-process ordering is call order;
  there is no transaction around multi-record operations (none exist in step 1).

## Integration with `dsh-telegram`

`dsh-telegram` must not import this package's Host code. The integration is
service-mediated and optional:

1. **Dependency and activation.** Install `dsh-proxy` in the same profile
   (`dsh plugin --profile web add /root/dsh-proxy`). `dsh-telegram` declares
   `proxies` as an optional capability, not a hard `inject`: probe
   `ctx.get('proxies')` at use time so accounts without proxies still work when
   `dsh-proxy` is absent.
2. **Account data.** Store `proxyId: string | null` on the account record. Do
   not copy host/port/username/password into the account store; the proxy can
   be edited or removed independently.
3. **Connect time.** When the real transport lands, call
   `await ctx.proxies.resolve(proxyId)` immediately before connecting, map the
   descriptor to the transport's proxy options (MTProto over SOCKS5/HTTP), and
   drop the object when the connection is established. Never log it.
4. **Removal and edits.** Subscribe to `proxy/changed`; on `removed`, clear the
   account's `proxyId` (or mark the account as direct) and surface a warning.
   On `updated`, reconnect only if the current account uses that proxy.
5. **UI.** `dsh-proxy` now ships its own **Прокси** panel, so the Telegram
   account form can link to it or mount the same `proxy` contribution from
   `dsh-proxy/remote-contract` and call `proxy/list` plus `proxy/test`.
   Render `hasPassword` as a "saved" indicator; never request or display the
   password.
6. **Health.** `proxy/test` is safe to call from a UI button: it resolves
   `{ ok:false, error }` for an unreachable proxy and never throws. Show
   `latencyMs` and `exitIp` when present.
7. **Permissions.** The default Remote policy allows the local owner, which is
   the Web UI case. A future multi-user surface needs an explicit
   `remoteAccess` policy before exposing `proxy/*` to other principals.

Until step 2 of `dsh-telegram` introduces a real transport, no runtime
dependency on this package is needed; the contract above is the handoff.

## Verification record

Run from `/root/dsh-proxy`:

| Command | Result |
|---|---|
| `pnpm install` | dependencies resolved: `@deepseek-ai/dsh-typert-protocol@0.2.2-rc.5`, `zod@4.6.7`, dev `@deepseek-ai/cordis@4.1.0`, `esbuild@0.25.12` |
| `pnpm run build:client` | `client.js` built with the module-loader wrapper (about 46 KiB) |
| `node --check index.js`, `node --check client.js` | pass |
| `node --test` | 42 tests, 8 suites, 0 failures |
| `pnpm run check` | pass |
| `dsh plugin --profile web add /root/dsh-proxy` | exit 0; `dsh-proxy@link:../../../dsh-proxy` installed; profile `dsh.profile.bundles` gained `dsh-proxy` |
| `dsh --profile web --dump-config` | composed tree contains `- id: dsh-proxy / name: dsh-proxy` |
| `dsh plugin --profile web list` | 2 packages: `dsh-proxy`, `dsh-telegram` |
| `/var/log/dsh-web.log` | `[dsh-proxy] service "proxies" ready; remote namespace "proxy" exposes 6 methods; database=/root/.dsh/storages/proxy.sqlite; key=/root/.dsh/proxy.key` |
| file modes | `storages/` `0700`; `proxy.sqlite`, `-wal`, `-shm`, `proxy.key` all `0600` |
| live `POST /api/proxy/list` | `{ ok: true, value: [] }` |
| live `proxy/create` | view with `hasPassword: true`, tags, timestamps; no `password` field |
| live `proxy/update` | renamed view, `updatedAt` advanced |
| live `proxy/test` (closed port) | `{ ok: true, value: { ok: false, latencyMs: 1, error: "connection refused by 127.0.0.1:9" } }` |
| live `proxy/delete` | `{ ok: true, value: null }`; list empty again |
| boot graph | `dsh-proxy/client.js` row present; browser mounts the contribution without an activation warning |
| browser sidebar | **Прокси** row present after Telegram; clicking it opens the panel |
| browser CRUD | create HTTP/HTTPS/SOCKS5H with and without auth; edit title; clear and reset password; delete |
| browser test | closed port renders `connection refused by 127.0.0.1:9`; success path covered by `probe.test.js` and client-store tests |
| live `POST /api/proxy/resolve` | HTTP `404 not found` — the endpoint is not exposed |
| plaintext scan | no password string in `proxy.sqlite*`, no key prefix and no password in `/var/log/dsh-web.log` |
| `curl http://127.0.0.1:3080/` | `401` without the launch-token cookie, `200` with it |

The running Web Host applied the bundle from the profile manifest without a
restart. Adding `dsh.client` required reloading the Host entry (the plugin was
toggled off/on through the profile manager) so the client-module scan picked up
the new row; after that, a page refresh served the bundle and the sidebar row
appeared. `dsh-web` was therefore not restarted during this verification.

