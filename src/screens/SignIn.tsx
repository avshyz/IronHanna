import { SignIn as ClerkSignIn, SignUp as ClerkSignUp } from '@clerk/react'
import { ArrowRight01Icon } from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import { AnimatePresence, motion, useIsPresent } from 'framer-motion'
import { useContext, useEffect } from 'react'
import { LogoMark } from '../components/Brand'
import { Btn, MorphText, NavCtx, Screen } from '../components/UI'
import { fakeAuth, fakeSsoCallback, markSsoStart, setAuthMode, setFakeSignedIn, useAccount, useAuthMode } from '../lib/account'
import { enter } from '../lib/motion'

/**
 * A Hugeicons icon as a CSS mask, for icons inside Clerk's form (which draws its own SVGs, not React ones we
 * could swap): the element is painted in its text colour through the icon's shape.
 */
function iconMask(icon: IconSvgElement, strokeWidth = 2) {
  const attrs = (a: Record<string, string | number>) =>
    Object.entries(a)
      .filter(([k]) => k !== 'key')
      .map(([k, v]) => {
        const name = k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)
        const value = name === 'stroke-width' ? strokeWidth : String(v).replace('currentColor', '#000')
        return `${name}="${value}"`
      })
      .join(' ')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none">${icon.map(([tag, a]) => `<${tag} ${attrs(a)}/>`).join('')}</svg>`
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`
}
const ARROW = iconMask(ArrowRight01Icon)

/** logo size in the header (px): the same as onboarding's header */
const LOGO = 34

/** Clerk's form, dressed as the app: no card of its own, the app's type and colours */
const appearance = {
  variables: {
    colorBackground: 'transparent',
    colorForeground: '#ffffff',
    colorMutedForeground: 'rgba(235, 235, 245, 0.6)',
    colorPrimary: '#d4ff3a',
    colorPrimaryForeground: '#000000',
    colorInput: '#1c1c1e',
    colorInputForeground: '#ffffff',
    colorNeutral: '#ffffff',
    colorDanger: '#ff453a',
    colorRing: 'rgba(212, 255, 58, 0.5)',
    fontFamily: "'Figtree Variable', -apple-system, BlinkMacSystemFont, system-ui, sans-serif",
    // (16px inputs: iOS Safari zooms into any field smaller than that)
    fontSize: '16px',
    borderRadius: '12px',
  },
  elements: {
    rootBox: { width: '100%' },
    // (Clerk's box clips its card, which is a pixel wider each side: that shaved the buttons' sides and the
    // "Last used" badge on top of one — let both show whole)
    cardBox: { width: '100%', maxWidth: 'none', boxShadow: 'none', border: 'none', background: 'transparent', overflow: 'visible' },
    card: { padding: 0, margin: 0, width: '100%', boxShadow: 'none', border: 'none', background: 'transparent' },
    // the screen has its own heading
    header: { display: 'none' },
    footer: { background: 'transparent' },
    // the app's own buttons and fields: 50px tall, 14px corners (.btn), flat (outlines and the field's height:
    // see .cl-* in styles.css)
    formButtonPrimary: { height: 50, borderRadius: 14, fontWeight: 600, fontSize: 17 },
    // Clerk's little play triangle → Hugeicons' arrow (its own path hidden, the box painted through the mask)
    buttonArrowIcon: {
      width: 18,
      height: 18,
      maskImage: ARROW,
      WebkitMaskImage: ARROW,
      maskSize: 'contain',
      maskRepeat: 'no-repeat',
      backgroundColor: 'currentColor',
      '& *': { display: 'none' },
    },
    socialButtonsBlockButton: { height: 50, borderRadius: 14, border: 'none', background: '#1c1c1e' },
    formFieldInput: { borderRadius: 14, border: 'none', background: '#1c1c1e', paddingInline: 16 },
  },
}

/**
 * Required sign-in: the first screen, before onboarding, and before Home for anyone signed out. Signing in
 * fades to the logo's intro (App's `arriving`).
 */
export function SignInScreen() {
  const present = useIsPresent()
  // leaving after signing in: the brand only fades (the logo plays again in the middle)
  const brandStays = !!useContext(NavCtx).brandStays
  const { status } = useAccount()
  const mode = useAuthMode()
  const heading = mode === 'sign-up' ? 'Create your account' : 'Sign in to continue'
  return (
    <Screen title="">
      {/* same place as onboarding's brand */}
      <div className={`hand-off-out ${present || brandStays ? '' : 'leaving'}`} style={{ margin: '2px 0 18px' }}>
        <div className="brand">
          <span className="title-lockup large-title" style={{ margin: 0 }}>
            <LogoMark size={LOGO} />
            <span>IronHanna</span>
          </span>
        </div>
      </div>
      {/* a step under the brand, not a second title: well below the brand's size */}
      {/* sign in ⇄ sign up: the heading morphs (no-break spaces: MorphText sets each letter in its own box) */}
      <h1 className="display" style={{ margin: '0 0 20px', fontSize: 22 }} aria-label={heading}>
        <MorphText text={heading.replace(/ /g, '\u00a0')} />
      </h1>
      {/* Clerk's form arrives once Clerk has loaded: it fades in (nothing sits below it to push around) */}
      <motion.div
        initial={false}
        animate={{ opacity: status === 'loading' ? 0 : 1 }}
        transition={enter}
        aria-busy={status === 'loading'}
        // leaving for Google or Apple: mark the tab, so the way back shows the spinning logo (lib/account)
        onClickCapture={(e) => {
          if ((e.target as Element).closest('.cl-socialButtonsBlockButton, .cl-socialButtonsIconButton')) markSsoStart()
        }}
      >
        {/* the form swaps with a fade: nothing sits below it to push around */}
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={mode} initial={{ opacity: 0 }} animate={{ opacity: 1, transition: enter }} exit={{ opacity: 0, transition: { duration: 0.15 } }}>
            {fakeAuth ? (
              <FakeForm mode={mode} />
            ) : mode === 'sign-up' ? (
              <ClerkSignUp routing="hash" appearance={appearance} />
            ) : (
              <ClerkSignIn routing="hash" appearance={appearance} />
            )}
          </motion.div>
        </AnimatePresence>
      </motion.div>
    </Screen>
  )
}

/**
 * Back from Google or Apple: Clerk's form, out of sight, finishing the sign-in (its callback step has nothing to
 * show) while the app shows the logo spinning. Mounted by App only for that stretch; if Clerk then needs the
 * user for another step, the sign-in screen takes over and shows it.
 */
export function SsoCallback() {
  useEffect(() => {
    if (fakeAuth) fakeSsoCallback()
  }, [])
  if (fakeAuth) return null
  return (
    <div hidden>
      <ClerkSignIn routing="hash" appearance={appearance} />
    </div>
  )
}

/** e2e: the stand-in for Clerk's form — its main button, and the footer's switch between sign in and sign up */
function FakeForm({ mode }: { mode: 'sign-in' | 'sign-up' }) {
  return (
    <div className="stack gap-12">
      <Btn className="btn btn-primary btn-block" onClick={() => setFakeSignedIn(true)}>
        {mode === 'sign-up' ? 'Sign up (test)' : 'Sign in (test)'}
      </Btn>
      <button className="btn btn-ghost" onClick={() => setAuthMode(mode === 'sign-up' ? 'sign-in' : 'sign-up')}>
        {mode === 'sign-up' ? 'Sign in' : 'Sign up'}
      </button>
    </div>
  )
}
