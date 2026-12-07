import {
  animate,
  AnimatePresence,
  motion,
  useIsPresent,
  useDragControls,
  useMotionValue,
  useScroll,
  useTransform,
  type HTMLMotionProps,
  type Variants,
} from 'framer-motion'
import { createContext, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { around, Particles, type Particle } from './Particles'
import { debug } from '../lib/debug'
import { DESKTOP_W, isDesktop } from '../lib/desktop'
import { haptic } from '../lib/haptics'
import { sfx } from '../lib/sound'
import { easeDrawer, easeOut, easeOutCSS, glideX, rowSettle, tf, translateX, press as pressT, push as iosPush, dragSnap, springGesture, moveUI } from '../lib/motion'
import { IconBack } from './Icons'


/** How the current navigation is animating: direction and whether a modal is involved. */
export interface NavTransition {
  dir: number
  modal: boolean
  /** finishing onboarding: no slide — the old screen fades out in place while the brand carries over */
  fade?: boolean
  /** a fade where the leaving screen's brand only fades: it doesn't rise toward Home's title (leaving sign-in) */
  brandStays?: boolean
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
  as = 'button',
  onClick,
  ...rest
}: HTMLMotionProps<'button'> & {
  hapticKind?: Parameters<typeof haptic>[0] | null
  press?: number
  /** 'div' for something pressable that holds its own link or button (a button can't contain one) */
  as?: 'button' | 'div'
}) {
  const Tag = (as === 'div' ? motion.div : motion.button) as typeof motion.button
  return (
    <Tag
      role={as === 'div' ? 'button' : undefined}
      tabIndex={as === 'div' ? 0 : undefined}
      // explicit resting transform: without one, Motion releases a transform-string tap to `none`,
      // which it resolves as scale(0) — the button vanished after every tap
      initial={false}
      animate={{ transform: 'scale(1)' }}
      whileTap={{ transform: `scale(${press})` }}
      transition={pressT}
      className={className}
      onClick={(e) => {
        if (hapticKind) haptic(hapticKind)
        onClick?.(e)
      }}
      {...rest}
    >
      {children}
    </Tag>
  )
}

// Screens move with transforms only (GPU). Darkening the covered screen is a separate black layer's
// opacity — never the whole page's opacity, which would make Safari re-render every blurred bar each frame.
// Full transform strings (not x/y/scale) — Motion runs these on the compositor (WAAPI) instead of the JS frame loop.
const T = (x: string, y: string, scale = 1) => `translate3d(${x}, ${y}, 0) scale(${scale})`
const AT_REST = T('0px', '0px')
// px, not %: percentage transforms aren't reliably hardware-accelerated (Motion perf guide). Screens are
// as wide as the app column (≤ 520px; wider on desktop).
const appW = () => (typeof window === 'undefined' ? 390 : Math.min(window.innerWidth, isDesktop() ? DESKTOP_W : 520))
const px = (frac: number) => `${Math.round(appW() * frac)}px`

function screenVariants(isModal: boolean, still: boolean): Variants {
  return {
    initial: ({ dir, modal, fade }: NavTransition) => {
      // a fade, or a screen that never travels in: it is simply there, and what's on it does the entering
      if (fade || (still && dir > 0)) return { transform: AT_REST }
      if (modal && dir > 0 && isModal) return { transform: T('0px', '100vh') }
      // the screen a modal (the workout) closes back to is simply there — it never moved
      if (modal && dir < 0) return { transform: AT_REST }
      if (dir > 0) return { transform: T(px(1), '0px') }
      return { transform: T(px(-0.3), '0px') }
    },
    animate: { transform: AT_REST, transition: iosPush },
    exit: ({ dir, modal, fade }: NavTransition) => {
      if (fade) return { opacity: 0, transition: { duration: 0.25, ease: easeOut } }
      // a modal (the workout) slides up over the screen, which stays as it is (just dimmed, see .screen-dim) —
      // never shrinking: the only zoom-out is the app receding behind a page sheet (the Exercises drawer)
      if (modal && dir > 0) return { transform: AT_REST, transition: iosPush }
      if (modal && dir < 0 && isModal) return { transform: T('0px', '100vh'), transition: iosPush }
      if (dir > 0) return { transform: T(px(-0.3), '0px'), transition: iosPush }
      return { transform: T(px(1), '0px'), transition: iosPush }
    },
  }
}

/** black layer over a screen while another one covers it */
const dimVariants: Variants = {
  initial: ({ dir, fade }: NavTransition) => ({ opacity: !fade && dir < 0 ? 0.45 : 0 }),
  animate: { opacity: 0, transition: iosPush },
  exit: ({ dir, fade }: NavTransition) => ({ opacity: !fade && dir > 0 ? 0.45 : 0, transition: iosPush }),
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
  /** never slides in: the screen is simply there and its content makes the entrance (the celebration screens) */
  still?: boolean
  /** scrolls content back to top whenever this changes */
  scrollKey?: string | number
  /** space reserved above the safe area for the bottom toolbar (px); grow it when something floats above the bar */
  bottomGap?: number
  /** nothing sits in the nav bar (Home): the large title starts near the top instead of below the bar */
  compactTop?: boolean
  /** icon before the large title (Home shows the app logo there) */
  titleIcon?: ReactNode
  /** button shown on the large-title row, aligned with the title (iOS style, e.g. a profile/settings button) */
  titleAccessory?: ReactNode
  /** something small right after the large title (Home: sync's status pill) */
  titleBadge?: ReactNode
  children: ReactNode
}

/** An iOS-style screen: blurred nav bar, collapsing large title, push/modal transitions, edge swipe back. */
export function Screen({ title, large, back, left, right, bottom, modal = false, still = false, scrollKey, bottomGap, compactTop = false, titleIcon, titleAccessory, titleBadge, children }: ScreenProps) {
  const ctx = useContext(NavCtx)
  const scrollRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // instant: the content is fading anyway, and a smooth scroll on top of a fade looks like jank on phones
    scrollRef.current?.scrollTo({ top: 0, behavior: 'instant' })
  }, [scrollKey])
  const { scrollY } = useScroll({ container: scrollRef })
  // (a compact top's large title starts inside the bar's height: the bar and its title come in that much sooner)
  const sooner = compactTop ? 20 : 0
  const barOpacity = useTransform(scrollY, large ? [24 - sooner, 44 - sooner] : [0, 8], [0, 1])
  // a transparent bar still makes Safari compute its backdrop blur every frame something moves under it
  // (e.g. the onboarding logo rising) — take it out of rendering entirely while it's invisible
  const barVisibility = useTransform(barOpacity, (v) => (v > 0.01 ? 'visible' : 'hidden'))
  // a compact top's title row (Home's settings button) lies under the bar's area: until the bar shows, taps go through it
  const barTaps = useTransform(barOpacity, (v) => (compactTop && v < 0.5 ? 'none' : 'auto'))
  const titleOpacity = useTransform(scrollY, large ? [30 - sooner, 46 - sooner] : [0, 1], large ? [0, 1] : [1, 1])
  const largeScale = useTransform(scrollY, [-120, 0], [1.12, 1])
  const drag = useDragControls()
  const variants = useMemo(() => screenVariants(modal, still), [modal, still])
  // arriving by the onboarding's fade: the title rises from where the onboarding's brand was (see .hand-off-in)
  const [handOff] = useState(() => compactTop && !!ctx.fade)
  const swipeBack = !!back && !modal && isStandalone()
  // who's on top: the incoming screen when pushing, the leaving one when going back
  const isPresent = useIsPresent()
  // a fade (onboarding → Home) keeps the outgoing screen on top so you see it dissolve into the one beneath
  const onTop = ctx.fade ? !isPresent : ctx.dir > 0 === isPresent
  // backdrop blur is expensive to re-render while the page moves — swap it for a solid fill mid-slide
  const rootRef = useRef<HTMLDivElement>(null)
  const moving = (on: boolean) => {
    if (on) rootRef.current?.setAttribute('data-moving', '')
    else rootRef.current?.removeAttribute('data-moving')
  }

  return (
    <motion.div
      ref={rootRef}
      className="screen"
      custom={ctx}
      variants={variants}
      initial="initial"
      animate="animate"
      exit="exit"
      onAnimationStart={() => moving(true)}
      onAnimationComplete={() => moving(false)}
      style={{ zIndex: onTop ? 2 : 1, boxShadow: onTop && !ctx.fade ? '-8px 0 24px rgba(0,0,0,.45)' : undefined, transformOrigin: '50% 30%' }}
    >
      <motion.div
        className="screen-drag"
        drag={swipeBack ? 'x' : false}
        dragListener={false}
        dragControls={drag}
        dragConstraints={{ left: 0, right: 0 }}
        dragElastic={{ left: 0, right: 1 }}
        dragMomentum={false}
        dragTransition={dragSnap}
        onDragStart={() => moving(true)}
        onDragEnd={(_, info) => {
          if (back && (info.offset.x > 110 || info.velocity.x > 600)) back.onClick()
          else moving(false)
        }}
      >
      <motion.div className="screen-dim" custom={ctx} variants={dimVariants} initial="initial" animate="animate" exit="exit" aria-hidden />
      <motion.header className="navbar" style={{ pointerEvents: barTaps }}>
        <motion.div className="navbar-bg" style={{ opacity: barOpacity, visibility: barVisibility }} />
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
      </motion.header>

      <div
        ref={scrollRef}
        className={`screen-scroll ${bottom ? 'has-bottom' : ''} ${compactTop ? 'compact-top' : ''}`}
        style={bottomGap != null ? ({ ['--bottom-gap' as string]: `${bottomGap}px` } as React.CSSProperties) : undefined}
      >
        {large && title && (
          <div className={handOff ? 'hand-off-in' : undefined} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, margin: '2px 0 14px' }}>
            <div className="large-title-start">
              <motion.h1 className="large-title" style={{ scale: largeScale, transformOrigin: 'left center', margin: 0 }}>
                <span className="title-lockup">
                  {titleIcon}
                  {title}
                </span>
              </motion.h1>
              {titleBadge}
            </div>
            {titleAccessory}
          </div>
        )}
        {children}
      </div>

      {bottom && <div className="toolbar">{bottom}</div>}
      {swipeBack && <div className="edge-swipe" onPointerDown={(e) => drag.start(e)} />}
      </motion.div>
    </motion.div>
  )
}

// A sheet opens on the drawer curve (iOS's). Closing (a tap outside, a button) is an ease-in-out, so the sheet
// visibly starts to move before it speeds away: the drawer curve covers most of the distance in the first few
// frames — fine for opening, but on the way out it read as the sheet just vanishing.
// (SHEET_OUT's curve is also --ease-sheet-out in styles.css, which the receding app card uses: keep them in step.)
const SHEET_IN = { duration: 0.5, ease: easeDrawer }
const SHEET_OUT = { duration: 0.4, ease: [0.4, 0, 0.2, 1] as const }

// Open sheets, bottom to top. A sheet with another one on top of it steps back like an iOS card stack: it
// shrinks a little toward its top and dims, so the new sheet's edge stands out instead of black on black.
let sheetStack: string[] = []
const stackListeners = new Set<() => void>()
const setStack = (next: string[]) => {
  sheetStack = next
  stackListeners.forEach((l) => l())
}
const subscribeStack = (l: () => void) => {
  stackListeners.add(l)
  return () => stackListeners.delete(l)
}

/** page sheets open right now — the app stays receded while any is up */
let pageSheets = 0
const appEl = () => document.querySelector<HTMLElement>('.app')
/** hand the app card back to its CSS: drop what a drag wrote on it, so it eases from there with the transition */
const releaseApp = (el: HTMLElement) => {
  el.style.transition = ''
  el.style.transform = ''
  el.style.borderRadius = ''
}

export type SheetProps = { open: boolean; onClose: () => void; children: ReactNode; page?: boolean }

/**
 * An iOS-style bottom sheet, with a grabber and drag-to-dismiss. `page` makes it a page sheet — a "sheet with depth" (iOS's card-style page sheet): it fills
 * almost the whole screen, and the app behind recedes into a smaller, rounded card while it's up (and follows
 * the finger back as you drag the sheet down). Its content lays out top to bottom: put the part that scrolls in
 * a `.sheet-scroll`; everything else stays put, and dragging anywhere outside that part moves the sheet.
 * `onClose` is a request (tap outside, drag down, Escape): leave `open` true to refuse it, e.g. to ask first.
 * `tall` keeps it at its full height whatever it holds (a list you filter doesn't make it shrink).
 */
export function Sheet({ open, onClose, children, page = false, tall = false }: SheetProps & { tall?: boolean }) {
  const controls = useDragControls()
  const id = useId()
  const openRef = useRef(open)
  openRef.current = open
  useEffect(() => {
    if (!open) return
    setStack([...sheetStack.filter((x) => x !== id), id])
    return () => setStack(sheetStack.filter((x) => x !== id))
  }, [open, id])
  const covered = useSyncExternalStore(subscribeStack, () => {
    const i = sheetStack.indexOf(id)
    return i >= 0 && i < sheetStack.length - 1
  })
  // the scrim follows the finger while dragging; otherwise it fades on its own so the slide stays on the GPU
  const scrim = useMotionValue(1)
  // does the content fit without scrolling? then the whole sheet can be dragged, not just the grabber
  const sheetRef = useRef<HTMLDivElement>(null)
  const [fits, setFits] = useState(true)
  useEffect(() => {
    // (a page sheet never drags as a whole, so it needn't know)
    if (!open || page) return
    let ro: ResizeObserver | undefined
    const raf = requestAnimationFrame(() => {
      const el = sheetRef.current
      if (!el) return
      const check = () => setFits(el.scrollHeight <= el.clientHeight + 1)
      check()
      ro = new ResizeObserver(check)
      ro.observe(el)
      for (const c of Array.from(el.children)) ro.observe(c)
    })
    return () => {
      cancelAnimationFrame(raf)
      ro?.disconnect()
    }
  }, [open, page])
  // the app recedes while a page sheet is up (CSS transition on transform: compositor), and comes back as it goes
  useEffect(() => {
    if (!open || !page) return
    pageSheets++
    document.documentElement.classList.add('page-sheet-open')
    return () => {
      pageSheets--
      // drop what a drag left on it in the same frame, so it eases back from wherever the finger left it
      const app = appEl()
      if (app) releaseApp(app)
      if (!pageSheets) document.documentElement.classList.remove('page-sheet-open')
    }
  }, [open, page])
  // dragging a page sheet down brings the app forward with it
  const recede = useRef<{ el: HTMLElement; s: number; y: number; r: number } | null>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    if (!open) return
    // a drag-to-close leaves the scrim part-faded; start every open from full
    scrim.set(1)
    // Escape closes the sheet on top only (every open sheet listens; the ones underneath let it pass)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && sheetStack[sheetStack.length - 1] === id) closeRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, scrim, id])
  // Portal to <body>: inside a screen, iOS Safari layers the scroll area under the bottom bar,
  // which would hide the sheet's bottom (e.g. Skip) and let taps hit the bar instead of the backdrop.
  return createPortal(
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            key="backdrop"
            className="backdrop-layer"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: SHEET_IN }}
            // a closing sheet's scrim must not swallow the next tap while it fades
            exit={{ opacity: 0, pointerEvents: 'none', transition: SHEET_OUT }}
          >
            {/* a page sheet leaves the receded app card as it is (black, on the grey behind the app — #root), so
                its backdrop stays clear and just catches the tap that closes it */}
            <motion.div className={`backdrop ${page ? 'clear' : ''}`} style={{ opacity: scrim }} onClick={onClose} />
          </motion.div>
          <motion.div
            key="sheet"
            className="sheet-wrap"
            // while another sheet is open on top, this one is just scenery: a tap on it closes the top sheet
            // (it falls through to that sheet's backdrop) instead of hitting a row in here
            // inert: no taps, no focus, hidden from screen readers (and focus left inside moves out)
            inert={covered || undefined}
            initial={{ transform: 'translate3d(0, 100vh, 0)' }}
            animate={{ transform: 'translate3d(0, 0vh, 0)', transition: SHEET_IN }}
            exit={{ transform: 'translate3d(0, 100vh, 0)', pointerEvents: 'none', transition: SHEET_OUT }}
          >
            {/* steps back while another sheet is open on top of it (transform + a dimming layer: GPU only) */}
            <div className={`sheet-stack ${covered ? 'covered' : ''} ${page ? 'page' : ''}`}>
            {/* the visible sheet is the part you drag, so background and content move together */}
            <motion.div
            ref={sheetRef}
            className={`sheet ${page ? 'page' : fits ? 'fits' : ''} ${tall ? 'tall' : ''}`}
            role="dialog"
            aria-modal="true"
            drag="y"
            // when nothing inside scrolls, the whole sheet is a drag handle (Framer tells taps from drags, so
            // buttons inside still work); when it scrolls, only the grabber drags so the content can scroll
            dragListener={fits && !page}
            dragControls={controls}
            dragConstraints={{ top: 0, bottom: 0 }}
            // pulling up over-stretches a little and springs back (iOS rubber band); down follows the finger
            dragElastic={{ top: 0.1, bottom: 1 }}
            // no fling momentum: letting go just springs back to rest (or closes, below)
            dragMomentum={false}
            dragTransition={dragSnap}
            // a page sheet: anywhere outside its scrolling part (and the row grips) drags it
            onPointerDown={
              page
                ? (e) => {
                    if ((e.target as HTMLElement).closest('.sheet-scroll, .grip, input, textarea')) return
                    controls.start(e)
                  }
                : undefined
            }
            onDragStart={() => {
              const el = page ? appEl() : null
              if (!el) return
              const cs = getComputedStyle(el)
              const m = new DOMMatrixReadOnly(cs.transform)
              recede.current = { el, s: m.a, y: m.f, r: parseFloat(cs.borderTopLeftRadius) || 0 }
            }}
            onDrag={(_, info) => {
              scrim.set(Math.max(0, 1 - Math.max(0, info.offset.y) / 420))
              const r = recede.current
              if (!r) return
              const p = Math.min(1, Math.max(0, info.offset.y) / Math.max(1, sheetRef.current?.offsetHeight ?? 1))
              r.el.style.transition = 'none'
              r.el.style.transform = `translate3d(0px, ${r.y * (1 - p)}px, 0) scale(${r.s + (1 - r.s) * p})`
              r.el.style.borderRadius = `${r.r * (1 - p)}px`
            }}
            onDragEnd={(_, info) => {
              const r = recede.current
              recede.current = null
              const settleBack = () => {
                animate(scrim, 1, springGesture)
                // back into its receded place, with the CSS transition
                if (r) releaseApp(r.el)
              }
              // a flick is enough — distance OR velocity. The owner may turn the close down (and ask something
              // first): then the sheet springs back like a short drag
              if (info.offset.y > 120 || info.velocity.y > 450) {
                onClose()
                requestAnimationFrame(() => openRef.current && settleBack())
              } else settleBack()
            }}
            >
              <div
                className="sheet-grabber-zone"
                onPointerDown={(e) => {
                  if (!fits && !page) controls.start(e)
                }}
              >
                <div className="sheet-handle" />
              </div>
              {children}
            </motion.div>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>,
    document.body,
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
      <motion.span className="switch-knob" initial={false} animate={{ transform: tf(checked ? 20 : 0) }} transition={moveUI} />
    </button>
  )
}

/** A number that slides when it changes. */
const rollVariants = {
  // like an odometer: a bigger number drops in from above, a smaller one floats up from below.
  // transform strings so it runs on the compositor; fast, since +/- gets tapped several times in a row
  // travel in em (≈ % of the digit height, but a resolved length → reliably accelerated, unlike %)
  enter: ({ dir, travel }: Roll) => ({ transform: `translate3d(0, ${(-travel * dir) / 100}em, 0)`, opacity: 0 }),
  center: { transform: 'translate3d(0, 0em, 0)', opacity: 1 },
  exit: ({ dir, travel, dur }: Roll) => ({ transform: `translate3d(0, ${(travel * dir) / 100}em, 0)`, opacity: 0, transition: { duration: dur * 0.75, ease: easeOut } }),
}
type Roll = { dir: number; travel: number; dur: number }

/** One number of a roll. With `centerExit` a leaving number takes no room and stays centred where it was. */
function RollItem({ centerExit, children, ...rest }: Omit<HTMLMotionProps<'span'>, 'children' | 'style'> & { centerExit: boolean; children: ReactNode }) {
  const present = useIsPresent()
  const leaving = centerExit && !present
  return (
    <motion.span {...rest} style={{ gridArea: '1/1', ...(leaving ? { width: 0, justifySelf: 'center', display: 'flex', justifyContent: 'center', whiteSpace: 'nowrap' } : null) }}>
      {children}
    </motion.span>
  )
}

/**
 * Number that rolls to its new value: down when it grows, up when it shrinks.
 * `clip={false}` lets the digits roll out to whatever clips the parent (e.g. the weight's
 * box on the exercise page) instead of vanishing at the number's own line box; `travel` is how far they roll (% of their height).
 * `centerExit`: the box is the new number's width from the first frame, instead of the wider of the two until
 * the old one is gone — so a change in digit count doesn't snap whatever sits next to it at the end of the roll.
 */
export function RollingNumber({
  value,
  className = '',
  clip = true,
  travel = 55,
  duration = 0.2,
  centerExit = false,
  order,
}: {
  value: string | number
  className?: string
  clip?: boolean
  travel?: number
  duration?: number
  centerExit?: boolean
  /** what the value amounts to, when its text doesn't say ("30" s is less than "1" min): sets the roll's direction */
  order?: number
}) {
  // direction is decided when the value changes and kept until the next change
  const [state, setState] = useState({ value, order, dir: 1 })
  if (state.value !== value) {
    const a = state.order ?? parseFloat(String(state.value).replace(',', '.'))
    const b = order ?? parseFloat(String(value).replace(',', '.'))
    setState({ value, order, dir: Number.isNaN(a) || Number.isNaN(b) || b >= a ? 1 : -1 })
  }
  const dir = state.dir
  return (
    // clip with clip-path, not overflow:hidden — Safari puts an overflow-clipped box's baseline at its
    // bottom edge, which knocks a unit next to it off the number's baseline
    <span className={className} style={{ display: 'inline-grid', clipPath: clip ? 'inset(0 -0.2em)' : undefined }}>
      {/* both numbers share one grid cell, so they overlap without popLayout (whose per-roll measuring
          mis-positions the outgoing number in iOS Safari) */}
      <AnimatePresence initial={false} custom={{ dir, travel, dur: duration }}>
        <RollItem
          key={String(value)}
          custom={{ dir, travel, dur: duration }}
          variants={rollVariants}
          initial="enter"
          animate="center"
          exit="exit"
          transition={{ duration, ease: easeOut }}
          centerExit={centerExit}
        >
          {value}
        </RollItem>
      </AnimatePresence>
    </span>
  )
}

/**
 * Keeps what sits beside a rolling number from jumping when the number changes width (9 → 10, 1 min → 30 s).
 * With RollingNumber's `centerExit` the number's box is its new width at once and its centre stays put, so its
 * neighbours have just been pushed by half the difference: they glide there instead, in step with the roll.
 * Selectors, inside `row`: the number, what's after it, what's before it.
 */
export function useFollowNumber(row: RefObject<HTMLElement | null>, value: unknown, { number, after, before }: { number: string; after?: string; before?: string }) {
  const last = useRef<number | null>(null)
  useLayoutEffect(() => {
    const el = row.current
    const num = el?.querySelector<HTMLElement>(number)
    if (!el || !num) return
    const w = num.offsetWidth
    const dw = last.current == null ? 0 : w - last.current
    last.current = w
    if (!dw) return
    if (after) glideX(el.querySelector<HTMLElement>(after), -dw / 2)
    if (before) glideX(el.querySelector<HTMLElement>(before), dw / 2)
  }, [value]) // eslint-disable-line react-hooks/exhaustive-deps -- only when the number changes
}

const CONFETTI_COLORS = ['#d4ff3a', '#ffffff', '#ff9f0a', '#64d2ff', '#ff375f', '#d4ff3a']

/** One-shot confetti burst. `spread` scales how far it flies (below 1 for a small, local pop). */
export function Confetti({ count = 90, originY = 0.3, spread = 1 }: { count?: number; originY?: number; spread?: number }) {
  const pieces = useMemo(
    () =>
      Array.from({ length: count }, (_, i): Particle => {
        const angle = around(count, i, 0.5)
        const dist = (120 + Math.random() * 260) * spread
        const x = Math.cos(angle) * dist
        const y = Math.sin(angle) * dist * 0.8 - 90 * spread
        const fall = (420 + Math.random() * 320) * spread
        const rot = Math.random() * 900 - 450
        const w = 6 + Math.random() * 6
        const round = Math.random() > 0.7
        return {
          key: i,
          style: {
            position: 'absolute',
            left: '50%',
            top: `${originY * 100}%`,
            width: w,
            height: round ? w : 10 + Math.random() * 10,
            borderRadius: round ? 99 : 2,
            background: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
          },
          path: [
            [0, 0, 0, 0.4],
            [x, y, rot * 0.32, 1],
            [x * 1.1, y + fall, rot, 1],
          ],
          opacity: [1, 1, 0],
          times: [0, 0.32, 1],
          duration: 2.4,
          delay: Math.random() * 0.15,
          ease: ['easeOut', 'easeIn'],
          fromStart: true,
        }
      }),
    [count, spread, originY],
  )
  return (
    <div className="confetti" aria-hidden>
      <Particles items={pieces} />
    </div>
  )
}

/**
 * Swipe sideways to dismiss, like a notification. The finger drives a transform directly; letting go either
 * throws the card off the side (a native Web Animation with a cubic-bezier, so iOS runs it on the compositor)
 * and calls `onDismiss`, or settles it back. Vertical scrolling passes through (touch-action: pan-y), and a
 * swipe never counts as a tap on a button inside.
 */
export function SwipeDismiss({ children, onDismiss, className, style }: { children: ReactNode; onDismiss: () => void; className?: string; style?: React.CSSProperties }) {
  const el = useRef<HTMLDivElement>(null)
  const g = useRef<{ id: number; x0: number; y0: number; base: number; dx: number; locked: boolean; lastX: number; lastT: number; v: number } | null>(null)
  const dragged = useRef(false)
  const gone = useRef(false)

  const paint = (dx: number) => {
    const n = el.current
    if (!n) return
    n.style.transform = `translate3d(${dx}px, 0, 0)`
    n.style.opacity = String(1 - Math.min(1, Math.abs(dx) / n.offsetWidth) * 0.7)
  }
  const release = (dx: number, v: number) => {
    const n = el.current
    if (!n) return
    const w = n.offsetWidth
    // far enough, or a flick in the direction it was already going (v in px/ms)
    const out = Math.abs(dx) > w * 0.35 || (Math.abs(v) > 0.45 && Math.sign(v) === Math.sign(dx) && Math.abs(dx) > 12)
    const from = { transform: `translate3d(${dx}px, 0, 0)`, opacity: n.style.opacity || '1' }
    if (out) {
      gone.current = true
      const to = Math.sign(dx) * (w + 48)
      n.style.transform = `translate3d(${to}px, 0, 0)`
      n.style.opacity = '0'
      haptic('tap')
      if (typeof n.animate !== 'function') return onDismiss()
      n.animate([from, { transform: `translate3d(${to}px, 0, 0)`, opacity: 0 }], { duration: 220, easing: easeOutCSS }).onfinish = onDismiss
    } else {
      n.style.transform = ''
      n.style.opacity = ''
      if (typeof n.animate === 'function') n.animate([from, { transform: 'translate3d(0px, 0, 0)', opacity: 1 }], rowSettle)
    }
  }
  const end = (e: React.PointerEvent) => {
    const s = g.current
    if (!s || s.id !== e.pointerId) return
    g.current = null
    if (s.locked || s.base) release(s.dx, s.locked ? s.v : 0)
  }
  return (
    <div
      ref={el}
      className={className}
      style={{ touchAction: 'pan-y', ...style }}
      onPointerDown={(e) => {
        const n = el.current
        if (!n || gone.current || (e.pointerType === 'mouse' && e.button !== 0)) return
        // grabbed mid-settle: pick it up from where it visibly is
        const base = translateX(n)
        n.getAnimations().forEach((a) => a.cancel())
        if (base) paint(base)
        dragged.current = false
        g.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, base, dx: base, locked: false, lastX: e.clientX, lastT: e.timeStamp, v: 0 }
      }}
      onPointerMove={(e) => {
        const s = g.current
        if (!s || s.id !== e.pointerId) return
        const dx = e.clientX - s.x0
        const dy = e.clientY - s.y0
        if (!s.locked) {
          if (Math.abs(dx) < 8) return
          // mostly vertical: that's a scroll, not ours
          if (Math.abs(dy) > Math.abs(dx)) return end(e)
          s.locked = true
          dragged.current = true
          e.currentTarget.setPointerCapture(e.pointerId)
        }
        const dt = e.timeStamp - s.lastT
        if (dt > 0) s.v = 0.7 * ((e.clientX - s.lastX) / dt) + 0.3 * s.v
        s.lastX = e.clientX
        s.lastT = e.timeStamp
        s.dx = s.base + dx
        paint(s.dx)
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onClickCapture={(e) => {
        if (!dragged.current) return
        dragged.current = false
        e.stopPropagation()
        e.preventDefault()
      }}
    >
      {children}
    </div>
  )
}

/**
 * Wrap anything that appears/disappears inside <AnimatePresence initial={false}> so the content around it
 * slides into place instead of jumping: height (and the parent's flex `gap`, via a negative margin) eases
 * open and closed while the content fades. Give it a `key`. (Stretched by ?debug=slow.)
 */
export function Collapse({
  children,
  gap = 0,
  className,
  style,
  exit = 0.26,
  exitDelay = 0,
}: {
  children: ReactNode
  gap?: number
  className?: string
  style?: React.CSSProperties
  /** how long it takes to close, in seconds (a little longer for something that leaves by itself, to be seen going) */
  exit?: number
  /** how long it waits before closing, in seconds (for what's inside to leave first) */
  exitDelay?: number
}) {
  return (
    <motion.div
      className={className}
      style={{ overflow: 'hidden', ...style }}
      initial={{ height: 0, opacity: 0, marginTop: -gap }}
      animate={{ height: 'auto', opacity: 1, marginTop: 0, transition: { duration: 0.3 * debug.slow, ease: easeOut } }}
      exit={{ height: 0, opacity: 0, marginTop: -gap, transition: { duration: exit * debug.slow, delay: exitDelay * debug.slow, ease: easeOut } }}
    >
      {children}
    </motion.div>
  )
}

type MorphState = { icon?: ReactNode; label: string }

// new letters grow in left to right, old ones go right to left — like text deleted, and typed in. The new ones
// wait for the old ones to start going (`wait`: longer when more letters leave), so the first new letter doesn't
// grow over an old one still at full size (min → s: the s over the m).
type MorphLetter = { i: number; n: number; wait: number }
const morphLetter: Variants = {
  from: { opacity: 0, transform: 'scale(0.5)', filter: 'blur(3px)' },
  to: ({ i, wait }: MorphLetter) => ({ opacity: 1, transform: 'scale(1)', filter: 'blur(0px)', transition: { duration: 0.3, ease: easeOut, delay: 0.05 + wait + i * 0.04 } }),
  gone: ({ i, n }: MorphLetter) => ({ opacity: 0, transform: 'scale(0.5)', filter: 'blur(3px)', transition: { duration: 0.2, ease: easeOut, delay: (n - 1 - i) * 0.04 } }),
}

/**
 * A short text that morphs in place when it changes — a unit switching (kg ⇄ lb, s ⇄ min): the old letters shrink
 * and blur away last to first while the new ones grow in first to last. (Blur is fine here: WebKit runs a cubic-bezier `filter`
 * animation on the compositor — see the acceleration test — and these are a few small letters.) `sizer`, the
 * widest text it shows, keeps its width, so whatever sits next to it never shifts.
 */
export function MorphText({ text, sizer = text, className, color }: { text: string; sizer?: string; className?: string; color?: string }) {
  // how long the new letters wait: as long as the old text's last letter takes to start leaving
  const [was, setWas] = useState({ text, wait: 0 })
  if (was.text !== text) setWas({ text, wait: (was.text.length - 1) * 0.04 })
  return (
    <span className={className} style={{ display: 'inline-grid' }}>
      <span aria-hidden style={{ gridArea: '1 / 1', visibility: 'hidden' }}>
        {sizer}
      </span>
      <AnimatePresence initial={false}>
        <motion.span key={text} initial="from" animate="to" exit="gone" style={{ gridArea: '1 / 1', display: 'flex', color }}>
          {[...text].map((ch, i) => (
            <motion.span key={i} custom={{ i, n: text.length, wait: was.wait }} variants={morphLetter} style={{ display: 'inline-block' }}>
              {ch}
            </motion.span>
          ))}
        </motion.span>
      </AnimatePresence>
    </span>
  )
}

/**
 * A button label that morphs between two states (Pause ⇄ Resume, Edit ⇄ Cancel): the icons turn into each other
 * (one spins and shrinks away as the other spins in) and the words roll — the old one out, the new one in from
 * the other side, reversed on the way back. Both sit in the same cells, so the button never changes size. A
 * state without an icon spreads its words over the icon's cell too. CSS transitions on transform and opacity only.
 */
export function MorphLabel({ on, off: a, onState: b }: { on: boolean; off: MorphState; onState: MorphState }) {
  const cls = (part: 'icon' | 'text', which: 'a' | 'b', state: MorphState) =>
    `morph-${part} ${which} ${(which === 'b') !== on ? 'out' : ''} ${part === 'text' && !state.icon ? 'solo' : ''}`
  return (
    <span className="morph-label">
      {a.icon && (
        <span className={cls('icon', 'a', a)} aria-hidden>
          {a.icon}
        </span>
      )}
      {b.icon && (
        <span className={cls('icon', 'b', b)} aria-hidden>
          {b.icon}
        </span>
      )}
      <span className={cls('text', 'a', a)} aria-hidden={on || undefined}>
        {a.label}
      </span>
      <span className={cls('text', 'b', b)} aria-hidden={!on || undefined}>
        {b.label}
      </span>
    </span>
  )
}

/** Animates its height to fit whatever it holds. */
export function MorphHeight({ children, className, style }: { children: ReactNode; className?: string; style?: CSSProperties }) {
  const inner = useRef<HTMLDivElement>(null)
  const [h, setH] = useState<number | 'auto'>('auto')
  useLayoutEffect(() => {
    const el = inner.current
    if (!el) return
    const ro = new ResizeObserver(() => setH(el.offsetHeight))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  // also measure right after every render, so a content swap starts the morph on the same frame
  useLayoutEffect(() => {
    const el = inner.current
    if (el && el.offsetHeight !== h) setH(el.offsetHeight)
  })
  return (
    <motion.div className={className} style={{ ...style, overflow: 'hidden' }} initial={false} animate={{ height: h }} transition={{ duration: 0.32, ease: easeOut }}>
      <div ref={inner} style={{ position: 'relative' }}>
        {children}
      </div>
    </motion.div>
  )
}
