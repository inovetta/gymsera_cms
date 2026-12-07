/**
 * NEW-423 hotfix (gymsera_be c0f5b82): collected money now arrives as `status: "PENDING"` with
 * `paymentStatus: "STAFF_COLLECTED"`, and only payments.verify may verify or reject.
 */
import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import PaymentsPage from '@/app/(dashboard)/gym/payments/page'
import MemberDetailPage from '@/app/(dashboard)/gym/members/[id]/page'
import { paymentsApi } from '@/lib/api/payments'
import { organizationsApi } from '@/lib/api/organizations'
import { usersApi } from '@/lib/api/users'
import { subscriptionsApi } from '@/lib/api/subscriptions'
import { attendanceApi } from '@/lib/api/attendance'
import { meApi, MyContext } from '@/lib/api/me'
import { paymentState } from '@/lib/payments/status'
import { ok } from '../fixtures/team'
import { frontDeskContext, withPermissions } from '../fixtures/context'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn(), replace: vi.fn() }), useParams: () => ({ id: 'u1' }) }))
vi.mock('@/components/layout/header', () => ({ Header: () => <div /> }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/use-auth', () => ({
  useAuth: () => ({ user: { id: 'me', role: 'MEMBER' }, isPlatformAdmin: false, isGymHost: false }),
}))
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver

// What the server sends for cash the front desk has taken.
const deskCash = (flags: { canVerify: boolean; canReject: boolean }) => ({
  id: 'pay-1', userId: 'u1', branchId: 'branch-1', paymentFor: 'MEMBERSHIP', amount: 3000, currency: 'PKR',
  method: 'CASH', status: 'PENDING', paymentStatus: 'STAFF_COLLECTED', collectedAt: '2026-12-05T10:00:00.000Z',
  createdAt: '2026-12-05T10:00:00.000Z', user: { fullName: 'Ali Raza' }, canRecordCollection: false, ...flags,
})
const forDesk = deskCash({ canVerify: false, canReject: false })

const mount = (page: React.ReactElement, context: MyContext) => {
  vi.spyOn(meApi, 'getContext').mockResolvedValue(ok(context) as never)
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{page}</QueryClientProvider>)
}

beforeEach(() => {
  vi.spyOn(organizationsApi, 'getMine').mockResolvedValue(ok({ organization: { status: 'ACTIVE' } }) as never)
  vi.spyOn(organizationsApi, 'getBranches').mockResolvedValue(ok({ branches: [{ id: 'branch-1', branchName: 'Uptown' }] }) as never)
})
afterEach(() => vi.restoreAllMocks())

describe('how collected money reads', () => {
  it('reads "Awaiting verification", not "Not collected"', () => {
    expect(paymentState(forDesk).label).toBe('Awaiting verification')
  })
  it('also for cash recorded before the hotfix, which has no paymentStatus change', () => {
    expect(paymentState({ status: 'PENDING', paymentStatus: 'PENDING', collectedAt: '2026-12-01T10:00:00.000Z' }).label)
      .toBe('Awaiting verification')
  })
  it('money not yet taken still reads "Not collected"', () => {
    expect(paymentState({ status: 'PENDING', paymentStatus: 'PENDING', collectedAt: null }).label).toBe('Not collected')
  })
})

describe('Payments page', () => {
  it('the "Awaiting verification" tab lists it, with its collection date', async () => {
    vi.spyOn(paymentsApi, 'getPayments').mockResolvedValue(ok({ payments: [forDesk] }) as never)
    mount(<PaymentsPage />, frontDeskContext)
    await screen.findByText('Ali Raza')
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Awaiting verification' }), { button: 0 })
    expect(await screen.findByText('Ali Raza')).toBeInTheDocument()
    expect(screen.getByText(/^Collected /)).toBeInTheDocument()
  })

  it('Reject follows payments.verify, the key the server now asks for', async () => {
    vi.spyOn(paymentsApi, 'getPayments').mockResolvedValue(ok({ payments: [deskCash({ canVerify: true, canReject: true })] }) as never)
    const verifyOnly = withPermissions(frontDeskContext, [])
    verifyOnly.organizations[0].branches[0].permissions = ['payments.view', 'payments.verify']
    mount(<PaymentsPage />, verifyOnly)
    await screen.findByText('Ali Raza')
    expect(await screen.findByTitle('Reject')).toBeInTheDocument()
  })
})

describe('Member detail', () => {
  const seed = (payment: Record<string, unknown>) => {
    vi.spyOn(usersApi, 'getUser').mockResolvedValue(ok({ user: { id: 'u1', fullName: 'Ali Raza', status: 'ACTIVE' } }) as never)
    vi.spyOn(subscriptionsApi, 'getStaffSubscriptions').mockResolvedValue(ok({ subscriptions: [
      { id: 's1', userId: 'u1', branchId: 'branch-1', status: 'PENDING', plan: { name: 'Monthly' }, latestPayment: payment },
    ] }) as never)
    vi.spyOn(paymentsApi, 'getPayments').mockResolvedValue(ok({ payments: [payment] }) as never)
    vi.spyOn(attendanceApi, 'getAttendance').mockResolvedValue(ok({ logs: [] }) as never)
  }

  it('offers the front desk no Verify or Reject, on either tab', async () => {
    seed(forDesk)
    mount(<MemberDetailPage />, frontDeskContext)
    expect(await screen.findByText('Awaiting verification')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^(verify|reject)$/i })).not.toBeInTheDocument()
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Payments' }), { button: 0 })
    expect(await screen.findByText('Awaiting verification')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^(verify|reject)$/i })).not.toBeInTheDocument()
  })

  it('offers both to someone who may verify', async () => {
    seed(deskCash({ canVerify: true, canReject: true }))
    mount(<MemberDetailPage />, withPermissions(frontDeskContext, ['payments.verify']))
    expect(await screen.findByRole('button', { name: 'Verify' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reject' })).toBeInTheDocument()
  })
})
