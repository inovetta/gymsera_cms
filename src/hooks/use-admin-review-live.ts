'use client'

import { useEffect, useRef } from 'react'
import { useQueryClient, type QueryKey } from '@tanstack/react-query'
import { subscribeAdminReviewChange } from '@/lib/realtime/admin-review-bus'
import { useToast } from '@/hooks/use-toast'

/** The quiet fallback refetch while the tab is visible (NEW-317). */
export const ADMIN_REVIEW_POLL_MS = 20_000
/** A refetch that lands this soon after the admin's own action is that action's result, not news. */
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
 * Keeps an admin review page current without a manual refresh (NEW-317): the realtime signal from
 * the session's socket refetches the given queries at once, a 20 s refetch covers a missing or
 * dropped socket (only while the tab is visible), and a small "Updated" toast says when what the
 * admin sees actually changed. The admin's own approve / reject / upload does not toast.
 *
 * @param prefixes query-key prefixes of the page, e.g. `[['review-queue']]`.
 */
export function useAdminReviewLive(prefixes: readonly QueryKey[]) {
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
    const unsubscribe = subscribeAdminReviewChange(refetch)
    const timer = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') refetch()
    }, ADMIN_REVIEW_POLL_MS)
    return () => {
      unsubscribe()
      clearInterval(timer)
    }
  }, [queryClient, prefixKey])

  // "Updated" only when a refetch brought something the admin did not cause.
  useEffect(() => {
    const seen = new Map<string, string>()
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
      if (event.type !== 'updated' || event.action.type !== 'success') return
      const { query } = event
      if (!matches(query.queryKey, prefixesRef.current)) return
      const signature = reviewSignature(query.state.data)
      const before = seen.get(query.queryHash)
      seen.set(query.queryHash, signature)
      if (before === undefined || before === signature) return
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
