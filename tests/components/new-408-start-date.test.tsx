import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import SubscriptionsPage from '@/app/(dashboard)/gym/subscriptions/page'
import { subscriptionsApi } from '@/lib/api/subscriptions'
import { paymentsApi } from '@/lib/api/payments'
import { organizationsApi } from '@/lib/api/organizations'
import { meApi, MyContext } from '@/lib/api/me'
import { startDateBounds, startDateError } from '@/lib/subscriptions/start-date'
import { ok } from '../fixtures/team'
import { frontDeskContext, ownerContext, withPermissions } from '../fixtures/context'

/**
 * NEW-408: a start date (today to 30 days ahead, branch timezone) when approving the payment of a
 * member's pending request. API contract A9 N2: only POST /payments/:id/action `verify` takes it.
 */
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/components/layout/header', () => ({ Header: () => <div /> }))
const { toast } = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/hooks/use-auth', () => ({
  useAuth: () => ({ user: { id: 'user-1', role: 'MEMBER' }, isPlatformAdmin: false, isGymHost: false }),
}))
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver

const sub = {
  id: 's1', userId: 'u1', branchId: 'branch-1', membershipPlanId: 'p1', status: 'PENDING', createdByRole: 'MEMBER',
  startDate: '2026-12-02', endDate: '2027-01-01', autoRenew: false, user: { fullName: 'Ali Raza' }, plan: { name: 'Monthly' },
}
const payment = { id: 'pay-1', userId: 'u1', status: 'PENDING', method: 'CASH', amount: 3000, currency: 'PKR', createdAt: '2026-12-02T08:00:00.000Z' }
let activate: ReturnType<typeof vi.spyOn>
let verify: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  vi.spyOn(subscriptionsApi, 'getStaffSubscriptions').mockResolvedValue(ok({ subscriptions: [sub] }) as never)
  vi.spyOn(subscriptionsApi, 'getStaffSubscription').mockResolvedValue(ok({ subscription: sub, payments: [payment], invoice: null }) as never)
  vi.spyOn(subscriptionsApi, 'previewSubscription').mockResolvedValue(ok({ price: 3000, joiningFee: 0, securityFee: 0, total: 3000 }) as never)
  vi.spyOn(organizationsApi, 'getMine').mockResolvedValue(ok({ organization: { status: 'ACTIVE' } }) as never)
  vi.spyOn(organizationsApi, 'getBranches').mockResolvedValue(ok({ branches: [{ id: 'branch-1', timezone: 'Asia/Karachi' }] }) as never)
  activate = vi.spyOn(subscriptionsApi, 'activateSubscription').mockResolvedValue(ok({ subscription: sub }) as never)
  verify = vi.spyOn(paymentsApi, 'verifyOrRejectPayment').mockResolvedValue(ok({}) as never)
})
afterEach(() => { vi.restoreAllMocks(); toast.mockClear() })

const open = async (context: MyContext) => {
  vi.spyOn(meApi, 'getContext').mockResolvedValue(ok(context) as never)
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <SubscriptionsPage />
    </QueryClientProvider>
  )
  fireEvent.click(await screen.findByText('Ali Raza'))
  await screen.findByRole('button', { name: /verify payment/i })
}
const verifyButton = () => screen.getByRole('button', { name: /verify payment/i })

describe('NEW-408: start date on payment approval', () => {
  it('allows today to 30 days ahead, counted in the branch timezone', () => {
    // 20:00 UTC on 2 December is already 3 December in Karachi (UTC+5).
    const now = new Date('2026-12-02T20:00:00.000Z')
    expect(startDateBounds(now, 'Asia/Karachi')).toEqual({ min: '2026-12-03', max: '2027-01-02' })
    expect(startDateError('2026-12-02', now, 'Asia/Karachi')).toBeTruthy()
    expect(startDateError('2027-01-03', now, 'Asia/Karachi')).toBeTruthy()
    expect(startDateError('2027-01-02', now, 'Asia/Karachi')).toBeNull()
    expect(startDateError('', now, 'Asia/Karachi')).toBeNull()
  })

  it('sends the chosen date with verify only, and blocks one out of range', async () => {
    await open(ownerContext)
    const field = await screen.findByLabelText(/start date \(optional/i)
    fireEvent.change(field, { target: { value: '2000-01-01' } })
    expect(verifyButton()).toBeDisabled()

    const { max } = startDateBounds(new Date(), 'Asia/Karachi')
    await waitFor(() => expect(field).toHaveAttribute('max', max))
    fireEvent.change(field, { target: { value: max } })
    fireEvent.click(verifyButton())
    await waitFor(() => expect(verify).toHaveBeenCalledWith('pay-1', { action: 'verify', startDate: max }))
  })

  it('activating without a payment never sends a date', async () => {
    await open(ownerContext)
    fireEvent.change(await screen.findByLabelText(/start date \(optional/i), { target: { value: startDateBounds().max } })
    fireEvent.click(screen.getByRole('button', { name: /activate \(no payment\)/i }))
    await waitFor(() => expect(activate).toHaveBeenCalledWith('s1'))
  })

  it('without subscriptions.set_start_date there is no picker and verify sends no date', async () => {
    await open(withPermissions(frontDeskContext, ['payments.verify']))
    expect(screen.queryByLabelText(/start date \(optional/i)).not.toBeInTheDocument()
    fireEvent.click(verifyButton())
    await waitFor(() => expect(verify).toHaveBeenCalledWith('pay-1', { action: 'verify' }))
  })
})
