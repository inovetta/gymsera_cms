/**
 * In-page signal "something in the admin review changed" (NEW-334). The one socket of the session
 * (RealtimeBridge) publishes; the review pages subscribe and refetch. The server's event carries ids
 * only (contract v2 A4 K4), so the pages always ask the server again: nothing is decided in the browser.
 */

/** `review_queue_updated` (contract v2 A4 K4), sent to the room `platform_admins`. */
export interface ReviewQueueUpdate {
  kind: 'ORGANIZATION' | 'BUSINESS'
  change: 'submitted' | 'document_uploaded' | 'document_reviewed' | 'approved' | 'rejected'
  organizationId: string
  businessId?: string
  documentIds?: string[]
  documentType?: string
  status?: string
  at: string
}

/** `null` = refetch everything (after a reconnect, when events may have been missed). */
type Listener = (update: ReviewQueueUpdate | null) => void

const listeners = new Set<Listener>()

/** The payload as sent, or `null` when it is not the K4 shape (then every review page refetches). */
export function parseReviewQueueUpdate(payload: unknown): ReviewQueueUpdate | null {
  const p = payload as Partial<ReviewQueueUpdate> | null
  if (!p || typeof p !== 'object' || typeof p.organizationId !== 'string' || !p.organizationId) return null
  return p as ReviewQueueUpdate
}

export function publishAdminReviewChange(update: ReviewQueueUpdate | null): void {
  for (const listener of Array.from(listeners)) listener(update)
}

export function subscribeAdminReviewChange(listener: Listener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
