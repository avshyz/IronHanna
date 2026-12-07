import { useAuth, useClerk, useUser } from '@clerk/react'
import { useEffect, useSyncExternalStore } from 'react'

/**
 * The user's account (Clerk). Signing in is required: it's the first screen, before onboarding, and anyone
 * signed out (including people who onboarded before accounts existed) gets it before Home. Workout data still lives on the device (see store.ts).
 *
 * Offline, Clerk can't load (its script comes from Clerk's servers), so `status` would stay 'loading' forever.
 * A device that was signed in last time it checked keeps the app open meanwhile, so a workout at a gym
 * with no signal still works; only a device that never signed in waits on the sign-in screen.
 *
 * The e2e suite runs with VITE_FAKE_AUTH=1 (playwright.config.ts): no Clerk, no network. The account is
 * signed in unless a test writes 'out' to FAKE_KEY.
 */
export const fakeAuth = import.meta.env.VITE_FAKE_AUTH === '1'

export type AccountStatus = 'loading' | 'signed-in' | 'signed-out'
export interface Account {
  status: AccountStatus
  /** signed in, and the user's details have arrived */
  ready: boolean
  /** who's signed in (Clerk's user id): whose data the device shows (store.ts `setOwner`) */
  userId: string | null
  email: string | null
  signOut: () => Promise<void>
}

/** set while this device's last check found a signed-in session */
const SIGNED_IN_KEY = 'ironhanna:signed-in'
export const FAKE_KEY = 'ironhanna:e2e-auth'

const wasSignedIn = () => {
  try {
    return localStorage.getItem(SIGNED_IN_KEY) === '1'
  } catch {
    return false
  }
}
const remember = (signedIn: boolean) => {
  try {
    if (signedIn) localStorage.setItem(SIGNED_IN_KEY, '1')
    else localStorage.removeItem(SIGNED_IN_KEY)
  } catch {
    /* storage blocked: Clerk's own answer still counts on every launch */
  }
}

function useClerkAccount(): Account {
  const { isLoaded, isSignedIn, userId } = useAuth()
  const { user } = useUser()
  const clerk = useClerk()
  useEffect(() => {
    if (isLoaded) remember(!!isSignedIn)
    if (isSignedIn) endSso()
    // the app was loaded again after Clerk's callback, and there's no session: it didn't go through
    else if (isLoaded && !location.hash.includes(SSO_HASH)) endSso()
  }, [isLoaded, isSignedIn])
  return {
    status: !isLoaded ? 'loading' : isSignedIn ? 'signed-in' : 'signed-out',
    ready: !!isSignedIn && !!user,
    userId: isSignedIn ? (userId ?? null) : null,
    email: user?.primaryEmailAddress?.emailAddress ?? null,
    signOut: () => clerk.signOut(),
  }
}

// ---- e2e: a stand-in account kept in localStorage ----
/** e2e: who the stand-in account is (a spec can sign in as someone else) */
export const FAKE_USER_KEY = 'ironhanna:e2e-user'
const FAKE_USER = 'user_test'
const fakeListeners = new Set<() => void>()
/** the stand-in account's user id, or null signed out */
const readFake = () => {
  try {
    return localStorage.getItem(FAKE_KEY) === 'out' ? null : (localStorage.getItem(FAKE_USER_KEY) ?? FAKE_USER)
  } catch {
    return FAKE_USER
  }
}
export function setFakeSignedIn(signedIn: boolean) {
  localStorage.setItem(FAKE_KEY, signedIn ? 'in' : 'out')
  fakeListeners.forEach((l) => l())
}
/**
 * e2e: the provider's return, played by the stand-in account. Signs in, unless the spec stored 'fail' under
 * FAKE_SSO_KEY: then Clerk "asks for another step" (#/factor-one) and the sign-in screen takes over.
 */
export const FAKE_SSO_KEY = 'ironhanna:e2e-sso'
export function fakeSsoCallback() {
  if (localStorage.getItem(FAKE_SSO_KEY) === 'fail') {
    history.replaceState(history.state, '', '#/factor-one')
    ssoMoved()
  } else {
    history.replaceState(history.state, '', SIGN_IN_URL)
    setFakeSignedIn(true)
    endSso()
  }
}
function useFakeAccount(): Account {
  const userId = useSyncExternalStore(
    (l) => {
      fakeListeners.add(l)
      return () => fakeListeners.delete(l)
    },
    readFake,
  )
  const signedIn = userId != null
  return {
    status: signedIn ? 'signed-in' : 'signed-out',
    ready: signedIn,
    userId,
    email: signedIn ? 'test@example.com' : null,
    signOut: async () => setFakeSignedIn(false),
  }
}

/** (chosen once at build time, so it's always the same hook) */
export const useAccount: () => Account = fakeAuth ? useFakeAccount : useClerkAccount

// ---- sign in ⇄ sign up ----
// The sign-in screen shows Clerk's sign-in, or its sign-up when the address says `?sign-up` (Clerk's "Sign up"
// and "Sign in" links go to SIGN_UP_URL / SIGN_IN_URL, through main.tsx's `stay`).
// (the app's own folder, not the site's root: on GitHub Pages it lives at /IronHanna/)
export const APP_PATH = typeof location !== 'undefined' ? new URL('.', location.href).pathname : '/'
export const SIGN_IN_URL = APP_PATH
export const SIGN_UP_URL = `${APP_PATH}?sign-up`
export type AuthMode = 'sign-in' | 'sign-up'
const modeFromUrl = (): AuthMode => (typeof location !== 'undefined' && new URLSearchParams(location.search).has('sign-up') ? 'sign-up' : 'sign-in')
let authMode = modeFromUrl()
const modeListeners = new Set<() => void>()
export function useAuthMode() {
  return useSyncExternalStore(
    (l) => {
      modeListeners.add(l)
      return () => modeListeners.delete(l)
    },
    () => authMode,
  )
}
/** the address changed (Clerk moved it, or back/forward): follow it */
export function addressChanged() {
  const m = modeFromUrl()
  if (m !== authMode) {
    authMode = m
    modeListeners.forEach((l) => l())
  }
  ssoMoved()
}
if (typeof window !== 'undefined') addEventListener('popstate', addressChanged)
export function setAuthMode(mode: AuthMode) {
  history.replaceState(history.state, '', mode === 'sign-up' ? SIGN_UP_URL : SIGN_IN_URL)
  addressChanged()
}

// ---- coming back from Google / Apple ----
// Signing in with a provider leaves the app, and comes back as a fresh page load while Clerk (still loading)
// finishes the sign-in: until it has, the app shows the logo spinning, not an empty sign-in screen. Where it
// comes back to varies (Clerk's development instance: `/?__clerk_handshake=…`; its callback step:
// `#/sso-callback`, run out of sight by SsoCallback in screens/SignIn.tsx), so tapping a provider's button
// marks the tab (sessionStorage) before it leaves, and any load while marked waits for Clerk's answer.
const SSO_HASH = 'sso-callback'
const RETURN_PARAMS = /[?&]__clerk_(handshake|status)=/
const SSO_KEY = 'ironhanna:sso-return'
const ssoInTab = () => {
  try {
    return sessionStorage.getItem(SSO_KEY) === '1'
  } catch {
    return false
  }
}
let ssoPending = typeof location !== 'undefined' && (location.hash.includes(SSO_HASH) || RETURN_PARAMS.test(location.search) || ssoInTab())
if (ssoPending) {
  try {
    sessionStorage.setItem(SSO_KEY, '1')
  } catch {
    /* (then only the first load knows) */
  }
}
/** a provider's button was tapped: the app is about to leave for it, and comes back to the spinning logo */
export function markSsoStart() {
  try {
    sessionStorage.setItem(SSO_KEY, '1')
  } catch {
    /* (then the return shows the sign-in screen until Clerk has loaded) */
  }
}
/** the app opened on a provider's return: it starts on the spinning logo (App's `arriving`) */
export const ssoAtBoot = ssoPending
const ssoListeners = new Set<() => void>()
function endSso() {
  try {
    sessionStorage.removeItem(SSO_KEY)
  } catch {
    /* nothing to forget */
  }
  if (!ssoPending) return
  ssoPending = false
  ssoListeners.forEach((l) => l())
}
/**
 * Clerk moved the address on from its callback: it's done. With a session (Clerk sets it before it moves on),
 * the sign-in went through, and the app waits for it to reach React (`useClerkAccount` ends the wait). Without
 * one, it failed or needs the user for another step: the sign-in screen takes over and shows where Clerk is.
 */
export function ssoMoved() {
  if (!ssoPending || location.hash.includes(SSO_HASH)) return
  const clerk = (window as unknown as { Clerk?: { session?: unknown } }).Clerk
  if (!clerk?.session) endSso()
}
if (ssoPending) {
  addEventListener('hashchange', ssoMoved)
  // (never wait forever: if nothing has come of it by then, back to the sign-in screen)
  setTimeout(endSso, 20_000)
}
export function useSsoPending() {
  return useSyncExternalStore(
    (l) => {
      ssoListeners.add(l)
      return () => ssoListeners.delete(l)
    },
    () => ssoPending,
  )
}

/**
 * The sign-in screen is up: Clerk says signed out, or it hasn't answered and this device never signed in —
 * unless the app has just come back from a provider and Clerk is still finishing that sign-in.
 */
export function useNeedsSignIn() {
  const { status } = useAccount()
  const sso = useSsoPending()
  if (status === 'signed-in') return false
  if (sso) return false
  return status === 'signed-out' || (status === 'loading' && !wasSignedIn())
}
