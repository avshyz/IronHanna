/**
 * Convex's runtime has `process.env` (auth.config.ts reads Clerk's issuer from it): this declares it for the
 * functions' own type check, without pulling Node's types into the app. (Two dots in the name: the CLI never
 * deploys it as a module.)
 */
declare const process: { env: Record<string, string | undefined> }
