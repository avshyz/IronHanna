import { debug } from './debug'
// WebAudio synth — no audio files needed.
// iOS Safari only lets audio start from a gesture that *completes* (touchend / click), and can suspend the
// context again (backgrounding, silent mode, another app taking audio). We unlock on gestures — but
// cheaply: ctx.resume() activates the audio session synchronously on iOS, which costs a long frame, so it
// must NOT run on every tap. Once running, an unlock is a no-op; while the system keeps it suspended we
// retry at most every few seconds.
// Note: like all web audio on iPhone, sounds are muted while the phone is in silent mode.
let ctx: AudioContext | null = null
let muted = false
let resuming = false
let lastAttempt = -Infinity
let primed = false

export function setMuted(m: boolean) {
  muted = m
}

export function unlockAudio() {
  if (debug.noSound || muted) return
  try {
    if (!ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      ctx = new AC()
    }
    if (ctx.state === 'running' || resuming) return
    const now = performance.now()
    if (now - lastAttempt < 3000) return
    lastAttempt = now
    resuming = true
    void ctx
      .resume()
      .catch(() => {})
      .finally(() => {
        resuming = false
      })
    // a silent blip inside the first gesture is what actually unlocks iOS — once is enough
    if (!primed) {
      primed = true
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      g.gain.value = 0
      o.connect(g).connect(ctx.destination)
      o.start()
      o.stop(ctx.currentTime + 0.01)
    }
  } catch {
    /* audio unavailable */
  }
}

if (typeof window !== 'undefined') {
  // play alongside the user's music (and respect the silent switch) rather than stopping it
  const nav = navigator as Navigator & { audioSession?: { type: string } }
  try {
    if (nav.audioSession) nav.audioSession.type = 'ambient'
  } catch {
    /* not supported */
  }
  // touchend for iOS, click for everything else (a tap fires both; the guards above make the 2nd free)
  for (const ev of ['touchend', 'click']) window.addEventListener(ev, unlockAudio, { passive: true, capture: true })
}

type Wave = OscillatorType

function tone(freq: number, start: number, dur: number, vol = 0.3, type: Wave = 'square', slideTo?: number) {
  if (!ctx || muted || debug.noSound) return
  if (ctx.state !== 'running') unlockAudio() // throttled — never a resume() per tap
  const o = ctx.createOscillator()
  const g = ctx.createGain()
  o.type = type
  const t = ctx.currentTime + start
  o.frequency.setValueAtTime(freq, t)
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur)
  g.gain.setValueAtTime(0.0001, t)
  g.gain.exponentialRampToValueAtTime(vol, t + 0.012)
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  o.connect(g).connect(ctx.destination)
  o.start(t)
  o.stop(t + dur + 0.03)
}

function noise(start: number, dur: number, vol = 0.15, from = 2000, to = 400) {
  if (!ctx || muted || debug.noSound) return
  const len = Math.floor(ctx.sampleRate * dur)
  const buf = ctx.createBuffer(1, len, ctx.sampleRate)
  const data = buf.getChannelData(0)
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1
  const src = ctx.createBufferSource()
  src.buffer = buf
  const f = ctx.createBiquadFilter()
  f.type = 'bandpass'
  const t = ctx.currentTime + start
  f.frequency.setValueAtTime(from, t)
  f.frequency.exponentialRampToValueAtTime(to, t + dur)
  const g = ctx.createGain()
  g.gain.setValueAtTime(vol, t)
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  src.connect(f).connect(g).connect(ctx.destination)
  src.start(t)
}

export const sfx = {
  tap: () => tone(1400, 0, 0.03, 0.06, 'sine'),
  select: () => tone(880, 0, 0.06, 0.12, 'triangle'),
  set: () => {
    tone(660, 0, 0.08, 0.18, 'triangle')
    tone(990, 0.07, 0.12, 0.18, 'triangle')
  },
  next: () => {
    tone(523, 0, 0.08, 0.16, 'triangle')
    tone(784, 0.06, 0.14, 0.16, 'triangle')
  },
  skip: () => noise(0, 0.22, 0.25, 3000, 300),
  back: () => tone(700, 0, 0.12, 0.14, 'triangle', 440),
  tick: () => tone(660, 0, 0.09, 0.18),
  restDone: () => {
    tone(988, 0, 0.18)
    tone(988, 0.24, 0.18)
    tone(1319, 0.48, 0.45)
  },
  fanfare: () => {
    // da-da-da-DAAA, with a fifth on top
    const seq: [number, number, number][] = [
      [523, 0, 0.12],
      [659, 0.13, 0.12],
      [784, 0.26, 0.12],
      [1047, 0.42, 0.6],
    ]
    seq.forEach(([f, s, d]) => {
      tone(f, s, d, 0.2, 'square')
      tone(f * 1.5, s, d, 0.07, 'triangle')
    })
    tone(784, 0.42, 0.6, 0.12, 'triangle')
    noise(0.42, 0.5, 0.12, 6000, 1500)
  },
  /** week complete: drum roll → brass stabs → big held chord with a cymbal and a sparkle run (longer and
   *  fuller than the workout fanfare, so finishing a week sounds like a bigger deal) */
  weekFanfare: () => {
    // drum roll, building
    for (let i = 0; i < 12; i++) noise(i * 0.045, 0.05, 0.04 + i * 0.012, 2500, 900)
    // two stabs: G → C
    ;[[392, 0.58], [523, 0.74]].forEach(([f, t]) => {
      tone(f, t, 0.12, 0.16, 'sawtooth')
      tone(f * 2, t, 0.12, 0.08, 'triangle')
    })
    // big C major chord, held
    ;[262, 330, 392, 523, 659].forEach((f, i) => tone(f, 0.92, 1.3, i < 2 ? 0.1 : 0.08, i % 2 ? 'triangle' : 'sawtooth'))
    noise(0.92, 1.1, 0.16, 9000, 3000)
    // sparkles tumbling down over the chord
    ;[2093, 1760, 1568, 1319, 1175, 1047].forEach((f, i) => tone(f, 1.05 + i * 0.07, 0.25, 0.07, 'sine'))
  },
  /** starting the next week: a quick rising run with a sparkle on top — a small "level up", about half a second */
  levelUp: () => {
    ;[523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.07, 0.16, 0.15, 'triangle'))
    tone(1568, 0.3, 0.32, 0.08, 'sine')
    noise(0.28, 0.22, 0.05, 8000, 3000)
  },
  /** the streak number jumping up at the flame: a quick rising blip */
  hop: () => tone(330, 0, 0.13, 0.1, 'square', 700),
  /** streak earned — the number hits the flame: a thud and a crack of sparks, a coin-like two-note ring,
   *  and a whoosh underneath as the flame catches */
  streak: () => {
    tone(170, 0, 0.1, 0.26, 'sine', 80)
    noise(0, 0.1, 0.14, 7000, 2000)
    tone(988, 0.02, 0.09, 0.13, 'square')
    tone(1319, 0.1, 0.45, 0.13, 'square')
    tone(2637, 0.1, 0.32, 0.04, 'sine')
    noise(0.05, 0.4, 0.07, 700, 5000)
  },
  /** streak frozen: a breath of cold air and a glassy chime falling into place */
  freeze: () => {
    noise(0, 0.55, 0.09, 9000, 2500)
    ;[2093, 1568, 1319, 1047].forEach((f, i) => tone(f, 0.2 + i * 0.09, 0.5, 0.09, 'sine'))
    tone(3136, 0.56, 0.6, 0.04, 'sine')
  },
  pr: () => {
    ;[784, 988, 1175, 1568].forEach((f, i) => tone(f, i * 0.08, 0.22, 0.14, 'sine'))
  },
}
