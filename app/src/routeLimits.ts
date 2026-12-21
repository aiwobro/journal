import { commentBudget } from './commentRules'
import { likeBudget } from './likeRules'
import { attemptBudget } from './readingAccess'

// Fixed set of bounded 60-second windows. Separate purposes, shared across
// route bundles. No disk persistence of visitor identifiers or fingerprints.
function createLimits() {
  return {
    comments: { take: commentBudget(), pending: 0 },
    likes: { take: likeBudget(), pending: 0 },
    letters: { visitors: commentBudget(), writers: commentBudget(), pending: 0 },
    passwords: attemptBudget(),
    search: { pending: 0, start: 0, requests: 0 },
  }
}
const runtime = globalThis as typeof globalThis & { __shanwaiLimits?: ReturnType<typeof createLimits> }
export const limits = runtime.__shanwaiLimits ??= createLimits()
