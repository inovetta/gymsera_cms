import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import SubscriptionsPage from '@/app/(dashboard)/gym/subscriptions/page'
import { subscriptionsApi } from '@/lib/api/subscriptions'
import { organizationsApi } from '@/lib/api/organizations'
import { meApi, MyContext } from '@/lib/api/me'
import { startDateBounds, startDateError } from '@/lib/subscriptions/start-date'
import { ok } from '../fixtures/team'
import { frontDeskContext, ownerContext } from '../fixtures/context'

/** NEW-408: a start date (today to 30 days ahead) when approving a member's pending request. */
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
let activate: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  vi.spyOn(subscriptionsApi, 'getStaffSubscriptions').mockResolvedValue(ok({ subscriptions: [sub] }) as never)
  vi.spyOn(subscriptionsApi, 'getStaffSubscription').mockResolvedValue(ok({ subscription: sub, payments: [], invoice: null }) as never)
  vi.spyOn(organizationsApi, 'getMine').mockResolvedValue(ok({ organization: { status: 'ACTIVE' } }) as never)
  activate = vi.spyOn(subscriptionsApi, 'activateSubscription').mockResolvedValue(ok({ subscription: sub }) as never)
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
  await screen.findByRole('button', { name: /activate \(no payment\)/i })
}
const activateButton = () => screen.getByRole('button', { name: /activate \(no payment\)/i })

describe('NEW-408: start date on approval', () => {
  it('allows today to 30 days ahead', () => {
    const now = new Date(2026, 11, 2)
    expect(startDateBounds(now)).toEqual({ min: '2026-12-02', max: '2027-01-01' })
    expect(startDateError('2026-12-01', now)).toBeTruthy()
    expect(startDateError('2027-01-02', now)).toBeTruthy()
    expect(startDateError('2027-01-01', now)).toBeNull()
    expect(startDateError('', now)).toBeNull()
  })

  it('sends the chosen date, blocks one out of range, and says when the API did not use it', async () => {
    await open(ownerContext)
    const field = await screen.findByLabelText(/start date \(optional/i)
    fireEvent.change(field, { target: { value: '2000-01-01' } })
    expect(activateButton()).toBeDisabled()

    const { max } = startDateBounds()
    fireEvent.change(field, { target: { value: max } })
    fireEvent.click(activateButton())
    await waitFor(() => expect(activate).toHaveBeenCalledWith('s1', max))
    // the mocked reply still starts on 2026-12-02, as an API without the field would
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: expect.stringMatching(/was not used/) })))
  })

  it('without subscriptions.set_start_date there is no picker and nothing extra is sent', async () => {
    await open(frontDeskContext)
    expect(screen.queryByLabelText(/start date \(optional/i)).not.toBeInTheDocument()
    fireEvent.click(activateButton())
    await waitFor(() => expect(activate).toHaveBeenCalledWith('s1', undefined))
  })
})
