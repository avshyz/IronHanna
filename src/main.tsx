import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/figtree'
import '@fontsource-variable/nunito'
import './styles.css'
import App from './App'
import { debug } from './lib/debug'
import { ClerkProvider } from '@clerk/react'
import { addressChanged, fakeAuth, SIGN_IN_URL, SIGN_UP_URL, useAuthMode } from './lib/account'

// iOS Safari only applies :active styles when a touch listener exists — needed for native-feeling press highlights
// (?debug=notouch drops it, to rule it out when hunting per-tap jank)
if (!debug.noTouch) document.addEventListener('touchstart', () => {}, { passive: true })

// Clerk's own navigations within the app (after signing in or out, sign in ⇄ sign up) only change the address:
// the app follows Clerk's state and the address, so a reload there would just be a flash
const stay = (to: string) => {
  history.replaceState(history.state, '', to)
  addressChanged()
}

// the main button says what it does: Sign in, or Sign up (Clerk's own label is "Continue")
const SIGN_IN_TEXT = { formButtonPrimary: 'Sign in' }
const SIGN_UP_TEXT = { formButtonPrimary: 'Sign up' }

function ClerkRoot() {
  const mode = useAuthMode()
  return (
    // (sign-in and sign-up live in the app: without the URLs Clerk sends some steps to its own hosted page)
    <ClerkProvider
      afterSignOutUrl={SIGN_IN_URL}
      signInUrl={SIGN_IN_URL}
      signUpUrl={SIGN_UP_URL}
      routerPush={stay}
      routerReplace={stay}
      localization={mode === 'sign-up' ? SIGN_UP_TEXT : SIGN_IN_TEXT}
    >
      <App />
    </ClerkProvider>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* the e2e suite runs without Clerk (see lib/account.ts) */}
    {fakeAuth ? <App /> : <ClerkRoot />}
  </StrictMode>,
)
