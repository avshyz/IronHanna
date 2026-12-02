import { useEffect, useRef, useState } from 'react'

/**
 * ?debug=fps — on-device frame meter. Measures the page's own frame cadence (requestAnimationFrame):
 * fps over the last second, the worst frame in the last 2s, and how many frames ran long (> 1.5× budget).
 * A steady ~60 on iPhone Safari is its default page cap; dips / long frames mean main-thread jank.
 * A second line keeps the numbers of the last touch (finger down to finger up), so a drag can be read after it's over:
 * its frames, the `work` inside each frame (rAF callbacks, style, layout, paint), and how `busy` the main thread was
 * over the whole touch — everything, touch handlers and renders between frames included.
 */
export function FpsMeter() {
  const [stats, setStats] = useState({ fps: 0, worst: 0, long: 0, hz: 0 })
  const [touch, setTouch] = useState('')
  const frames = useRef<number[]>([])
  useEffect(() => {
    let raf = 0
    let last = performance.now()
    // the frames of the touch in progress (null: no finger down), and how long the main thread worked in each:
    // from the frame's start to the first task after it (every rAF callback, then style, layout and paint)
    let held: number[] | null = null
    let work: number[] = []
    let frameStart = 0
    const after = new MessageChannel()
    after.port1.onmessage = () => {
      if (held) work.push(performance.now() - frameStart)
    }
    // How busy the main thread is: a message loop takes a turn whenever the thread is free, so fewer turns per ms
    // than at its idlest (the best 100ms lately) means it was doing something else. Counting turns, not timing
    // them: Safari's clock only ticks in whole milliseconds.
    const loop = new MessageChannel()
    let turns = 0
    let bucket = { t: performance.now(), turns: 0 }
    let rates: number[] = []
    let touchStart = { t: 0, turns: 0 }
    loop.port1.onmessage = () => {
      turns++
      if ((turns & 31) === 0) {
        const now = performance.now()
        if (now - bucket.t >= 100) {
          rates.push((turns - bucket.turns) / (now - bucket.t))
          if (rates.length > 50) rates = rates.slice(-50)
          bucket = { t: now, turns }
        }
      }
      loop.port2.postMessage(0)
    }
    loop.port2.postMessage(0)
    const tick = (t: number) => {
      frames.current.push(t - last)
      held?.push(t - last)
      last = t
      frameStart = t
      if (held) after.port2.postMessage(0)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    const down = () => {
      held = []
      work = []
      touchStart = { t: performance.now(), turns }
    }
    const up = () => {
      const f = held?.slice(1) // (the first one started before the finger landed)
      held = null
      if (!f || f.length < 5) return
      const sorted = [...f].sort((a, b) => a - b)
      const median = sorted[Math.floor(f.length / 2)]
      const total = f.reduce((a, b) => a + b, 0)
      const inFrame = [...work].sort((a, b) => a - b)
      const r = (n: number) => Math.round(n * 10) / 10
      const idle = Math.max(0, ...rates)
      const rate = (turns - touchStart.turns) / Math.max(1, performance.now() - touchStart.t)
      const busy = idle ? Math.max(0, Math.round((1 - rate / idle) * 100)) : 0
      setTouch(
        `touch: ${Math.round((f.length * 1000) / total)} fps · worst ${r(sorted[sorted.length - 1])}ms · long ${f.filter((d) => d > median * 1.5).length}/${f.length} · work ${r(inFrame[Math.floor(inFrame.length / 2)] ?? 0)}ms · busy ${busy}% (${r((busy / 100) * median)}ms/frame)`,
      )
    }
    addEventListener('pointerdown', down, true)
    addEventListener('pointerup', up, true)
    addEventListener('pointercancel', up, true)
    const iv = setInterval(() => {
      const f = frames.current
      // keep ~2s of frame times
      let sum = 0
      let i = f.length
      while (i > 0 && sum < 2000) sum += f[--i]
      frames.current = f.slice(i)
      const recent = frames.current
      let s1 = 0
      let n1 = 0
      for (let j = recent.length - 1; j >= 0 && s1 < 1000; j--) {
        s1 += recent[j]
        n1++
      }
      const sorted = [...recent].sort((a, b) => a - b)
      const median = sorted[Math.floor(sorted.length / 2)] || 16.7
      const budget = median * 1.5
      setStats({
        fps: s1 ? Math.round((n1 * 1000) / s1) : 0,
        worst: Math.round(Math.max(0, ...recent)),
        long: recent.filter((d) => d > budget).length,
        hz: Math.round(1000 / median),
      })
    }, 250)
    return () => {
      cancelAnimationFrame(raf)
      clearInterval(iv)
      after.port1.close()
      loop.port1.close()
      removeEventListener('pointerdown', down, true)
      removeEventListener('pointerup', up, true)
      removeEventListener('pointercancel', up, true)
    }
  }, [])
  const bad = stats.long > 0 || stats.fps < stats.hz * 0.9
  return (
    <div className="fps-meter" style={{ background: bad ? '#ff375f' : '#30d158' }}>
      {stats.fps} fps · {stats.hz}Hz · worst {stats.worst}ms · long {stats.long}
      {touch && <div>{touch}</div>}
    </div>
  )
}
