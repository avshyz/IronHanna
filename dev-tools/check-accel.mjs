#!/usr/bin/env node
// Runs dev-tools/accel-test.html in the booted iOS simulator and checks every row in accel-rows.js:
// rows marked 'gpu' must keep moving while the page blocks its own main thread, rows marked 'main' must not.
//
//   npm run test:accel
//
// Needs macOS with Xcode and a booted iPhone simulator. Starts the dev server itself if it isn't running, and waits
// until it serves Motion.
// It opens the page in the simulator's Safari (taking over whatever was open there) and reads two screenshots
// taken a few seconds apart during the freeze. It proves WHERE an animation runs, not how many fps it gets.
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { inflateSync } from 'node:zlib'
import { rows } from './accel-rows.js'
import { checkoutPort } from './port.mjs'

const PORT = Number(process.env.ACCEL_PORT ?? checkoutPort('accel'))
const PAGE = `http://127.0.0.1:${PORT}/dev-tools/accel-test.html`
/** device pixels a box must travel between the two screenshots to count as moving */
const MOVED = 30

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const fail = (msg) => {
  console.error(`\n✗ ${msg}\n`)
  process.exit(2)
}

// xcrun simctl needs the full Xcode, not the Command Line Tools
const env = { ...process.env }
try {
  const dir = execFileSync('xcode-select', ['-p']).toString().trim()
  if (!dir.includes('Xcode') && existsSync('/Applications/Xcode.app')) env.DEVELOPER_DIR = '/Applications/Xcode.app/Contents/Developer'
} catch {}
const simctl = (...args) => execFileSync('xcrun', ['simctl', ...args], { env, stdio: ['ignore', 'pipe', 'pipe'] }).toString()

/** minimal PNG reader: 8-bit RGB / RGBA, not interlaced (what simctl writes) */
function readPng(file) {
  const d = readFileSync(file)
  let pos = 8
  let width = 0
  let height = 0
  let channels = 0
  const idat = []
  while (pos < d.length) {
    const len = d.readUInt32BE(pos)
    const type = d.toString('latin1', pos + 4, pos + 8)
    const body = d.subarray(pos + 8, pos + 8 + len)
    if (type === 'IHDR') {
      width = body.readUInt32BE(0)
      height = body.readUInt32BE(4)
      const [depth, colour, , , interlace] = body.subarray(8)
      channels = { 2: 3, 6: 4 }[colour]
      if (depth !== 8 || !channels || interlace) throw new Error(`unsupported PNG (depth ${depth}, colour type ${colour})`)
    } else if (type === 'IDAT') idat.push(body)
    pos += 12 + len
  }
  const raw = inflateSync(Buffer.concat(idat))
  const stride = width * channels
  const px = Buffer.alloc(stride * height)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]
    const src = y * (stride + 1) + 1
    const out = y * stride
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? px[out + i - channels] : 0
      const b = y ? px[out + i - stride] : 0
      const c = y && i >= channels ? px[out + i - stride - channels] : 0
      let v = raw[src + i]
      if (filter === 1) v += a
      else if (filter === 2) v += b
      else if (filter === 3) v += (a + b) >> 1
      else if (filter === 4) {
        const pa = Math.abs(b - c)
        const pb = Math.abs(a - c)
        const pc = Math.abs(a + b - 2 * c)
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
      px[out + i] = v & 255
    }
  }
  return { width, height, channels, px }
}

/** the boxes are lime (#d4ff3a), possibly dimmed or blurred; nothing else on the page is */
const isBox = (r, g, b) => g > 110 && g - b > 50 && r - b > 30 && r > 80

/** per screen line: how many box pixels, and the sum of their x (for a centroid) */
function scan(img) {
  const count = new Int32Array(img.height)
  const sumX = new Float64Array(img.height)
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const i = (y * img.width + x) * img.channels
      if (isBox(img.px[i], img.px[i + 1], img.px[i + 2])) {
        count[y]++
        sumX[y] += x
      }
    }
  }
  return { count, sumX }
}

/** runs of lines that hold a box = one row of the page each */
function bands({ count }) {
  const out = []
  let start = -1
  let gap = 0
  for (let y = 0; y < count.length; y++) {
    if (count[y] >= 6) {
      if (start < 0) start = y
      gap = 0
    } else if (start >= 0 && ++gap > 8) {
      if (y - gap - start >= 8) out.push([start, y - gap])
      start = -1
    }
  }
  return out
}

const centre = ({ count, sumX }, [y0, y1]) => {
  let n = 0
  let s = 0
  for (let y = y0; y <= y1; y++) {
    n += count[y]
    s += sumX[y]
  }
  return n ? s / n : NaN
}

// ---------------------------------------------------------------------------------------------------------

if (!/\(Booted\)/.test(simctl('list', 'devices', 'booted'))) fail('No booted iOS simulator. Open Simulator (open -a Simulator) and boot an iPhone, then run this again.')

const reachable = async () => {
  try {
    return (await fetch(PAGE)).ok
  } catch {
    return false
  }
}
let server = null
if (!(await reachable())) {
  console.log(`Starting the dev server on :${PORT}…`)
  server = spawn('npx', ['vite', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { stdio: 'ignore' })
  for (let i = 0; i < 40 && !(await reachable()); i++) await sleep(500)
  if (!(await reachable())) {
    server.kill()
    fail(`The dev server did not come up on :${PORT}.`)
  }
}

// The page loads Motion from Vite's dependency bundle. A dev server that has just started (or whose bundle went
// stale, as after a change to vite.config.ts) builds it first, and until it's built the page can't load Motion: its
// Motion rows are skipped and would read as frozen. So wait until it's served.
const MOTION = `http://127.0.0.1:${PORT}/node_modules/.vite/deps/framer-motion.js`
const motionServed = async () => {
  try {
    return (await fetch(MOTION)).ok
  } catch {
    return false
  }
}
for (let i = 0; i < 60 && !(await motionServed()); i++) await sleep(500)
if (!(await motionServed())) {
  server?.kill()
  fail(
    `The dev server on :${PORT} doesn't serve Motion's bundle (${MOTION}), so the page's Motion rows can't run. Its dependency scan may have failed: run \`npx vite --force\` and read what it says.`,
  )
}

let exit = 0
try {
  const dir = mkdtempSync(join(tmpdir(), 'accel-'))
  const shots = [join(dir, 'a.png'), join(dir, 'b.png')]
  console.log(`Opening ${PAGE} in the simulator…`)
  simctl('openurl', 'booted', `${PAGE}?t=${Date.now()}`)
  // the page blocks its main thread from 1.3s to 13.3s after loading; both screenshots land inside that
  await sleep(3200)
  simctl('io', 'booted', 'screenshot', shots[0])
  await sleep(4000)
  simctl('io', 'booted', 'screenshot', shots[1])

  const [a, b] = shots.map((f) => scan(readPng(f)))
  const found = bands(a)
  if (found.length !== rows.length)
    fail(
      `Found ${found.length} rows on screen but accel-rows.js has ${rows.length}. The page did not load, or its rows no longer fit on one screen (make them smaller, or split the page).\nScreenshots: ${shots.join(', ')}`,
    )

  const results = rows.map((row, i) => {
    const dx = centre(b, found[i]) - centre(a, found[i])
    const moved = Math.abs(dx) > MOVED
    return { row, dx, moved, ok: moved === (row.expect === 'gpu') }
  })
  const byId = Object.fromEntries(results.map((r) => [r.row.id, r]))
  if (byId['js-raf'].moved) fail(`The JS control row moved, so the main thread was not blocked when the screenshots were taken. Run it again.\nScreenshots: ${shots.join(', ')}`)
  if (!byId['waapi-cubic'].moved) fail(`The known-good control row did not move, so nothing can be concluded. Is the simulator's Safari showing the page?\nScreenshots: ${shots.join(', ')}`)

  console.log('\nWhile the main thread was blocked:\n')
  for (const { row, dx, moved, ok } of results) {
    const what = moved ? `moved ${String(Math.round(Math.abs(dx))).padStart(4)}px` : 'did not move '
    console.log(`  ${ok ? '✓' : '✗'}  ${what}  ${row.expect === 'gpu' ? 'GPU ' : 'main'}  ${row.label}`)
  }
  const bad = results.filter((r) => !r.ok)
  if (bad.length) {
    exit = 1
    console.error(`\n✗ ${bad.length} row${bad.length === 1 ? '' : 's'} did not behave as accel-rows.js expects:`)
    for (const { row, moved } of bad)
      console.error(
        moved
          ? `  - ${row.id}: expected to run on the main thread, but it kept moving — it is GPU-driven here; change its \`expect\` to 'gpu'.`
          : `  - ${row.id}: expected to run on the GPU, but it froze — WebKit runs it on the main thread. Do not ship this technique; find which property or easing disqualifies it.`,
      )
    console.error(`\nScreenshots: ${shots.join(', ')}\n`)
  } else console.log(`\n✓ all ${results.length} rows behave as expected\n`)
} finally {
  server?.kill()
}
process.exit(exit)
