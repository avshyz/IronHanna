import type { AuthConfig } from 'convex/server'

// Convex accepts Clerk's session tokens (Clerk dashboard → Integrations → Convex must be on).
// Every Convex deployment needs the Clerk instance's Frontend API URL:
//   npx convex env set CLERK_JWT_ISSUER_DOMAIN https://settling-bee-5130.clerk.accounts.dev          (dev)
//   npx convex env set --prod CLERK_JWT_ISSUER_DOMAIN https://settling-bee-5130.clerk.accounts.dev   (production)
export default {
  providers: [
    {
      domain: process.env.CLERK_JWT_ISSUER_DOMAIN!,
      applicationID: 'convex',
    },
  ],
} satisfies AuthConfig
