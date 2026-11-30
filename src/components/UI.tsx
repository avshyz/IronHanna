import {
  AnimatePresence,
  motion,
  useDragControls,
  useMotionValue,
  useScroll,
  useTransform,
  type HTMLMotionProps,
  type Variants,
} from 'framer-motion'
import { createContext, useContext, useEffect, useMemo, useRef, type ReactNode } from 'react'
import { haptic } from '../lib/haptics'
import { sfx } from '../lib/sound'
import { easeDrawer, exit as exitT, press as pressT, push as iosPush, springUI } from '../lib/motion'
import { IconBack } from './Icons'

/** default UI spring — critically damped, no overshoot on button-driven changes */
export const spring = springUI

/** How the current navigation is animating: direction and whether a modal is involved. */
export interface NavTransition {
  dir: number
  modal: boolean
}
export const NavCtx = createContext<NavTransition>({ dir: 1, modal: false })

const isStandalone = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true)

/** Button with press feedback + haptic tick. */
export function Btn({
  children,
  className = '',
  hapticKind = 'tap',
  press = 0.97,
  onClick,
  ...rest
}: HTMLMotionProps<'button'> & { hapticKind?: Parameters<typeof haptic>[0] | null; press?: number }) {
  return (
    <motion.button
      whileTap={{ scale: press }}
      transition={pressT}
      className={className}
      onClick={(e) => {
        if (hapticKind) haptic(hapticKind)
        onClick?.(e)
      }}
      {...rest}
    >
      {children}
    </motion.button>
  )
}

function screenVariants(isModal: boolean): Variants {
  return {
    initial: ({ dir, modal }: NavTransition) => {
      if (modal && dir > 0 && isModal) return { y: '100%', x: 0, zIndex: 3 }
      if (modal && dir < 0) return { scale: 0.94, opacity: 0.5, borderRadius: 14, zIndex: 0 }
      if (dir > 0) return { x: '100%', zIndex: 3 }
      return { x: '-30%', opacity: 0.6, zIndex: 0 }
    },
    animate: { x: 0, y: 0, scale: 1, opacity: 1, borderRadius: 0, zIndex: 1, transition: iosPush },
    exit: ({ dir, modal }: NavTransition) => {
      if (modal && dir > 0) return { scale: 0.94, opacity: 0.5, borderRadius: 14, zIndex: 0, transition: iosPush }
      if (modal && dir < 0 && isModal) return { y: '100%', zIndex: 3, transition: iosPush }
      if (dir > 0) return { x: '-30%', opacity: 0.6, zIndex: 0, transition: iosPush }
      return { x: '100%', zIndex: 3, transition: iosPush }
    },
  }
}

interface ScreenProps {
  title?: string
  /** big collapsing title at the top of the content */
  large?: boolean
  back?: { label?: string; onClick: () => void }
  left?: ReactNode
  right?: ReactNode
  /** fixed toolbar content at the bottom */
  bottom?: ReactNode
  modal?: boolean
  /** scrolls content back to top whenever this changes */
  scrollKey?: string | number
  children: ReactNode
}

/** An iOS-style screen: blurred nav bar, collapsing large title, push/modal transitions, edge swipe back. */
export function Screen({ title, large, back, left, right, bottom, modal = false, scrollKey, children }: ScreenProps) {
  const ctx = useContext(NavCtx)
  const scrollRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
  }, [scrollKey])
  const { scrollY } = useScroll({ container: scrollRef })
  const barOpacity = useTransform(scrollY, large ? [24, 44] : [0, 8], [0, 1])
  const titleOpacity = useTransform(scrollY, large ? [30, 46] : [0, 1], large ? [0, 1] : [1, 1])
  const largeScale = useTransform(scrollY, [-120, 0], [1.12, 1])
  const drag = useDragControls()
  const variants = useMemo(() => screenVariants(modal), [modal])
  const swipeBack = !!back && !modal && isStandalone()

  return (
    <motion.div
      className="screen"
      custom={ctx}
      variants={variants}
      initial="initial"
      animate="animate"
      exit="exit"
      drag={swipeBack ? 'x' : false}
      dragListener={false}
      dragControls={drag}
      dragConstraints={{ left: 0, right: 0 }}
      dragElastic={{ left: 0, right: 1 }}
      dragMomentum={false}
      onDragEnd={(_, info) => {
        if (back && (info.offset.x > 110 || info.velocity.x > 600)) back.onClick()
      }}
      style={{ boxShadow: '-10px 0 30px rgba(0,0,0,.5)', transformOrigin: '50% 30%' }}
    >
      <header className="navbar">
        <motion.div className="navbar-bg" style={{ opacity: barOpacity }} />
        <div className="navbar-side">
          {back && (
            <button
              className="nav-back"
              onClick={() => {
                haptic('tap')
                sfx.back()
                back.onClick()
              }}
            >
              <IconBack size={28} />
              {back.label ?? 'Back'}
            </button>
          )}
          {left}
        </div>
        <motion.div className="navbar-title" style={{ opacity: titleOpacity }}>
          {title}
        </motion.div>
        <div className="navbar-side right">{right}</div>
      </header>

      <div ref={scrollRef} className={`screen-scroll ${bottom ? 'has-bottom' : ''}`}>
        {large && title && (
          <motion.h1 className="large-title" style={{ scale: largeScale, transformOrigin: 'left center' }}>
            {title}
          </motion.h1>
        )}
        {children}
      </div>

      {bottom && <div className="toolbar">{bottom}</div>}
      {swipeBack && <div className="edge-swipe" onPointerDown={(e) => drag.start(e)} />}
    </motion.div>
  )
}

/** iOS-style bottom sheet with grabber + drag-to-dismiss. */
export function Sheet({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  const controls = useDragControls()
  // one source of truth: the scrim fades exactly as far as the sheet is dragged down
  const y = useMotionValue(0)
  const scrim = useTransform(y, [0, 420], [1, 0])
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])
  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            key="backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: { duration: 0.5, ease: easeDrawer } }}
            exit={{ opacity: 0, transition: { duration: 0.3, ease: easeDrawer } }}
          >
            <motion.div className="backdrop" style={{ opacity: scrim }} onClick={onClose} />
          </motion.div>
          <motion.div
            key="sheet"
            className="sheet"
            role="dialog"
            aria-modal="true"
            style={{ y }}
            initial={{ y: '100%' }}
            animate={{ y: 0, transition: { duration: 0.5, ease: easeDrawer } }}
            exit={{ y: '100%', transition: { duration: 0.3, ease: easeDrawer } }}
            drag="y"
            dragListener={false}
            dragControls={controls}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0.04, bottom: 1 }}
            dragTransition={{ bounceStiffness: 500, bounceDamping: 40 }}
            onDragEnd={(_, info) => {
              // a flick is enough — distance OR velocity
              if (info.offset.y > 120 || info.velocity.y > 450) onClose()
            }}
          >
            <div className="sheet-grabber-zone" onPointerDown={(e) => controls.start(e)}>
              <div className="sheet-handle" />
            </div>
            {children}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  )
}

/** iOS switch. */
export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className="switch"
      onClick={() => {
        haptic('select')
        onChange(!checked)
      }}
    >
      <motion.span className="switch-knob" animate={{ x: checked ? 20 : 0 }} transition={spring} />
    </button>
  )
}

/** A number that slides when it changes. */
export function RollingNumber({ value, className = '' }: { value: string | number; className?: string }) {
  return (
    <span className={className} style={{ display: 'inline-grid', overflow: 'hidden', verticalAlign: 'bottom' }}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={String(value)}
          initial={{ y: '55%', opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: '-55%', opacity: 0, transition: exitT }}
          transition={springUI}
          style={{ gridArea: '1/1' }}
        >
          {value}
        </motion.span>
      </AnimatePresence>
    </span>
  )
}

const CONFETTI_COLORS = ['#d4ff3a', '#ffffff', '#ff9f0a', '#64d2ff', '#ff375f', '#d4ff3a']

/** One-shot confetti burst. */
export function Confetti({ count = 90, originY = 0.3 }: { count?: number; originY?: number }) {
  const pieces = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => {
        const angle = (Math.PI * 2 * i) / count + Math.random() * 0.5
        const dist = 120 + Math.random() * 260
        return {
          id: i,
          x: Math.cos(angle) * dist,
          y: Math.sin(angle) * dist * 0.8 - 90,
          fall: 420 + Math.random() * 320,
          rot: Math.random() * 900 - 450,
          w: 6 + Math.random() * 6,
          h: 10 + Math.random() * 10,
          color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
          delay: Math.random() * 0.15,
          round: Math.random() > 0.7,
        }
      }),
    [count],
  )
  return (
    <div className="confetti" aria-hidden>
      {pieces.map((p) => (
        <motion.span
          key={p.id}
          style={{
            position: 'absolute',
            left: '50%',
            top: `${originY * 100}%`,
            width: p.w,
            height: p.round ? p.w : p.h,
            borderRadius: p.round ? 99 : 2,
            background: p.color,
          }}
          initial={{ x: 0, y: 0, opacity: 1, rotate: 0, scale: 0.4 }}
          animate={{ x: [0, p.x, p.x * 1.1], y: [0, p.y, p.y + p.fall], rotate: p.rot, opacity: [1, 1, 0], scale: 1 }}
          transition={{ duration: 2.4, delay: p.delay, times: [0, 0.32, 1], ease: ['easeOut', 'easeIn'] }}
        />
      ))}
    </div>
  )
}
