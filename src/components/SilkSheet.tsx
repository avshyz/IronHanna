import '@silk-hq/components/unlayered-styles.css'
import { Scroll, Sheet as Silk, SheetStack } from '@silk-hq/components'
import { useCallback, useEffect, useId, useRef, useState, type ComponentType, type ReactNode } from 'react'
import { debug } from '../lib/debug'
import { cancelHaptics, isHapticSwitch } from '../lib/haptics'
import { homeScreen } from '../lib/homeScreen'
import { Sheet, type SheetProps } from './UI'

/*
 * Every bottom sheet in the app is Silk's (silkhq.com, free for non-commercial use): use `AppSheet`. Everything
 * Silk-specific lives in this file; `?debug=oursheet` switches every sheet back to our own hand-built one (UI's
 * Sheet), to compare the two.
 *
 * - SilkDepth wraps the app. While a page sheet is up, Silk scales the app back into a rounded card behind it
 *   (black, on the grey behind the app), driven by the sheet's travel — the swipe as well as the open/close springs.
 * - SilkSheet has our Sheet's props: `page` is the nearly full-height sheet with depth (its content lays itself
 *   out and scrolls its own `.sheet-scroll` part); otherwise it's a regular bottom sheet that grows with what it
 *   holds, up to 64px below the top, and scrolls inside past that (Silk's Scroll, so the list scrolls and a pull
 *   down from its top swipes the sheet away). `tall` keeps it at that full height whatever it holds.
 *   A regular sheet opens over whatever is open, a page sheet included, and doesn't push the app further back.
 *   Silk keeps Escape and a tap outside to the sheet on top.
 *   `dismissible={false}` keeps it up when you try to close it (swipe it down, tap outside, Escape): it springs
 *   back and calls `onClose`, so the parent can ask first (unsaved edits) — like iOS's modal-in-presentation.
 */
const silkOn = !debug.ourSheet

export type AppSheetProps = SheetProps & {
  /** false: trying to close it only asks (it springs back and calls `onClose`) */
  dismissible?: boolean
  /** as tall as a sheet gets, however little it holds (a list you filter doesn't make it shrink) */
  tall?: boolean
}

// the receded card: Silk's numbers (0.91, nudged below the status bar), corners rounding as it goes back
const depth = (progress: number) => Math.min(1, progress)
const sceneryAnimation = {
  translateY: ({ progress }: { progress: number }) => `calc((var(--safe-t) + 6px) * ${depth(progress)})`,
  scale: ({ progress }: { progress: number }) => 1 - 0.09 * depth(progress),
  borderRadius: ({ progress }: { progress: number }) => `${28 * depth(progress)}px`,
}

/** The app's frame. With Silk on, it recedes behind a page sheet; otherwise it's the plain `.app`. */
export function SilkDepth({ children }: { children: ReactNode }) {
  if (!silkOn) return <div className="app">{children}</div>
  return (
    <SheetStack.Root className="silk-stack">
      <SheetStack.Outlet className="app silk-scenery" stackingAnimation={sceneryAnimation}>
        {children}
      </SheetStack.Outlet>
    </SheetStack.Root>
  )
}

/*
 * Behind its floating toolbar, iOS Safari paints the colour of the topmost fixed element along the viewport's bottom
 * edge — otherwise the page's black, a dark band under a sheet. So while any sheet rests fully up, a strip in the sheet
 * colour lies along that edge, over the sheet's own bottom padding (unseen), above every sheet: Safari takes the topmost,
 * and a sheet that has just closed stays in the page (transparent) for a few seconds. Not while one is moving: the
 * strip doesn't travel with it.
 */
const upSheets = new Set<string>()
let tintStrip: HTMLDivElement | null = null
function restingUp(id: string, up: boolean) {
  // (the home-screen app has no toolbar: a sheet goes down to the edge of the screen by itself)
  if (homeScreen || up === upSheets.has(id)) return
  if (up) upSheets.add(id)
  else upSheets.delete(id)
  if (!tintStrip) {
    tintStrip = document.createElement('div')
    tintStrip.className = 'silk-toolbar-tint'
    tintStrip.setAttribute('aria-hidden', 'true')
    document.body.append(tintStrip)
  }
  tintStrip.hidden = upSheets.size === 0
}

/*
 * And at the top: Safari paints the strip behind the status bar in the page's black too — a black band over the grey
 * the app recedes onto while a page sheet is up. A thin strip fixed along the top edge makes Safari paint it to match:
 * the grey, coming in with the page sheet's travel, and dimmed as a regular sheet's backdrop comes over it (the strip
 * lies above every sheet, since Safari takes the topmost). Safari reads a strip's colour once, when the strip appears —
 * later changes to it are ignored — so every step of colour is a new strip in place of the last.
 *
 * In the home-screen app there's no such sampling: the page lies below the status bar, and iOS gives the status bar
 * the body's background colour (as it fills every inset area), following it live. So there the same grey goes
 * straight onto the body — and the strip along the page's top (.edge-top) inherits it.
 */
const BACKDROP = 0.5
const travels = new Map<string, { page: boolean; progress: number }>()
let statusStrip: HTMLDivElement | null = null
let statusGrey = 0
/** a sheet is this far up (`null`: it's gone) */
function travelled(id: string, page: boolean, progress: number | null) {
  if (progress == null) travels.delete(id)
  else travels.set(id, { page, progress: Math.min(1, Math.max(0, progress)) })
  let receded = 0
  let dimmed = 0
  travels.forEach((t) => (t.page ? (receded = Math.max(receded, t.progress)) : (dimmed = Math.max(dimmed, t.progress))))
  // how much of the grey shows behind the status bar, in % (see .silk-status-tint)
  const grey = Math.round(receded * (1 - BACKDROP * dimmed) * 100)
  if (grey === statusGrey) return
  statusGrey = grey
  if (homeScreen) {
    document.body.style.backgroundColor = grey ? `color-mix(in srgb, var(--behind-app) ${grey}%, #000)` : ''
    return
  }
  let next: HTMLDivElement | null = null
  if (grey) {
    next = document.createElement('div')
    next.className = 'silk-status-tint'
    next.setAttribute('aria-hidden', 'true')
    next.style.setProperty('--grey', `${grey}%`)
    if (statusStrip) statusStrip.replaceWith(next)
    else document.body.append(next)
  } else statusStrip?.remove()
  statusStrip = next
}

/** A Silk bottom sheet with our Sheet's props and look (24px corners, dark, the grabber). */
export function SilkSheet({ open, onClose, children, page = false, dismissible = true, tall = false }: AppSheetProps) {
  // Closing, it keeps showing what it had while it slides away — its owner has often already cleared what it
  // shows (as our Sheet's exit animation keeps its last frame)
  const shown = useRef(children)
  if (open) shown.current = children
  const view = useRef<HTMLDivElement>(null)
  const id = useId()
  // (closing: no longer up; and gone, it can't be)
  useEffect(() => {
    if (!open) restingUp(id, false)
  }, [open, id])
  useEffect(
    () => () => {
      restingUp(id, false)
      travelled(id, page, null)
    },
    [id, page],
  )
  // a regular sheet's list fades out at the bottom while there's more of it below (see .silk-fade): a marker at
  // the end of what it holds, watched against the part that scrolls
  const [moreBelow, setMoreBelow] = useState(false)
  const watchEnd = useCallback((el: HTMLDivElement | null) => {
    const scroller = el?.closest('.silk-scroll-content')?.parentElement
    if (!el || !scroller || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([e]) => setMoreBelow(!e.isIntersecting), { root: scroller })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  // A refused swipe (dismissible off) rubber-bands without reporting any travel; it only springs back
  // ('stepping' — nothing else steps here, there's one detent). So an attempt to close is: the sheet sprang
  // back and the finger had pulled a good way down. Silk may report the spring-back before or after the finger
  // lifts, so check at both moments, once per touch.
  const touchY = useRef<number | null>(null)
  const pulled = useRef(0)
  const sprangBack = useRef(false)
  const asked = useRef(false)
  const attempt = () => {
    if (dismissible || asked.current || !sprangBack.current || pulled.current < 80) return
    asked.current = true
    onClose()
  }
  /** a tap outside or Escape: let it close the sheet — unless it's to be ignored, or the sheet asks first */
  const outside = (e: { changeDefault: (c: { dismiss: boolean }) => void }, ignore: boolean) => {
    if (dismissible && !ignore) return
    e.changeDefault({ dismiss: false })
    if (!ignore) onClose()
  }
  const content = open ? children : shown.current
  return (
    <Silk.Root
      license="non-commercial"
      // a dialog to assistive tech, like our own Sheet (Silk sets no role unless asked)
      sheetRole="dialog"
      presented={open}
      onPresentedChange={(p) => {
        if (!p) onClose()
      }}
      // the page sheet joins the app's stack, so the app recedes with it; a regular sheet over it doesn't
      forComponent={page ? 'closest' : undefined}
    >
      <Silk.Portal>
        <Silk.View
          ref={view}
          // closing, it lets taps through to what it uncovers (see .silk-view.closing)
          className={`silk-view ${page ? 'page' : ''} ${open ? '' : 'closing'}`}
          nativeEdgeSwipePrevention
          onPresentAutoFocus={{ focus: false }}
          // (and none on the way out either: Silk would focus what opened it, ringed after typing in the picker)
          onDismissAutoFocus={{ focus: false }}
          swipeDismissal={dismissible}
          // our haptics click a hidden switch outside the sheet (lib/haptics) — that isn't a tap outside. The label's
          // click is untrusted, but the switch's own click that it sets off is trusted.
          onClickOutside={(e) => outside(e, !!e.nativeEvent && (!e.nativeEvent.isTrusted || isHapticSwitch(e.nativeEvent.target)))}
          onEscapeKeyDown={(e) => outside(e, false)}
          // Until it rests fully up, the view says it's travelling (from the start: Silk presents it a beat after
          // `open`). The e2e tests wait for that before tapping in a sheet.
          data-travelling=""
          onTravel={({ progress }) => {
            const up = progress >= 0.999
            restingUp(id, up && open)
            travelled(id, page, progress)
            // pulling it down puts the keyboard away first (as Silk's own sheet-with-keyboard does)
            const el = document.activeElement
            if (!up && el instanceof HTMLElement && el.matches('input, textarea') && view.current?.contains(el)) el.blur()
          }}
          onTravelStatusChange={(s) => {
            view.current?.toggleAttribute('data-travelling', s !== 'idleInside')
            // A sheet that has come to rest is the one on top, so nothing should hide it from assistive tech. When one
            // sheet closes as another opens (Finish Workout Now: the workout drawer out, "Are you sure?" in), Silk
            // can leave the new one marked aria-hidden from the old one's turn — up on screen, but gone for VoiceOver.
            if (s === 'idleInside') view.current?.removeAttribute('aria-hidden')
            if (s === 'idleOutside') travelled(id, page, null)
            // A haptic pattern still playing from the tap that opened it (a nudge runs ~200ms) clicks its hidden
            // switch on and on; one click landing just as Silk settles the sheet can send it straight back out (seen
            // with reduced motion, where it's up at once — Silk skips 'entering' then). So the pattern ends where
            // the sheet comes in.
            if (s === 'entering' || s === 'idleInside') cancelHaptics()
            if (s !== 'stepping') return
            sprangBack.current = true
            attempt()
          }}
        >
          {/* a page sheet's backdrop stays clear (the black card shows on the grey behind it); it still catches the tap that closes */}
          <Silk.Backdrop className="silk-backdrop" travelAnimation={{ opacity: page ? [0, 0] : [0, BACKDROP] }} />
          <Silk.Content className={`sheet silk-content ${page ? 'silk-page' : 'silk-regular'} ${tall ? 'tall' : ''} ${moreBelow ? 'more-below' : ''}`}>
            <Silk.BleedingBackground className="silk-bleed" />
            <div
              className="silk-body"
              onTouchStart={(e) => {
                touchY.current = e.touches[0]?.clientY ?? null
                pulled.current = 0
                sprangBack.current = false
                asked.current = false
              }}
              onTouchMove={(e) => {
                const t = e.touches[0]
                if (touchY.current != null && t) pulled.current = Math.max(pulled.current, t.clientY - touchY.current)
              }}
              onTouchEnd={() => {
                touchY.current = null
                attempt()
              }}
            >
              <div className="silk-grabber">
                <div className="sheet-handle" />
              </div>
              {page ? (
                content
              ) : (
                // the part that scrolls once it's taller than the sheet can be (Silk's Scroll, which the sheet's swipe
                // knows about). At its bottom edge a swipe up stays in the list (doesn't stretch the sheet); at its top
                // a pull down moves the sheet. With the keyboard up, the list can scroll its end clear of it.
                <>
                  <Scroll.Root asChild>
                    <Scroll.View className="silk-scroll" scrollGestureTrap={{ yEnd: true }}>
                      <Scroll.Content className="silk-scroll-content">
                        {content}
                        <div ref={watchEnd} className="silk-scroll-end" aria-hidden />
                      </Scroll.Content>
                    </Scroll.View>
                  </Scroll.Root>
                  <div className="silk-fade" aria-hidden />
                </>
              )}
            </div>
          </Silk.Content>
        </Silk.View>
      </Silk.Portal>
    </Silk.Root>
  )
}

/** Every bottom sheet in the app: Silk's, or our own hand-built one with ?debug=oursheet (to compare) */
export const AppSheet: ComponentType<AppSheetProps> = silkOn ? SilkSheet : Sheet

/**
 * Scroll a sheet's content back to its top, from anything inside it. A Silk sheet's content scrolls in the element
 * its Scroll.View keeps around its Scroll.Content (the class we give the View lands on an outer wrapper); our own
 * sheet scrolls itself.
 */
export function scrollSheetToTop(el: Element | null) {
  const scroller = el?.closest('.silk-scroll-content')?.parentElement ?? el?.closest('.sheet')
  scroller?.scrollTo({ top: 0 })
}
