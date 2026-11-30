/**
 * Client face of the `proxy` Remote contribution.
 *
 * The browser cannot discover Host descriptors, so the same hand-maintained
 * spec the Host registers is assembled with the browser's Zod and mounted by
 * `ctx.remote.$mount()` in `index.jsx`. This mirrors the pattern used by
 * shipped dual-face plugins.
 */
import { createTypertRemoteInfo } from '@deepseek-ai/dsh-typert-protocol/remote-info'
import { z } from 'zod'

import { remoteSpec } from '../remote-contract.js'

const TYPERT_REMOTE = createTypertRemoteInfo(remoteSpec, z)

export default TYPERT_REMOTE
