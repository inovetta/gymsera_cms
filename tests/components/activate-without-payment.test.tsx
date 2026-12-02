import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import MemberDetailPage from '@/app/(dashboard)/gym/members/[id]/page'
import SubscriptionsPage from '@/app/(dashboard)/gym/subscriptions/page'
import { usersApi } from '@/lib/api/users'
import { subscriptionsApi } from '@/lib/api/subscriptions'
import { paymentsApi } from '@/lib/api/payments'
import { attendanceApi } from '@/lib/api/attendance'
import { organizationsApi } from '@/lib/api/organizations'
import { meApi, MyContext } from '@/lib/api/me'
import { ok } from '../fixtures/team'
import { frontDeskContext, ownerContext, withPermissions } from '../fixtures/context'

/**
 * Activating without a payment needs payments.verify at the membership's branch: the button is
 * hidden without it, and a 403 permission_denied is explained.
 */
vi.mock('next/navigation', () => ({ useParams: () => ({ id: 'u1' }), useRouter: () => ({ push: vi.fn(), back: vi.fn() }) }))
vi.mock('@/components/layout/header', () => ({ Header: () => <div /> }))
const { toast } = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/hooks/use-auth', () => ({
  useAuth: () => ({ user: { id: 'me', role: 'MEMBER' }, isPlatformAdmin: false, isGymHost: false }),
}))
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver

const MESSAGE = 'You do not have permission to activate a membership without payment here.'
const sub = (over: Record<string, unknown> = {}) => ({
  id: 's1', userId: 'u1', branchId: 'branch-1', membershipPlanId: 'p1', status: 'PENDING', createdByRole: 'STAFF',
  startDate: '2026-12-02', endDate: '2027-01-01', autoRenew: false, user: { fullName: 'Ali Raza' }, plan: { name: 'Monthly' }, ...over,
})

let activate: ReturnType<typeof vi.spyOn>
const subscriptions = (row = sub()) => {
  vi.spyOn(subscriptionsApi, 'getStaffSubscriptions').mockResolvedValue(ok({ subscriptions: [row] }) as never)
  vi.spyOn(subscriptionsApi, 'getStaffSubscription').mockResolvedValue(ok({ subscription: row, payments: [], invoice: null }) as never)
}

beforeEach(() => {
  subscriptions()
  vi.spyOn(usersApi, 'getUser').mockResolvedValue(ok({ user: { id: 'u1', fullName: 'Ali Raza', status: 'ACTIVE' } }) as never)
  vi.spyOn(paymentsApi, 'getPayments').mockResolvedValue(ok({ payments: [] }) as never)
  vi.spyOn(attendanceApi, 'getAttendance').mockResolvedValue(ok({ logs: [] }) as never)
  vi.spyOn(organizationsApi, 'getMine').mockResolvedValue(ok({ organization: { status: 'ACTIVE' } }) as never)
  activate = vi.spyOn(subscriptionsApi, 'activateSubscription').mockResolvedValue(ok({}) as never)
})
afterEach(() => { vi.restoreAllMocks(); toast.mockClear() })

const mount = (page: React.ReactElement, context: MyContext) => {
  vi.spyOn(meApi, 'getContext').mockResolvedValue(ok(context) as never)
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      {page}
    </QueryClientProvider>
  )
}
const member = () => screen.queryByRole('button', { name: 'Activate' })
const noPayment = () => screen.queryByRole('button', { name: /activate \(no payment\)/i })
const refused = { response: { status: 403, data: { code: 'permission_denied', message: 'Forbidden' } } }

describe('member page', () => {
  it('hides the button without payments.verify', async () => {
    mount(<MemberDetailPage />, frontDeskContext)
    await screen.findByRole('button', { name: /pay/i })
    await waitFor(() => expect(meApi.getContext).toHaveBeenCalled())
    expect(member()).not.toBeInTheDocument()
  })

  it('shows it with payments.verify at that branch, and explains a 403', async () => {
    activate.mockRejectedValue(refused)
    mount(<MemberDetailPage />, withPermissions(frontDeskContext, ['payments.verify']))
    fireEvent.click(await screen.findByRole('button', { name: 'Activate' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: MESSAGE })))
  })

  it('hides it for a membership at a branch where the permission is not held', async () => {
    subscriptions(sub({ branchId: 'branch-other' }))
    mount(<MemberDetailPage />, withPermissions(frontDeskContext, ['payments.verify']))
    await screen.findByRole('button', { name: /pay/i })
    expect(member()).not.toBeInTheDocument()
  })

  it('another refusal keeps the server message', async () => {
    activate.mockRejectedValue({ response: { status: 409, data: { message: 'Subscription is already active' } } })
    mount(<MemberDetailPage />, ownerContext)
    fireEvent.click(await screen.findByRole('button', { name: 'Activate' }))
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'Subscription is already active' }))
    )
  })
})

describe('subscription detail', () => {
  const open = async (context: MyContext) => {
    mount(<SubscriptionsPage />, context)
    fireEvent.click(await screen.findByText('Ali Raza'))
    await screen.findByRole('button', { name: /record cash payment/i })
  }

  it('hides Activate (No Payment) without payments.verify', async () => {
    await open(frontDeskContext)
    expect(noPayment()).not.toBeInTheDocument()
  })

  it('explains a 403', async () => {
    activate.mockRejectedValue(refused)
    await open(ownerContext)
    fireEvent.click(await screen.findByRole('button', { name: /activate \(no payment\)/i }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: MESSAGE })))
  })
})
