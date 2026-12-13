import { AnimatePresence, MotionConfig } from 'framer-motion'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ProgramId } from './data'
import { setMuted } from './lib/sound'
import { debug } from './lib/debug'
import { FpsMeter } from './components/FpsMeter'
import { SilkDepth } from './components/SilkSheet'
import { UpdateToast } from './components/UpdateToast'
import { UndoToast } from './components/UndoToast'
import { settleUndo } from './lib/undo'
import { setOwner, useStore, type SessionLog } from './store'
import { NavCtx, type NavTransition } from './components/UI'
import { Setup, type SetupMode } from './screens/Setup'
import { Home } from './screens/Home'
import { Picker } from './screens/Picker'
import { SessionScreen } from './screens/Session'
import { Finish } from './screens/Finish'
import { Progress } from './screens/Progress'
import { ImportWeights } from './screens/ImportWeights'
import { ExerciseProgress } from './screens/ExerciseProgress'
import { SignInScreen, SsoCallback } from './screens/SignIn'
import { ssoAtBoot, useAccount, useNeedsSignIn, useSsoPending } from './lib/account'
import { useWaitForFirstSync } from './sync/run'
import { SPIN_TURN_MS } from './components/Brand'

export type Route =
  | { name: 'home' }
  | { name: 'setup'; mode: SetupMode }
  | { name: 'picker' }
  | { name: 'import' }
  | { name: 'session' }
  | { name: 'finish'; log: SessionLog; weekDone: boolean }
  | { name: 'progress'; program: ProgramId; group?: string }
  | { name: 'exercise'; program: ProgramId; exercise: string }

export type Nav = {
  go: (r: Route) => void
  replace: (r: Route) => void
  back: () => void
  home: () => void
}

const isModal = (r: Route) => r.name === 'session' || r.name === 'finish'
const keyOf = (r: Route) => (r.name === 'exercise' ? `exercise-${r.exercise}` : r.name)

export default function App() {
  // onboarding comes before anything else (a path, or none, and a weekly goal)
  const configured = useStore((s) => !!s.onboarded)
  const sound = useStore((s) => s.sound)
  const [stack, setStack] = useState<Route[]>([{ name: 'home' }])
  const [trans, setTrans] = useState<NavTransition>({ dir: 1, modal: false })
  const stackRef = useRef(stack)
  stackRef.current = stack

  useEffect(() => setMuted(!sound), [sound])

  const go = useCallback((r: Route) => {
    setTrans({ dir: 1, modal: isModal(r) })
    setStack((s) => [...s, r])
    history.pushState({ depth: stackRef.current.length + 1 }, '')
  }, [])
  const replace = useCallback((r: Route) => {
    // the workout dissolves into the celebration screen (no slide): that screen's hero grows in on its own
    setTrans({ dir: 1, modal: isModal(r), fade: r.name === 'finish' })
    setStack((s) => [...s.slice(0, -1), r])
  }, [])
  const back = useCallback(() => {
    if (stackRef.current.length > 1) history.back()
  }, [])
  const home = useCallback(() => {
    const depth = stackRef.current.length - 1
    if (depth > 0) history.go(-depth)
  }, [])

  // browser / hardware back pops back to whatever depth the history entry represents
  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      const depth = (e.state as { depth?: number } | null)?.depth ?? 1
      const s = stackRef.current
      if (depth >= s.length) return
      setTrans({ dir: -1, modal: isModal(s[s.length - 1]) })
      setStack(s.slice(0, Math.max(1, depth)))
    }
    history.replaceState({ depth: 1 }, '')
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  // an account comes first: anyone signed out gets the sign-in screen, before onboarding and before Home
  const needsSignIn = useNeedsSignIn()
  const account = useAccount()
  const accountReady = account.ready
  // the data shown is the signed-in account's: the first one claims what's on the device, another gets its own
  useEffect(() => {
    if (account.status === 'signed-in' && account.userId) setOwner(account.userId)
  }, [account.status, account.userId])
  // just signed in: the logo spins in its empty tile while the account settles, then builds and plays its
  // intro — on into onboarding, or (already set up) into Home. It turns at least once: a beat, not a flash.
  // (opening on the way back from Google or Apple counts: the logo spins while Clerk finishes that sign-in)
  const [arriving, setArriving] = useState(ssoAtBoot)
  const [spunOnce, setSpunOnce] = useState(!ssoAtBoot)
  const ssoPending = useSsoPending()
  useEffect(() => {
    if (spunOnce) return
    const t = setTimeout(() => setSpunOnce(true), SPIN_TURN_MS * debug.slow)
    return () => clearTimeout(t)
  }, [spunOnce])

  // a phone with nothing on it: the logo keeps turning until the first sync has brought the person's data down
  // (sync/run.ts) — then their welcome and Home, or onboarding for someone new
  const firstSync = useWaitForFirstSync(!configured)

  // signing in, finishing onboarding and the welcome's intro each swap whole screens: a fade, with the brand
  // carried across (not a slide)
  const [was, setWas] = useState({ configured, needsSignIn })
  if (configured !== was.configured || needsSignIn !== was.needsSignIn) {
    setWas({ configured, needsSignIn })
    if (was.needsSignIn && !needsSignIn) {
      setArriving(true)
      setSpunOnce(false)
      // (the sign-in screen's brand just fades: the logo starts again in the middle)
      setTrans({ dir: 1, modal: false, fade: true, brandStays: true })
    } else if (needsSignIn || configured) {
      // (set up by the first sync, while the logo turns: the welcome plays, then Home; set up by onboarding: Home)
      if (configured && !firstSync) setArriving(false)
      setTrans({ dir: 1, modal: false, fade: true })
    }
  }
  const welcomed = useCallback(() => {
    setTrans({ dir: 1, modal: false, fade: true })
    setArriving(false)
  }, [])
  const settling = arriving && (!accountReady || !spunOnce || firstSync)

  const nav: Nav = { go, replace, back, home }
  const route: Route | { name: 'signin' } = needsSignIn
    ? { name: 'signin' }
    : !configured
      ? { name: 'setup', mode: 'first' }
      : arriving
        ? { name: 'setup', mode: 'welcome' }
        : stack[stack.length - 1]
  // a deletion that can still be taken back is kept once you go to another screen (lib/undo.ts)
  useEffect(() => settleUndo(), [route.name, stack.length])

  return (
    <MotionConfig reducedMotion={debug.noMotion ? 'always' : 'user'}>
      <NavCtx.Provider value={trans}>
        {/* outside the app's frame, so it stays readable while a page sheet pushes the app back */}
        {debug.fps && <FpsMeter />}
        <SilkDepth>
          {debug.any && !debug.fps && <div className="debug-badge">debug: {debug.list.join(', ')}</div>}
          <AnimatePresence initial={false} custom={trans}>
            {route.name === 'setup' && <Setup key={`setup-${route.mode}`} nav={nav} mode={route.mode} loading={settling} onWelcomed={welcomed} />}
            {route.name === 'signin' && <SignInScreen key="signin" />}
            {route.name === 'home' && <Home key="home" nav={nav} />}
            {route.name === 'picker' && <Picker key="picker" nav={nav} />}
            {route.name === 'import' && <ImportWeights key="import" nav={nav} />}
            {route.name === 'session' && <SessionScreen key="session" nav={nav} />}
            {route.name === 'finish' && <Finish key="finish" nav={nav} log={route.log} weekDone={route.weekDone} />}
            {route.name === 'progress' && <Progress key={keyOf(route)} nav={nav} program={route.program} group={route.group} />}
            {route.name === 'exercise' && <ExerciseProgress key={keyOf(route)} nav={nav} program={route.program} exercise={route.exercise} />}
          </AnimatePresence>
        </SilkDepth>
        {ssoPending && <SsoCallback />}
        {/* (outside the app's frame: it doesn't recede with it behind a page sheet) */}
        <UpdateToast />
        <UndoToast />
      </NavCtx.Provider>
    </MotionConfig>
  )
}
