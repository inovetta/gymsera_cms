/**
 * In-page signal "something in the admin review may have changed" (NEW-317). The one socket of the
 * session (RealtimeBridge) publishes; the review pages subscribe and refetch. The signal carries no
 * data: the pages always ask the server again, so nothing is decided in the browser.
 */

type Listener = () => void

const listeners = new Set<Listener>()

export function publishAdminReviewChange(): void {
  for (const listener of Array.from(listeners)) listener()
}

export function subscribeAdminReviewChange(listener: Listener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
