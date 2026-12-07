import { cronJobs } from 'convex/server'
import { internal } from './_generated/api'

const crons = cronJobs()

// deletions every device has had PRUNE_AFTER_DAYS to hear of (prune.ts) — daily, at a quiet hour
crons.cron('prune old deletions', '23 3 * * *', internal.prune.run, {})

export default crons
