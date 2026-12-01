import { useEffect, useRef, useState } from 'react'

/**
 * ?debug=fps — on-device frame meter. Measures the page's own frame cadence (requestAnimationFrame):
 * fps over the last second, the worst frame in the last 2s, and how many frames ran long (> 1.5× budget).
 * A steady ~60 on iPhone Safari is its default page cap; dips / long frames mean main-thread jank.
 */
export function FpsMeter() {
  const [stats, setStats] = useState({ fps: 0, worst: 0, long: 0, hz: 0 })
  const frames = useRef<number[]>([])
  useEffect(() => {
    let raf = 0
    let last = performance.now()
    const tick = (t: number) => {
      frames.current.push(t - last)
      last = t
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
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
    }
  }, [])
  const bad = stats.long > 0 || stats.fps < stats.hz * 0.9
  return (
    <div className="fps-meter" style={{ background: bad ? '#ff375f' : '#30d158' }}>
      {stats.fps} fps · {stats.hz}Hz · worst {stats.worst}ms · long {stats.long}
    </div>
  )
}
