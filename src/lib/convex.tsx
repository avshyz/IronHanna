import { useAuth } from '@clerk/react'
import { ConvexReactClient, useConvexAuth } from 'convex/react'
import { ConvexProviderWithClerk } from 'convex/react-clerk'
import type { ReactNode } from 'react'
import { useAccount } from './account'
import { convexTransport } from '../sync/convexTransport'
import { useSync } from '../sync/run'

/**
 * The backend (Convex). The app talks to the deployment at VITE_CONVEX_URL: `npx convex dev` writes the dev one to
 * .env.local, and the deploy workflow's `npx convex deploy` hands the production one to the build.
 * Convex knows who's calling from Clerk's session token (convex/auth.config.ts).
 *
 * Without a URL (the e2e suite, a checkout that hasn't run `npx convex dev`) there's no backend: the app runs on
 * the device alone, as before.
 */
const url = import.meta.env.VITE_CONVEX_URL as string | undefined
export const convex = url ? new ConvexReactClient(url) : null

/** inside ClerkProvider: Convex's requests carry the signed-in user's token */
export function ConvexRoot({ children }: { children: ReactNode }) {
  if (!convex) return <>{children}</>
  return (
    <ConvexProviderWithClerk client={convex} useAuth={useAuth}>
      <ConvexSync />
      {children}
    </ConvexProviderWithClerk>
  )
}

/** sync with the server once Convex has the signed-in person's token (sync/run.ts) */
function ConvexSync() {
  const { isAuthenticated } = useConvexAuth()
  const { userId } = useAccount()
  useSync(() => convexTransport(convex!), userId, isAuthenticated)
  return null
}
