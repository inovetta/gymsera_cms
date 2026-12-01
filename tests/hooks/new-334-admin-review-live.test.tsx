import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ADMIN_REVIEW_POLL_MS, reviewSignature, useAdminReviewLive } from '@/hooks/use-admin-review-live'
import { publishAdminReviewChange, type ReviewQueueUpdate } from '@/lib/realtime/admin-review-bus'

/**
 * NEW-334: the review queue and the organization page follow a host's upload, submission or status
 * change without a manual refresh. `review_queue_updated` (contract v2 A4 K4) refetches at once (an
 * organization page only for its own organization), a 20 s refetch runs only while the tab is
 * visible, and "Updated" shows only when what the admin sees changed and the admin did not cause it.
 */
const toast = vi.fn()
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))

const event = (over: Partial<ReviewQueueUpdate> = {}): ReviewQueueUpdate => ({
  kind: 'ORGANIZATION', change: 'submitted', organizationId: 'org-1', status: 'PENDING_REVIEW', at: '2026-11-30T10:00:00Z', ...over,
})

let serverItems: string[]
let fetchCount: number
let fetchDelayMs: number
const envelope = () => ({ success: true, data: { items: [...serverItems] }, meta: { timestamp: new Date().toISOString(), requestId: `r-${fetchCount}` } })

function Page({ organizationId }: { organizationId?: string }) {
  useAdminReviewLive([['review-queue']], { organizationId })
  const queryClient = useQueryClient()
  const { data } = useQuery({
    queryKey: ['review-queue', 'all', 1],
    queryFn: async () => {
      fetchCount += 1
      const items = envelope()
      if (fetchDelayMs) await new Promise((r) => setTimeout(r, fetchDelayMs))
      return items
    },
  })
  const approve = useMutation({
    mutationFn: async () => { serverItems = serverItems.slice(1) },
    // As the real panels do (business-review-panel `refresh()`): invalidate without returning the
    // promise, so the mutation settles before the refetch answers.
    onSuccess: () => { void queryClient.invalidateQueries({ queryKey: ['review-queue'] }) },
  })
  return (
    <>
      <ul>{data?.data.items.map((i) => <li key={i}>{i}</li>)}</ul>
      <button onClick={() => approve.mutate()}>approve</button>
    </>
  )
}

const setVisibility = (state: 'visible' | 'hidden') =>
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })

const mount = (organizationId?: string) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 0, refetchOnWindowFocus: false } } })}>
      <Page organizationId={organizationId} />
    </QueryClientProvider>
  )

beforeEach(() => {
  toast.mockReset()
  serverItems = ['Iron Works']
  fetchCount = 0
  fetchDelayMs = 0
  setVisibility('visible')
})
afterEach(() => {
  vi.useRealTimers()
})

describe('NEW-334: admin review pages stay current', () => {
  it('review_queue_updated refetches at once and toasts "Updated" when a new item arrived', async () => {
    mount()
    await screen.findByText('Iron Works')
    serverItems = ['Iron Works', 'Peak Fitness']
    act(() => publishAdminReviewChange(event({ organizationId: 'org-2' })))
    await screen.findByText('Peak Fitness')
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Updated' })))
    expect(toast).toHaveBeenCalledTimes(1)
  })

  it("an organization page refetches on its own organization's event and on a reconnect, not on another's", async () => {
    mount('org-1')
    await screen.findByText('Iron Works')
    act(() => publishAdminReviewChange(event({ organizationId: 'org-2' })))
    await new Promise((r) => setTimeout(r, 30))
    expect(fetchCount).toBe(1)

    act(() => publishAdminReviewChange(event({ kind: 'BUSINESS', change: 'document_uploaded', businessId: 'biz-1' })))
    await waitFor(() => expect(fetchCount).toBe(2))

    act(() => publishAdminReviewChange(null))
    await waitFor(() => expect(fetchCount).toBe(3))
  })

  it('a refetch with only a new timestamp / requestId is not a change: no toast', async () => {
    mount()
    await screen.findByText('Iron Works')
    act(() => publishAdminReviewChange(event()))
    await waitFor(() => expect(fetchCount).toBe(2))
    await new Promise((r) => setTimeout(r, 20))
    expect(toast).not.toHaveBeenCalled()
  })

  it("the admin's own action does not toast, nor the server's event that follows it", async () => {
    serverItems = ['Iron Works', 'Peak Fitness']
    mount()
    await screen.findByText('Peak Fitness')
    act(() => screen.getByText('approve').click())
    act(() => publishAdminReviewChange(event({ change: 'approved', status: 'APPROVED' })))
    await waitFor(() => expect(screen.queryByText('Iron Works')).not.toBeInTheDocument())
    await new Promise((r) => setTimeout(r, 20))
    expect(toast).not.toHaveBeenCalled()
  })

  it("the admin's own action does not toast even when the server answers the refetch slowly", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    serverItems = ['Iron Works', 'Peak Fitness']
    mount()
    await screen.findByText('Peak Fitness')
    fetchDelayMs = 8_000 // longer than the 5 s quiet window
    act(() => screen.getByText('approve').click())
    await act(async () => { await vi.advanceTimersByTimeAsync(9_000) })
    await waitFor(() => expect(screen.queryByText('Iron Works')).not.toBeInTheDocument())
    expect(toast).not.toHaveBeenCalled()
  })

  it('refetches every 20 s while the tab is visible, not while it is hidden', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    mount()
    await screen.findByText('Iron Works')
    expect(fetchCount).toBe(1)

    await act(async () => { await vi.advanceTimersByTimeAsync(ADMIN_REVIEW_POLL_MS) })
    await waitFor(() => expect(fetchCount).toBe(2))

    setVisibility('hidden')
    await act(async () => { await vi.advanceTimersByTimeAsync(ADMIN_REVIEW_POLL_MS * 3) })
    expect(fetchCount).toBe(2)

    setVisibility('visible')
    serverItems = ['Iron Works', 'Peak Fitness']
    await act(async () => { await vi.advanceTimersByTimeAsync(ADMIN_REVIEW_POLL_MS) })
    await waitFor(() => expect(fetchCount).toBe(3))
    await screen.findByText('Peak Fitness')
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Updated' }))
  })

  it('stops listening when the page closes', async () => {
    const view = mount()
    await screen.findByText('Iron Works')
    view.unmount()
    act(() => publishAdminReviewChange(event()))
    await new Promise((r) => setTimeout(r, 20))
    expect(fetchCount).toBe(1)
  })
})

describe('reviewSignature', () => {
  it('ignores the envelope fields that differ on every response', () => {
    expect(reviewSignature({ data: { a: 1 }, meta: { timestamp: 't1', requestId: 'x' } }))
      .toBe(reviewSignature({ data: { a: 1 }, meta: { timestamp: 't2', requestId: 'y' }, timestamp: 'z' }))
    expect(reviewSignature({ data: { a: 1 } })).not.toBe(reviewSignature({ data: { a: 2 } }))
    expect(reviewSignature([{ id: 'd1' }])).not.toBe(reviewSignature([{ id: 'd1' }, { id: 'd2' }]))
  })
})
