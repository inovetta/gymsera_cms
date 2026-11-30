import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider, useMutation, useQuery } from '@tanstack/react-query'
import { ADMIN_REVIEW_POLL_MS, reviewSignature, useAdminReviewLive } from '@/hooks/use-admin-review-live'
import { publishAdminReviewChange } from '@/lib/realtime/admin-review-bus'

/**
 * NEW-317: the review queue and the organization page follow a host's upload, submission or status
 * change without a manual refresh. A realtime signal refetches at once, a 20 s refetch runs only
 * while the tab is visible, and "Updated" shows only when what the admin sees changed and the admin
 * did not cause it.
 */
const toast = vi.fn()
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))

let serverItems: string[]
let fetchCount: number
const envelope = () => ({ success: true, data: { items: [...serverItems] }, meta: { timestamp: new Date().toISOString(), requestId: `r-${fetchCount}` } })

function Queue() {
  useAdminReviewLive([['review-queue']])
  const { data } = useQuery({
    queryKey: ['review-queue', 'all', 1],
    queryFn: async () => {
      fetchCount += 1
      return envelope()
    },
  })
  const approve = useMutation({ mutationFn: async () => { serverItems = serverItems.slice(1) } })
  return (
    <>
      <ul>{data?.data.items.map((i) => <li key={i}>{i}</li>)}</ul>
      <button onClick={() => approve.mutate()}>approve</button>
    </>
  )
}

const setVisibility = (state: 'visible' | 'hidden') =>
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })

const mount = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 0, refetchOnWindowFocus: false } } })}>
      <Queue />
    </QueryClientProvider>
  )

beforeEach(() => {
  toast.mockReset()
  serverItems = ['Iron Works']
  fetchCount = 0
  setVisibility('visible')
})
afterEach(() => {
  vi.useRealTimers()
})

describe('NEW-317: admin review pages stay current', () => {
  it('a realtime signal refetches at once and toasts "Updated" when a new item arrived', async () => {
    mount()
    await screen.findByText('Iron Works')
    serverItems = ['Iron Works', 'Peak Fitness']
    act(() => publishAdminReviewChange())
    await screen.findByText('Peak Fitness')
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Updated' })))
    expect(toast).toHaveBeenCalledTimes(1)
  })

  it('a refetch with only a new timestamp / requestId is not a change: no toast', async () => {
    mount()
    await screen.findByText('Iron Works')
    act(() => publishAdminReviewChange())
    await waitFor(() => expect(fetchCount).toBe(2))
    await new Promise((r) => setTimeout(r, 20))
    expect(toast).not.toHaveBeenCalled()
  })

  it("the admin's own action does not toast", async () => {
    serverItems = ['Iron Works', 'Peak Fitness']
    mount()
    await screen.findByText('Peak Fitness')
    act(() => screen.getByText('approve').click())
    await waitFor(() => expect(serverItems).toEqual(['Peak Fitness']))
    act(() => publishAdminReviewChange())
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
    act(() => publishAdminReviewChange())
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
