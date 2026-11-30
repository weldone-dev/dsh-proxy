# TASK — dsh-proxy, step 1

Implement a reusable proxy service plugin for DSH. Work only inside
`/root/dsh-proxy`. Read the installed DSH docs under
`/usr/lib/node_modules/@deepseek-ai/dsh/docs/` before using any plugin,
service, storage or Remote API. Do not guess APIs.

## Current state

- `/root/dsh-proxy` is a bundle package: `package.json` declares
  `dsh.bundle.patch`, `cordis.patch.yml` inserts the Host entry `index.js`.
- `index.js` is a scaffold that only logs load/unload.
- `README.md` contains the intended contract.

## Goal

Build a service-only plugin that other DSH plugins can consume.

1. Host service `ctx.proxies` with proxy CRUD:
   - fields: `id`, `title`, `protocol` (`socks5`, `socks5h`, `http`,
     `https`), `host`, `port`, `username`, `tags`, timestamps;
   - password stored separately and never returned by the service's public
     read methods; `hasPassword` is exposed instead;
   - `list`, `get`, `create`, `update`, `remove`;
   - `resolve(id)` returns the full connection descriptor including the
     password; it is Host-only and must not be exposed through Remote;
   - emit a change event (`proxy/changed` or an equivalent documented event)
     after mutations.
2. Storage: durable SQLite under the DSH home (for example
   `$DSH_HOME/storages/proxy.sqlite`). Use Node's built-in `node:sqlite` or a
   dependency that is already resolved in the profile. Create the schema on
   first use; no manual migration step.
3. Secrets: encrypt passwords at rest with AES-256-GCM. Keep the key in a
   `0600` file under `$DSH_HOME` (for example `$DSH_HOME/proxy.key`) or an
   environment variable; generate it on first use. Never log passwords.
4. Remote namespace `proxy` for UI consumers:
   - `list`, `get`, `create`, `update`, `remove`, `test`;
   - responses never contain the password, only `hasPassword`;
   - follow the Typert Remote pattern used by shipped controllers
     (`@deepseek-ai/dsh-typert-protocol`, `@Remote` decorators).
5. `test(id)` checks the proxy:
   - TCP connect to `host:port` with a short timeout;
   - for `http`/`https`, perform a CONNECT handshake;
   - for `socks5`/`socks5h`, perform the SOCKS5 greeting and connect;
   - if feasible, fetch an exit IP through the proxy and return `exitIp`;
   - return `{ ok, latencyMs, exitIp?, error? }` and never throw for an
     unreachable proxy.
6. Documentation: update `README.md` with the final service API, storage
   location, key handling, RPC methods and a consumer example. Add
   `docs/implementation.md` with decisions and limitations.
7. Tests: add a small `node --test` or script-based smoke test for
   create/list/update/remove without network, plus a test for encryption
   round-trip. A live proxy test is optional and must be skipped when no
   proxy is configured.

## Constraints

- No Telegram-specific code, no account assignment, no UI panel.
- Do not modify shipped DSH packages or the `dsh-telegram` project.
- Keep the bundle installable from a local path: valid `package.json`
  exports, `dsh.bundle.patch`, no client module in this step.
- The service must tolerate being loaded with no proxies and no network.
- If another plugin is not installed, it must simply not use the service;
  `dsh-proxy` must not depend on `dsh-telegram`.

## Definition of done

- `dsh plugin --profile web add /root/dsh-proxy` succeeds.
- The bundle appears enabled in **Plugins**; `dsh-proxy` logs a ready service.
- From a DSH session or a test script, `ctx.proxies` can create, list, update,
  resolve, test and remove a proxy.
- The SQLite database and key file are created with sane permissions.
- Passwords are encrypted at rest and absent from `list`/`get`/Remote results.
- `README.md` and `docs/implementation.md` describe the contract and limits.
- `git init` + commit, then report what works and what remains for consumers.

## Verification

```sh
cd /root/dsh-proxy
node --test
node --check index.js
dsh plugin --profile web add /root/dsh-proxy
systemctl restart dsh-web
curl -sS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3080/
```

Do not restart `dsh-web` from an active Web session; use a detached command or
ask the supervisor to restart it.
