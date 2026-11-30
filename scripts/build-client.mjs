#!/usr/bin/env node
/**
 * Build the browser bundle `client.js` from `src/client/`.
 *
 * The DSH client module loader expects a classic script that calls
 * `window.__ModuleLoader__.load({ id, factory })` with a CommonJS factory. We
 * produce the module body with esbuild and wrap it in that documented contract.
 * React, Zod and Cordis are externals supplied by the Web shell's static module
 * table; our own sources (including the shared Remote spec) are bundled in.
 *
 * Usage: pnpm run build:client
 */
import { build } from 'esbuild'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const entry = path.join(root, 'src', 'client', 'index.jsx')
const output = path.join(root, 'client.js')

const result = await build({
  entryPoints: [entry],
  bundle: true,
  write: false,
  format: 'cjs',
  platform: 'browser',
  target: ['es2022', 'chrome111'],
  jsx: 'transform',
  loader: { '.css': 'text' },
  external: [
    'react',
    'react/jsx-runtime',
    'react-dom',
    'react-dom/client',
    'zod',
    '@deepseek-ai/cordis',
    '@deepseek-ai/dsh-client-ui-primitives',
    '@deepseek-ai/dsh-client-ui-slots',
  ],
  legalComments: 'none',
  charset: 'utf8',
  logLevel: 'warning',
})

const body = result.outputFiles[0].text
const banner = 'window.__ModuleLoader__.load({id:`dsh-proxy`,factory:require=>{var module={exports:{}};var exports=module.exports;\n'
const footer = '\nreturn module.exports}});\n//# sourceURL=dsh-proxy/client.js\n'

await writeFile(output, `${banner}${body}${footer}`, 'utf8')

const written = await readFile(output, 'utf8')
if (!written.startsWith('window.__ModuleLoader__.load(')) throw new Error('client bundle wrapper missing')
if (!written.includes('module.exports = __toCommonJS')) {
  throw new Error('client bundle does not expose the plugin exports')
}

console.log(`[dsh-proxy] built client.js (${(written.length / 1024).toFixed(1)} KiB)`)
