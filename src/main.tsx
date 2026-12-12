import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/figtree'
import '@fontsource-variable/nunito'
import './styles.css'
import App from './App'
import { debug } from './lib/debug'
import { keepPageInPlace } from './lib/homeScreen'
import { ClerkProvider } from '@clerk/react'
import { addressChanged, APP_PATH, fakeAuth, SIGN_IN_URL, SIGN_UP_URL, useAuthMode } from './lib/account'
import { ConvexRoot } from './lib/convex'
import { FakeSync } from './sync/run'

// iOS Safari only applies :active styles when a touch listener exists — needed for native-feeling press highlights
// (?debug=notouch drops it, to rule it out when hunting per-tap jank)
if (!debug.noTouch) document.addEventListener('touchstart', () => {}, { passive: true })

keepPageInPlace()

// Clerk's own navigations within the app (after signing in or out, sign in ⇄ sign up) only change the address:
// the app follows Clerk's state and the address, so a reload there would just be a flash
const stay = (to: string) => {
  const url = new URL(to, location.href)
  // (Clerk drops the folder's trailing slash: /IronHanna → /IronHanna/, so a reload lands in the app)
  if (`${url.pathname}/` === APP_PATH) url.pathname = APP_PATH
  history.replaceState(history.state, '', url.pathname + url.search + url.hash)
  addressChanged()
}

// the main button says what it does: Sign in, or Sign up (Clerk's own label is "Continue")
const SIGN_IN_TEXT = { formButtonPrimary: 'Sign in' }
const SIGN_UP_TEXT = { formButtonPrimary: 'Sign up' }

function ClerkRoot() {
  const mode = useAuthMode()
  return (
    // (sign-in and sign-up live in the app: without the URLs Clerk sends some steps to its own hosted page, and
    // everything after them to the site's root — not the app's folder on GitHub Pages)
    <ClerkProvider
      afterSignOutUrl={SIGN_IN_URL}
      signInFallbackRedirectUrl={APP_PATH}
      signUpFallbackRedirectUrl={APP_PATH}
      signInUrl={SIGN_IN_URL}
      signUpUrl={SIGN_UP_URL}
      routerPush={stay}
      routerReplace={stay}
      localization={mode === 'sign-up' ? SIGN_UP_TEXT : SIGN_IN_TEXT}
    >
      <ConvexRoot>
        <App />
      </ConvexRoot>
    </ClerkProvider>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* the e2e suite runs without Clerk (see lib/account.ts) */}
    {fakeAuth ? (
      <>
        <App />
        <FakeSync />
      </>
    ) : (
      <ClerkRoot />
    )}
  </StrictMode>,
)
