import '@silk-hq/components/unlayered-styles.css'
import { Sheet as Silk, SheetStack } from '@silk-hq/components'
import { useRef, type ComponentType, type ReactNode } from 'react'
import { debug } from '../lib/debug'
import { isHapticSwitch } from '../lib/haptics'
import { ownSheetOpen, Sheet, type SheetProps } from './UI'

/*
 * POC: the workout drawer built on Silk (silkhq.com, free for non-commercial use) instead of our own Sheet,
 * to compare the two. Everything Silk-specific lives in this file; `?debug=oursheet` switches back to ours.
 *
 * - SilkDepth wraps the app. While a page sheet is up, Silk scales the app back into a rounded, grey-washed
 *   card behind it, driven by the sheet's travel — the swipe as well as the open/close springs.
 * - SilkSheet has our Sheet's props: `page` is the nearly full-height sheet with depth, otherwise it's a
 *   regular bottom sheet over whatever is open (it doesn't push the app further back).
 *   `dismissible={false}` keeps it up when you try to close it (swipe it down, tap outside, Escape): it springs
 *   back and calls `onClose`, so the parent can ask first (unsaved edits) — like iOS's modal-in-presentation.
 */
const silkOn = !debug.ourSheet

type DrawerProps = SheetProps & { dismissible?: boolean }

// the receded card: Silk's numbers (0.91, nudged below the status bar), corners rounding as it goes back
const depth = (progress: number) => Math.min(1, progress)
const sceneryAnimation = {
  translateY: ({ progress }: { progress: number }) => `calc((env(safe-area-inset-top, 0px) + 6px) * ${depth(progress)})`,
  scale: ({ progress }: { progress: number }) => 1 - 0.09 * depth(progress),
  borderRadius: ({ progress }: { progress: number }) => `${28 * depth(progress)}px`,
}
// our app is black, so a dark backdrop would hide the card in the black around it: wash the card toward grey
const washAnimation = { opacity: ({ progress }: { progress: number }) => depth(progress) }

/** The app's frame. With Silk on, it recedes behind a page sheet; otherwise it's the plain `.app`. */
export function SilkDepth({ children }: { children: ReactNode }) {
  if (!silkOn) return <div className="app">{children}</div>
  return (
    <SheetStack.Root className="silk-stack">
      <SheetStack.Outlet className="app silk-scenery" stackingAnimation={sceneryAnimation}>
        {children}
        <SheetStack.Outlet asChild stackingAnimation={washAnimation}>
          <div className="silk-wash" />
        </SheetStack.Outlet>
      </SheetStack.Outlet>
    </SheetStack.Root>
  )
}

/** A Silk bottom sheet with our Sheet's props and look (24px corners, dark). */
export function SilkSheet({ open, onClose, children, page = false, dismissible = true }: DrawerProps) {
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
          className={`silk-view ${page ? 'page' : ''}`}
          nativeEdgeSwipePrevention
          onPresentAutoFocus={{ focus: false }}
          swipeDismissal={dismissible}
          // our haptics click a hidden switch outside the sheet (lib/haptics) — that isn't a tap outside. The label's
          // click is untrusted, but the switch's own click that it sets off is trusted.
          onClickOutside={(e) => outside(e, !!e.nativeEvent && (!e.nativeEvent.isTrusted || isHapticSwitch(e.nativeEvent.target)))}
          // one of our own sheets open over this one (swap, the picker) closes on Escape by itself; this one stays
          onEscapeKeyDown={(e) => outside(e, ownSheetOpen())}
          onTravelStatusChange={(s) => {
            if (s !== 'stepping') return
            sprangBack.current = true
            attempt()
          }}
        >
          {/* a page sheet's backdrop stays clear (the card itself is washed); it still catches the tap that closes */}
          <Silk.Backdrop className="silk-backdrop" travelAnimation={{ opacity: page ? [0, 0] : [0, 0.5] }} />
          <Silk.Content className={`sheet silk-content ${page ? 'silk-page' : ''}`}>
            <Silk.BleedingBackground className="silk-bleed" />
            <div
              className={page ? 'sheet-page-body' : undefined}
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
              {children}
            </div>
          </Silk.Content>
        </Silk.View>
      </Silk.Portal>
    </Silk.Root>
  )
}

/** the workout drawer and its questions: Silk's sheet, or ours with ?debug=oursheet (the POC comparison) */
export const Drawer: ComponentType<DrawerProps> = silkOn ? SilkSheet : Sheet
