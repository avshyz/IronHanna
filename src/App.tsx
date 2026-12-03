import { AnimatePresence, MotionConfig } from 'framer-motion'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ProgramId } from './data'
import { setMuted } from './lib/sound'
import { debug } from './lib/debug'
import { FpsMeter } from './components/FpsMeter'
import { SilkDepth } from './components/SilkSheet'
import { UpdateToast } from './components/UpdateToast'
import { useStore, type SessionLog } from './store'
import { NavCtx, type NavTransition } from './components/UI'
import { Setup, type SetupMode } from './screens/Setup'
import { Home } from './screens/Home'
import { Picker } from './screens/Picker'
import { SessionScreen } from './screens/Session'
import { Finish } from './screens/Finish'
import { Progress, type ProgressTab } from './screens/Progress'
import { ExerciseProgress } from './screens/ExerciseProgress'

export type Route =
  | { name: 'home' }
  | { name: 'setup'; mode: SetupMode }
  | { name: 'picker' }
  | { name: 'session' }
  | { name: 'finish'; log: SessionLog; weekDone: boolean }
  | { name: 'progress'; program: ProgramId; tab?: ProgressTab; group?: string }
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
  // you need a week and a path before anything else
  const configured = useStore((s) => s.week != null && s.program != null)
  const sound = useStore((s) => s.sound)
  const [stack, setStack] = useState<Route[]>([{ name: 'home' }])
  const [trans, setTrans] = useState<NavTransition>({ dir: 1, modal: false })
  const stackRef = useRef(stack)
  stackRef.current = stack

  useEffect(() => setMuted(!sound), [sound])

  // finishing onboarding swaps Setup for Home: fade, with the brand carried across (not a slide)
  const [wasConfigured, setWasConfigured] = useState(configured)
  if (configured !== wasConfigured) {
    setWasConfigured(configured)
    if (configured) setTrans({ dir: 1, modal: false, fade: true })
  }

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

  const nav: Nav = { go, replace, back, home }
  const route: Route = configured ? stack[stack.length - 1] : { name: 'setup', mode: 'first' }

  return (
    <MotionConfig reducedMotion={debug.noMotion ? 'always' : 'user'}>
      <NavCtx.Provider value={trans}>
        {/* outside the app's frame, so it stays readable while a page sheet pushes the app back */}
        {debug.fps && <FpsMeter />}
        <SilkDepth>
          {debug.any && !debug.fps && <div className="debug-badge">debug: {debug.list.join(', ')}</div>}
          <AnimatePresence initial={false} custom={trans}>
            {route.name === 'setup' && <Setup key={`setup-${route.mode}`} nav={nav} mode={route.mode} />}
            {route.name === 'home' && <Home key="home" nav={nav} />}
            {route.name === 'picker' && <Picker key="picker" nav={nav} />}
            {route.name === 'session' && <SessionScreen key="session" nav={nav} />}
            {route.name === 'finish' && <Finish key="finish" nav={nav} log={route.log} weekDone={route.weekDone} />}
            {route.name === 'progress' && <Progress key={keyOf(route)} nav={nav} program={route.program} tab={route.tab} group={route.group} />}
            {route.name === 'exercise' && <ExerciseProgress key={keyOf(route)} nav={nav} program={route.program} exercise={route.exercise} />}
          </AnimatePresence>
        </SilkDepth>
        {/* (outside the app's frame: it doesn't recede with it behind a page sheet) */}
        <UpdateToast />
      </NavCtx.Provider>
    </MotionConfig>
  )
}
