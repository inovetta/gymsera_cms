'use client'

import { useEffect, useRef } from 'react'
import { useQueryClient, type QueryKey } from '@tanstack/react-query'
import { subscribeAdminReviewChange, type ReviewQueueUpdate } from '@/lib/realtime/admin-review-bus'
import { useToast } from '@/hooks/use-toast'

/** The quiet fallback refetch while the tab is visible (NEW-334). */
export const ADMIN_REVIEW_POLL_MS = 20_000
/** A refetch that starts this soon after the admin's own action is that action's result, not news. */
const OWN_ACTION_QUIET_MS = 5_000
/** Several queries changing together give one toast. */
const TOAST_GAP_MS = 3_000

/** Envelope fields that differ on every response (response.utils.js `meta`), so never a change. */
const VOLATILE_KEYS = new Set(['meta', 'timestamp', 'requestId'])

/** What the admin sees of a response: the same signature means nothing visible changed. */
export function reviewSignature(data: unknown): string {
  if (data === null || typeof data !== 'object' || Array.isArray(data)) return JSON.stringify(data) ?? ''
  const rest = Object.fromEntries(Object.entries(data as Record<string, unknown>).filter(([k]) => !VOLATILE_KEYS.has(k)))
  return JSON.stringify(rest)
}

const matches = (queryKey: QueryKey, prefixes: readonly QueryKey[]) =>
  prefixes.some((prefix) => prefix.every((part, i) => JSON.stringify(queryKey[i]) === JSON.stringify(part)))

/**
 * Keeps an admin review page current without a manual refresh (NEW-334): `review_queue_updated`
 * (contract v2 A4 K4) refetches the given queries at once, a 20 s refetch covers a missing or
 * dropped socket (only while the tab is visible), and a small "Updated" toast says when what the
 * admin sees actually changed. The admin's own approve / reject / upload does not toast.
 *
 * @param prefixes query-key prefixes of the page, e.g. `[['review-queue']]`.
 * @param options.organizationId on an organization page: events for another organization are ignored.
 */
export function useAdminReviewLive(prefixes: readonly QueryKey[], options: { organizationId?: string } = {}) {
  const { organizationId } = options
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const prefixesRef = useRef(prefixes)
  prefixesRef.current = prefixes
  const toastRef = useRef(toast)
  toastRef.current = toast
  const prefixKey = JSON.stringify(prefixes)

  // Realtime and the visible-tab poll: both only ask the server again.
  useEffect(() => {
    const refetch = () => {
      for (const queryKey of prefixesRef.current) {
        void queryClient.invalidateQueries({ queryKey, refetchType: 'active' })
      }
    }
    // The queue refetches on every event; an organization page on its own organization's, and on
    // `null` (a reconnect: events may have been missed).
    const unsubscribe = subscribeAdminReviewChange((update: ReviewQueueUpdate | null) => {
      if (update && organizationId && update.organizationId !== organizationId) return
      refetch()
    })
    const timer = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') refetch()
    }, ADMIN_REVIEW_POLL_MS)
    return () => {
      unsubscribe()
      clearInterval(timer)
    }
  }, [queryClient, prefixKey, organizationId])

  // "Updated" only when a refetch brought something the admin did not cause.
  useEffect(() => {
    const seen = new Map<string, string>()
    /** Query hashes whose refetch in flight started from the admin's own action. */
    const ownFetch = new Set<string>()
    let lastOwnAction = 0
    let lastToast = 0

    for (const query of queryClient.getQueryCache().getAll()) {
      if (matches(query.queryKey, prefixesRef.current) && query.state.data !== undefined) {
        seen.set(query.queryHash, reviewSignature(query.state.data))
      }
    }

    // Only a mutation's own state change (pending, success, error) is an action; a component with
    // useMutation also emits observer events on every render.
    const unsubscribeMutations = queryClient.getMutationCache().subscribe((event) => {
      if (event.type === 'added' || event.type === 'updated') lastOwnAction = Date.now()
    })
    const unsubscribeQueries = queryClient.getQueryCache().subscribe((event) => {
      if (event.type !== 'updated') return
      const { query, action } = event
      if (!matches(query.queryKey, prefixesRef.current)) return
      // Judge a refetch by when it started: one that starts while the admin's action is pending or
      // just after it carries that action's result, however long the server takes to answer.
      if (action.type === 'fetch') {
        if (queryClient.isMutating() > 0 || Date.now() - lastOwnAction < OWN_ACTION_QUIET_MS) ownFetch.add(query.queryHash)
        else ownFetch.delete(query.queryHash)
        return
      }
      if (action.type !== 'success') return
      const own = ownFetch.delete(query.queryHash)
      const signature = reviewSignature(query.state.data)
      const before = seen.get(query.queryHash)
      seen.set(query.queryHash, signature)
      if (before === undefined || before === signature || own) return
      const now = Date.now()
      if (queryClient.isMutating() > 0 || now - lastOwnAction < OWN_ACTION_QUIET_MS) return
      if (now - lastToast < TOAST_GAP_MS) return
      lastToast = now
      toastRef.current({ title: 'Updated', description: 'This page shows the latest changes.' })
    })
    return () => {
      unsubscribeMutations()
      unsubscribeQueries()
    }
  }, [queryClient, prefixKey])
}
