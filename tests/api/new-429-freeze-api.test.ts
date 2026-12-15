import { describe, it, expect, vi, beforeEach } from 'vitest'

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() }))
vi.mock('@/lib/api/client', () => ({ default: http }))

import { subscriptionsApi } from '@/lib/api/subscriptions'

// NEW-429 (gymsera_be docs/changes/NEW-429.md): routes and bodies the CMS sends.
describe('CMS freeze routes', () => {
  beforeEach(() => {
    Object.values(http).forEach((f) => f.mockReset())
    http.get.mockResolvedValue({ data: { success: true, data: { requests: [] } } })
    http.post.mockResolvedValue({ data: { success: true, data: {} } })
  })

  it('reads the queue with the branch and status filters', async () => {
    await subscriptionsApi.getFreezeRequests({ branchId: 'b-1', status: 'PENDING' })
    expect(http.get).toHaveBeenCalledWith('/subscriptions/staff/freeze-requests', { params: { branchId: 'b-1', status: 'PENDING' } })
  })

  it('approves without approvedDays when the days are as asked', async () => {
    await subscriptionsApi.decideFreezeRequest('r-1', { decision: 'APPROVE' })
    expect(http.post).toHaveBeenCalledWith('/subscriptions/staff/freeze-requests/r-1/decide', { decision: 'APPROVE' })
  })

  it('approves with adjusted days and rejects with a reason', async () => {
    await subscriptionsApi.decideFreezeRequest('r-1', { decision: 'APPROVE', approvedDays: 3 })
    await subscriptionsApi.decideFreezeRequest('r-2', { decision: 'REJECT', reason: 'Peak season' })
    expect(http.post).toHaveBeenNthCalledWith(1, '/subscriptions/staff/freeze-requests/r-1/decide', { decision: 'APPROVE', approvedDays: 3 })
    expect(http.post).toHaveBeenNthCalledWith(2, '/subscriptions/staff/freeze-requests/r-2/decide', { decision: 'REJECT', reason: 'Peak season' })
  })

  it('freezes directly with the new body, the reason optional, and still takes the old one', async () => {
    await subscriptionsApi.freezeSubscription('s-1', { startDate: '2027-01-05', days: 7 })
    await subscriptionsApi.freezeSubscription('s-1', { startDate: '2027-01-05', days: 7, reason: 'Travel' })
    await subscriptionsApi.freezeSubscription('s-1', { freezeFrom: '2027-01-05', freezeTo: '2027-01-12' })
    expect(http.post).toHaveBeenNthCalledWith(1, '/subscriptions/staff/s-1/freeze', { startDate: '2027-01-05', days: 7 })
    expect(http.post).toHaveBeenNthCalledWith(2, '/subscriptions/staff/s-1/freeze', { startDate: '2027-01-05', days: 7, reason: 'Travel' })
    expect(http.post).toHaveBeenNthCalledWith(3, '/subscriptions/staff/s-1/freeze', { freezeFrom: '2027-01-05', freezeTo: '2027-01-12' })
  })

  it('ends a freeze early at the staff route', async () => {
    await subscriptionsApi.endFreezeEarly('s-1', 'f-1')
    await subscriptionsApi.endFreezeEarly('s-1', 'f-1', 'Member is back')
    expect(http.post).toHaveBeenNthCalledWith(1, '/subscriptions/staff/s-1/freezes/f-1/end-early', {})
    expect(http.post).toHaveBeenNthCalledWith(2, '/subscriptions/staff/s-1/freezes/f-1/end-early', { reason: 'Member is back' })
  })

  it('never calls the member freeze route', async () => {
    await subscriptionsApi.freezeSubscription('s-1', { startDate: '2027-01-05', days: 7 })
    expect(http.post.mock.calls.some((c) => /^\/subscriptions\/s-1\/freeze$/.test(c[0]))).toBe(false)
  })
})
