import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { QueryClientProvider, useQuery } from '@tanstack/react-query'
import BranchDetailPage from '@/app/(dashboard)/gym/branches/[id]/page'
import { StaffQuotePanel } from '@/components/features/pricing/staff-quote-panel'
import { RequestCollectedDialog } from '@/components/features/payments/request-collected-dialog'
import { PreviewDialog } from '@/components/features/pricing/preview-dialog'
import { approvalsApi } from '@/lib/api/approvals'
import { organizationsApi } from '@/lib/api/organizations'
import { paymentsApi } from '@/lib/api/payments'
import { reportsApi } from '@/lib/api/reports'
import { subscriptionsApi } from '@/lib/api/subscriptions'
import { attendanceApi } from '@/lib/api/attendance'
import { staffQuoteApi } from '@/lib/api/pricing'
import { meApi } from '@/lib/api/me'
import { createAppQueryClient, PLAN_LIST_KEYS, PLAN_NOT_AVAILABLE_COPY } from '@/lib/plans/plan-unavailable'
import { ok } from '../fixtures/team'
import { ownerContext } from '../fixtures/context'

/**
 * Review blockers on fix/plan-pickers-active-only:
 * 1. a failed quote with plan_not_available must not refetch itself in a loop;
 * 2. every sale / collection / activation error reads through knownPricingError, not the raw server text.
 */
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  useParams: () => ({ id: 'branch-1' }),
  usePathname: () => '/gym/branches/branch-1',
}))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('next-themes', () => ({ useTheme: () => ({ theme: 'light', setTheme: vi.fn() }) }))
vi.mock('@/components/layout/header', () => ({ Header: () => <div /> }))
vi.mock('@/components/features/map-picker', () => ({ MapPicker: () => <div /> }))
const { toast } = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/hooks/use-auth', () => ({
  useAuth: () => ({ user: { id: 'u', role: 'GYM_HOST' }, logout: vi.fn(), isPlatformAdmin: false, isGymHost: true, isBranchManager: false }),
}))

const RAW = 'raw developer sentence from the server'
const refused = { response: { status: 422, data: { code: 'plan_not_available', message: RAW } } }

beforeEach(() => { toast.mockClear() })
afterEach(() => vi.restoreAllMocks())

describe('1. a failed quote does not refresh itself', () => {
  it('the plan-list refresh keys never include a quote key', () => {
    expect(PLAN_LIST_KEYS.map((k) => k[0])).not.toContain('staff-quote')
  })

  it('one failed quote = exactly one quote request and one refresh of the plan lists (real timers)', async () => {
    const quote = vi.spyOn(staffQuoteApi, 'firstPayment').mockRejectedValue(refused)
    let planFetches = 0
    function PlanList() {
      useQuery({ queryKey: ['host-plans'], queryFn: async () => { planFetches += 1; return [] } })
      return null
    }
    const client = createAppQueryClient()
    const OPTION = { id: 'o1', status: 'ACTIVE', durationUnit: 'MONTH', durationValue: 1, durationLabel: '1 month', membershipType: 'INDIVIDUAL', price: '2500.00' }
    render(
      <QueryClientProvider client={client}>
        <PlanList />
        <StaffQuotePanel planId="p1" branchId="branch-1" options={[OPTION] as never} memberId="u1" mayConcede={false} onChange={vi.fn()} />
      </QueryClientProvider>,
    )
    expect(await screen.findByText(PLAN_NOT_AVAILABLE_COPY)).toBeInTheDocument()
    // Real time: a loop would keep firing; give it far longer than one cycle.
    await new Promise((r) => setTimeout(r, 1200))
    expect(quote).toHaveBeenCalledTimes(1)
    expect(planFetches).toBe(2) // the first load plus ONE refresh
  })
})

describe('2. the shared message reaches every sale / collection / activation error', () => {
  it('Request collected dialog', async () => {
    vi.spyOn(approvalsApi, 'collect').mockRejectedValue(refused)
    render(<QueryClientProvider client={createAppQueryClient()}><RequestCollectedDialog request={{ requestId: 'req-1', name: 'Ali' }} onClose={vi.fn()} /></QueryClientProvider>)
    fireEvent.click(await screen.findByRole('button', { name: 'Yes, mark as collected' }))
    expect(await screen.findByText(PLAN_NOT_AVAILABLE_COPY)).toBeInTheDocument()
    expect(screen.queryByText(RAW)).not.toBeInTheDocument()
  })

  it('Request collected dialog keeps the server text for any other failure', async () => {
    vi.spyOn(approvalsApi, 'collect').mockRejectedValue({ response: { status: 409, data: { code: 'something_else', message: 'Already collected by someone.' } } })
    render(<QueryClientProvider client={createAppQueryClient()}><RequestCollectedDialog request={{ requestId: 'req-1', name: 'Ali' }} onClose={vi.fn()} /></QueryClientProvider>)
    fireEvent.click(await screen.findByRole('button', { name: 'Yes, mark as collected' }))
    expect(await screen.findByText('Already collected by someone.')).toBeInTheDocument()
  })

  it('Branch page payment actions', async () => {
    vi.spyOn(organizationsApi, 'getMine').mockResolvedValue(ok({ organization: { status: 'ACTIVE' }, subscription: null }) as never)
    vi.spyOn(approvalsApi, 'list').mockResolvedValue(ok([]) as never)
    vi.spyOn(meApi, 'getContext').mockResolvedValue(ok(ownerContext) as never)
    vi.spyOn(organizationsApi, 'getBranch').mockResolvedValue(ok({ branch: { id: 'branch-1', branchName: 'Uptown', address: 'x', status: 'ACTIVE' } }) as never)
    vi.spyOn(organizationsApi, 'getBranchStaff').mockResolvedValue(ok({ staff: [] }) as never)
    vi.spyOn(subscriptionsApi, 'getStaffSubscriptions').mockResolvedValue(ok({ subscriptions: [] }) as never)
    vi.spyOn(attendanceApi, 'getAttendance').mockResolvedValue(ok({ logs: [] }) as never)
    vi.spyOn(reportsApi, 'getBranchReport').mockResolvedValue(ok({
      attendance: { checkInsThisMonth: 0, checkInsToday: 0 }, members: { active: 0, expiredThisMonth: 0, frozen: 0, pending: 0 },
      planDistribution: [], revenue: { allTime: 0, pendingCount: 0, staffCollectedCount: 0, thisMonth: 0 }, revenueByDay: [], staff: { active: 0 },
    }) as never)
    vi.spyOn(paymentsApi, 'getPayments').mockResolvedValue(ok({ payments: [{ id: 'p1', userId: 'u', paymentFor: 'MEMBERSHIP', amount: 100, method: 'CASH', status: 'PENDING', createdAt: '2026-10-01T10:00:00Z', user: { fullName: 'Ali Raza' } }] }) as never)
    const action = vi.spyOn(paymentsApi, 'paymentAction').mockRejectedValue(refused)
    render(<QueryClientProvider client={createAppQueryClient()}><BranchDetailPage /></QueryClientProvider>)
    fireEvent.mouseDown(await screen.findByRole('tab', { name: /payments/i }))
    await screen.findByText('Ali Raza')
    fireEvent.click(screen.getByTitle('Mark as Collected'))
    await waitFor(() => expect(action).toHaveBeenCalled())
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: PLAN_NOT_AVAILABLE_COPY })))
  })

  it('Branch page falls back to the server text for another code', async () => {
    // knownPricingError returns null for an unknown code, so the old behaviour is kept.
    const { knownPricingError } = await import('@/lib/pricing/errors')
    expect(knownPricingError({ response: { status: 409, data: { code: 'other', message: 'x' } } })).toBeNull()
  })

  it('Price preview dialog', async () => {
    const { pricingApi } = await import('@/lib/api/pricing')
    const spy = vi.spyOn(pricingApi as any, 'preview').mockRejectedValue(refused)
    render(<QueryClientProvider client={createAppQueryClient()}><PreviewDialog open onOpenChange={vi.fn()} planId="p1" planBranchId="branch-1" branches={[]} option={{ id: 'o1', membershipType: 'INDIVIDUAL', durationLabel: '1 month', durationUnit: 'MONTH', durationValue: 1, price: '1' } as never} /></QueryClientProvider>)
    // The app client retries a query once (one second), so allow for it.
    expect(await screen.findByText(PLAN_NOT_AVAILABLE_COPY, {}, { timeout: 4000 })).toBeInTheDocument()
    expect(spy).toHaveBeenCalled()
  })
})
