// The port a test server uses, fixed for this checkout and different from other checkouts' (git worktrees).
// A shared fixed port let one checkout's run reuse another checkout's server, and so test that checkout's code,
// or lose the server halfway when that checkout's run ended.
import { createHash } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/** each server's range of 400 ports (6006 is Storybook's) */
const BASE = { e2e: 5200, pwa: 5600, accel: 6100, storybook: 6500 }

const root = realpathSync(fileURLToPath(new URL('..', import.meta.url)))
const offset = createHash('sha1').update(root).digest().readUInt32BE(0) % 400

/** @param {keyof typeof BASE} server */
export const checkoutPort = (server) => BASE[server] + offset
