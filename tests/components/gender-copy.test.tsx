/**
 * ACCOUNT-GENDER copy: plan_audience_mismatch / profile_gender_required / gender_lookup_unavailable are
 * explained in plain words on every purchase path (quote, activate, collect, family), never as the
 * server's raw sentence or a bare "Failed"; the plan form explains audience; 5xx does not hide the 503 code.
 */
import React from 'react'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import MemberDetailPage from '@/app/(dashboard)/gym/members/[id]/page'
import { PlanFormPage } from '@/components/features/plans/plan-form-page'
import { StaffQuotePanel } from '@/components/features/pricing/staff-quote-panel'
import { RecordCollectionDialog } from '@/components/features/payments/record-collection-dialog'
import { AddMemberDialog } from '@/components/features/family/roster-dialogs'
import { familyApi, type FamilyMemberRow, type FamilySummary } from '@/lib/api/family'
import { plansApi } from '@/lib/api/plans'
import { organizationsApi } from '@/lib/api/organizations'
import { staffQuoteApi } from '@/lib/api/pricing'
import { paymentsApi } from '@/lib/api/payments'
import { subscriptionsApi } from '@/lib/api/subscriptions'
import { usersApi } from '@/lib/api/users'
import { attendanceApi } from '@/lib/api/attendance'
import { meApi } from '@/lib/api/me'
import { actionsApi } from '@/lib/pricing/approval-tier'
import { pricingErrorMessage, knownPricingError, ACCOUNT_GENDER_REQUIRED_COPY } from '@/lib/pricing/errors'
import { activateErrorMessage } from '@/lib/subscriptions/activate'
import { actionErrorMessage } from '@/lib/subscriptions/allowed-actions'
import { familyErrorMessage } from '@/lib/family/errors'
import { AUDIENCE_HINT } from '@/lib/pricing/audience'
import { ok } from '../fixtures/team'
import { frontDeskContext, withPermissions } from '../fixtures/context'

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver
vi.mock('next/navigation', () => ({ useParams: () => ({ id: 'u1' }), useRouter: () => ({ push: vi.fn(), back: vi.fn(), replace: vi.fn() }) }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/layout/header', () => ({ Header: () => <div /> }))
const { toast } = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/hooks/use-auth', () => ({ useAuth: () => ({ user: { id: 'me', role: 'MEMBER' }, isPlatformAdmin: false, isGymHost: false }) }))

const RAW = 'Developer sentence from the server'
const err = (status: number, code: string) => ({ response: { status, data: { code, message: RAW } } })
const LOOKUP = "We couldn't check this member's gender just now, so nothing was changed. Please try again in a moment."
const MISMATCH = "This member doesn't match who the plan is for. Pick a plan that suits them."
const wrap = (ui: React.ReactElement) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>{ui}</QueryClientProvider>)
afterEach(() => { cleanup(); vi.restoreAllMocks(); toast.mockClear() })

describe('eligibility error copy', () => {
  it('503 gender_lookup_unavailable is mapped everywhere, not swallowed by 5xx handling', () => {
    const e = err(503, 'gender_lookup_unavailable')
    expect(pricingErrorMessage(e, 'x')).toBe(LOOKUP)
    expect(knownPricingError(e)).toBe(LOOKUP)
    expect(activateErrorMessage(e)).toBe(LOOKUP)
    expect(actionErrorMessage(e)).toBe(LOOKUP)
    expect(familyErrorMessage(e, 'x')).toBe(LOOKUP)
    expect(familyErrorMessage(err(500, 'something_else'), 'fallback')).not.toBe(LOOKUP)
  })

  it('plan_audience_mismatch no longer suggests changing the plan audience, on every path', () => {
    const e = err(409, 'plan_audience_mismatch')
    for (const text of [pricingErrorMessage(e, 'x'), activateErrorMessage(e), actionErrorMessage(e), familyErrorMessage(e, 'x')]) {
      expect(text).toBe(MISMATCH)
      expect(text).not.toMatch(/audience/i)
      expect(text).not.toBe(RAW)
    }
  })

  it('profile_gender_required: default wording unless the API says the account holds the gender (exactly true)', () => {
    const e = err(409, 'profile_gender_required')
    expect(pricingErrorMessage(e, 'x')).toMatch(/gender isn't recorded\. Set the member's gender/)
    expect(pricingErrorMessage(e, 'x', { accountManaged: false })).toMatch(/gender isn't recorded/)
    expect(pricingErrorMessage(e, 'x', { accountManaged: undefined })).toMatch(/gender isn't recorded/)
    expect(pricingErrorMessage(e, 'x', { accountManaged: true })).toBe(ACCOUNT_GENDER_REQUIRED_COPY)
    expect(ACCOUNT_GENDER_REQUIRED_COPY).toBe("This plan is for one gender and this member's gender isn't set on their account. Ask them to add it in the app.")
  })

  it('an unrelated 503 still reads as a plain failure, not the gender copy', () => {
    expect(pricingErrorMessage(err(503, 'service_unavailable'), 'fallback')).not.toBe(LOOKUP)
  })
})

describe('503 on the screens', () => {
  it('quote: staff quote panel', async () => {
    vi.spyOn(staffQuoteApi, 'firstPayment').mockRejectedValue(err(503, 'gender_lookup_unavailable'))
    wrap(<StaffQuotePanel planId="p1" branchId="b1" memberId="u1" mayConcede={false} onChange={vi.fn()}
      options={[{ id: 'o1', durationValue: 1, durationUnit: 'MONTH', membershipType: 'INDIVIDUAL', price: '4000.00', status: 'ACTIVE', durationLabel: '1 month' }] as never} />)
    expect(await screen.findByTestId('quote-error')).toHaveTextContent(LOOKUP)
    expect(screen.getByTestId('quote-error')).not.toHaveTextContent(RAW)
  })

  it('quote: profile_gender_required for a linked member uses the account wording only when the flag is true', async () => {
    vi.spyOn(staffQuoteApi, 'firstPayment').mockRejectedValue(err(409, 'profile_gender_required'))
    const opts = [{ id: 'o1', durationValue: 1, durationUnit: 'MONTH', membershipType: 'INDIVIDUAL', price: '4000.00', status: 'ACTIVE', durationLabel: '1 month' }] as never
    wrap(<StaffQuotePanel planId="p1" branchId="b1" memberId="u1" accountManaged mayConcede={false} onChange={vi.fn()} options={opts} />)
    expect(await screen.findByTestId('quote-error')).toHaveTextContent(ACCOUNT_GENDER_REQUIRED_COPY)
    cleanup()
    wrap(<StaffQuotePanel planId="p1" branchId="b1" memberId="u1" mayConcede={false} onChange={vi.fn()} options={opts} />)
    expect(await screen.findByTestId('quote-error')).toHaveTextContent(/gender isn't recorded/)
  })

  it('activate: member page shows the plain copy, not the server sentence or "Failed"', async () => {
    const row = { id: 's1', userId: 'u1', branchId: 'branch-1', membershipPlanId: 'p1', status: 'PENDING', createdByRole: 'STAFF', startDate: '2026-12-02', endDate: '2027-01-01', autoRenew: false, user: { fullName: 'Ali Raza' }, plan: { name: 'Monthly' } }
    vi.spyOn(subscriptionsApi, 'getStaffSubscriptions').mockResolvedValue(ok({ subscriptions: [row] }) as never)
    vi.spyOn(subscriptionsApi, 'getStaffSubscription').mockResolvedValue(ok({ subscription: row, payments: [], invoice: null }) as never)
    vi.spyOn(usersApi, 'getUser').mockResolvedValue(ok({ user: { id: 'u1', fullName: 'Ali Raza', status: 'ACTIVE' } }) as never)
    vi.spyOn(paymentsApi, 'getPayments').mockResolvedValue(ok({ payments: [] }) as never)
    vi.spyOn(attendanceApi, 'getAttendance').mockResolvedValue(ok({ logs: [] }) as never)
    vi.spyOn(organizationsApi, 'getMine').mockResolvedValue(ok({ organization: { status: 'ACTIVE' } }) as never)
    vi.spyOn(meApi, 'getContext').mockResolvedValue(ok(withPermissions(frontDeskContext, ['payments.verify'])) as never)
    vi.spyOn(subscriptionsApi, 'activateSubscription').mockRejectedValue(err(503, 'gender_lookup_unavailable'))
    wrap(<MemberDetailPage />)
    fireEvent.click(await screen.findByRole('button', { name: 'Activate' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: LOOKUP })))
  })

  it('collect: record collection shows the plain copy', async () => {
    vi.spyOn(organizationsApi, 'getMine').mockResolvedValue(ok({ organization: { status: 'ACTIVE' } }) as never)
    vi.spyOn(meApi, 'getContext').mockResolvedValue(ok(frontDeskContext) as never)
    vi.spyOn(paymentsApi, 'paymentAction').mockRejectedValue(err(503, 'gender_lookup_unavailable'))
    wrap(<RecordCollectionDialog payment={{ id: 'pay-1', amount: 1000, method: 'BANK_TRANSFER', currency: 'PKR', branchId: 'branch-1' } as never} onClose={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Record collection' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(LOOKUP)
    expect(alert).not.toHaveTextContent(RAW)
  })

  it('family: add member shows the plain copy for both codes', async () => {
    const family: FamilySummary = { id: 'fam-1', state: 'ACTIVE', branchId: 'branch-1', planName: 'Family', primarySubscriptionId: 'sub-1' }
    const members: FamilyMemberRow[] = [{ familyMemberId: 'm1', slotNumber: 1, state: 'ACTIVE', displayName: 'Sara' }, { familyMemberId: 'm2', slotNumber: 2, state: 'ACCEPTED', displayName: 'Ali' }]
    vi.spyOn(actionsApi, 'available').mockResolvedValue(ok({ actions: [{ actionKey: 'subscriptions.create', tier: 'DIRECT' }] }) as never)
    const addQuote = vi.spyOn(familyApi, 'addQuote').mockRejectedValue(err(503, 'gender_lookup_unavailable'))
    wrap(<AddMemberDialog family={family} members={members} onClose={vi.fn()} onDone={vi.fn()} />)
    fireEvent.change(screen.getByLabelText(/Verified email/), { target: { value: 'ali@example.com' } })
    fireEvent.change(screen.getByLabelText(/Relationship/), { target: { value: 'CHILD' } })
    fireEvent.click(screen.getByRole('button', { name: 'Show price' }))
    await waitFor(() => expect(addQuote).toHaveBeenCalled())
    expect(await screen.findByRole('alert')).toHaveTextContent(LOOKUP)
    addQuote.mockRejectedValue(err(409, 'plan_audience_mismatch'))
    fireEvent.click(screen.getByRole('button', { name: 'Show price' }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(MISMATCH))
    expect(screen.getByRole('alert')).not.toHaveTextContent(RAW)
  })
})

describe('plan form audience hint', () => {
  it('explains Everyone, Women and Men plans and "prefer not to say"', async () => {
    vi.spyOn(plansApi, 'getHostPlans').mockResolvedValue(ok({ plans: [] }) as never)
    vi.spyOn(organizationsApi, 'getBranches').mockResolvedValue(ok({ branches: [] }) as never)
    wrap(<PlanFormPage />)
    const hint = await screen.findByTestId('audience-hint')
    expect(hint).toHaveTextContent("Everyone is open to all members. Women and Men plans need the member's gender; members who prefer not to say can only buy Everyone plans.")
    expect(AUDIENCE_HINT).toBe(hint.textContent)
  })
})
