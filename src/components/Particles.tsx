import { motion, type Easing } from 'framer-motion'
import type { CSSProperties } from 'react'

/** one piece of a burst: where it sits, and the path it flies */
export interface Particle {
  key: string | number
  className?: string
  /** size, colour and where it starts from */
  style: CSSProperties
  /** [x px, y px, rotate deg, scale] per keyframe */
  path: [number, number, number, number][]
  opacity: number[]
  times: number[]
  duration: number
  delay?: number
  ease?: Easing | Easing[]
  /** start at the first keyframe even before the delay is up (otherwise it sits as styled until then) */
  fromStart?: boolean
}

const at = ([x, y, r, s]: [number, number, number, number]) => `translate3d(${x}px, ${y}px, 0) rotate(${r}deg) scale(${s})`

/**
 * A burst of pieces — confetti, sparks, embers, ice crystals. Each one flies its own keyframed path with
 * transform and opacity only, so a hundred of them still run on the compositor.
 */
export function Particles({ items }: { items: Particle[] }) {
  return (
    <>
      {items.map((p) => {
        const transform = p.path.map(at)
        return (
          <motion.span
            key={p.key}
            className={p.className}
            style={p.style}
            initial={p.fromStart ? { opacity: p.opacity[0], transform: transform[0] } : undefined}
            animate={{ opacity: p.opacity, transform }}
            transition={{ duration: p.duration, delay: p.delay, times: p.times, ease: p.ease ?? 'easeOut' }}
          />
        )
      })}
    </>
  )
}

/** a random angle for piece i of n, spread evenly round the circle with some jitter */
export const around = (n: number, i: number, jitter = 0.45) => (Math.PI * 2 * i) / n + (Math.random() - 0.5) * jitter
