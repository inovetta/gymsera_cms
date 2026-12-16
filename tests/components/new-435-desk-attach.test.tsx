/**
 * NEW-435 desk attach (reception) and the Phase 2 follow-up: an Add Member that goes for approval
 * (REQUEST tier) still carries the quote fields. The CMS sends `referralPartnerId` + `referralReason`
 * together to POST /host/subscriptions/quote and shows the DISCOUNT line the server returns, as is.
 */
import React, { createContext, useContext } from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { cleanup, configure, render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import MembersPage from '@/app/(dashboard)/gym/members/page'
import { StaffQuotePanel } from '@/components/features/pricing/staff-quote-panel'
import { organizationsApi } from '@/lib/api/organizations'
import { plansApi } from '@/lib/api/plans'
import { subscriptionsApi } from '@/lib/api/subscriptions'
import { ledgerApi } from '@/lib/api/ledger'
import { approvalsApi } from '@/lib/api/approvals'
import { staffQuoteApi } from '@/lib/api/pricing'
import { referralsApi } from '@/lib/api/referrals'
import { meApi, type MyContext } from '@/lib/api/me'
import { REFERRAL_ERROR_COPY } from '@/lib/referrals/errors'
import { NOT_FOUND_COPY } from '@/lib/pricing/errors'
import { ok } from '../fixtures/team'
import { frontDeskContext, withPermissions } from '../fixtures/context'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn() }), useParams: () => ({ id: 'u1' }) }))
vi.mock('@/components/layout/header', () => ({ Header: () => <div /> }))
const { toast } = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/hooks/use-auth', () => ({ useAuth: () => ({ user: { id: 'me', role: 'MEMBER' }, isPlatformAdmin: false, isGymHost: false }) }))
// Radix Select does not open in jsdom: a native <select> with the same API.
vi.mock('@/components/ui/select', () => {
  const Ctx = createContext<{ value?: string; onValueChange?: (v: string) => void }>({})
  const Select = ({ value, onValueChange, children }: { value?: string; onValueChange?: (v: string) => void; children: React.ReactNode }) => (
    <Ctx.Provider value={{ value, onValueChange }}>{children}</Ctx.Provider>
  )
  const SelectTrigger = ({ children }: { children?: React.ReactNode }) => <span>{children}</span>
  const SelectValue = () => null
  const SelectContent = ({ children }: { children: React.ReactNode }) => {
    const { value, onValueChange } = useContext(Ctx)
    return (
      <select value={value ?? ''} onChange={(e) => onValueChange?.(e.target.value)}>
        <option value="" />
        {children}
      </select>
    )
  }
  const SelectItem = ({ value, children }: { value: string; children: React.ReactNode }) => <option value={value}>{children}</option>
  return { Select, SelectTrigger, SelectValue, SelectContent, SelectItem }
})
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver

// The Add Member form is heavy: allow the async queries a little longer than the 1s default when the machine is busy.
configure({ asyncUtilTimeout: 4000 })
const apiError = (status: number, code: string, message = 'raw server text') => ({ response: { status, data: { code, message } } })
const client = () => new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
const OPTIONS = [{ id: 'o1', status: 'ACTIVE', durationUnit: 'MONTH', durationValue: 1, durationLabel: '1 month', membershipType: 'INDIVIDUAL', price: '4000.00' }] as never[]
const QUOTE = { quoteId: 'q-1', expiresAt: '2027-01-10T10:10:00Z', currency: 'PKR', joiningFeeIncluded: true, taxLine: null, total: '3600.00', lines: [
  { type: 'MEMBERSHIP', description: '1 month', amount: '4000.00' },
  { type: 'DISCOUNT', description: 'Referral discount (referred by Sara K.)', amount: '-400.00', metadata: { eligibilityKind: 'REFERRAL' } },
], referral: { partnerId: 'pa1', partnerDisplayName: 'Sara K.', source: 'DESK' } }
const PARTNERS = { partners: [{ id: 'pa1', displayName: 'Sara K.', status: 'ACTIVE', counts: {} }, { id: 'pa2', status: 'ACTIVE', counts: {} }], nextCursor: null }
const REASON = 'Referred by Sara at the front desk'

beforeEach(() => { toast.mockClear() })
afterEach(() => { cleanup(); vi.restoreAllMocks() })

const panel = (props: Record<string, unknown> = {}, onChange = vi.fn()) => {
  render(
    <QueryClientProvider client={client()}>
      <StaffQuotePanel planId="p1" branchId="b1" options={OPTIONS} currency="PKR" memberId="u1" mayConcede={false} organizationId="tenant-1" onChange={onChange} {...props} />
    </QueryClientProvider>
  )
  return onChange
}

describe('NEW-435: desk referral in the quote panel', () => {
  it('is not offered without referrals.attach, and no referral fields are sent', async () => {
    const list = vi.spyOn(referralsApi, 'listPartners').mockResolvedValue(ok(PARTNERS) as never)
    const quote = vi.spyOn(staffQuoteApi, 'firstPayment').mockResolvedValue(ok({ ...QUOTE, lines: QUOTE.lines.slice(0, 1) }) as never)
    panel({ mayAttachReferral: false })
    await screen.findByTestId('charge-breakdown')
    expect(screen.queryByTestId('desk-referral')).not.toBeInTheDocument()
    expect(list).not.toHaveBeenCalled()
    expect(quote.mock.calls[0][0]).not.toHaveProperty('referralPartnerId')
    expect(quote.mock.calls[0][0]).not.toHaveProperty('referralReason')
  })

  it('needs a reason of 10 characters: the partner alone holds the price back, then both fields are sent together', async () => {
    const list = vi.spyOn(referralsApi, 'listPartners').mockResolvedValue(ok(PARTNERS) as never)
    const quote = vi.spyOn(staffQuoteApi, 'firstPayment').mockResolvedValue(ok(QUOTE) as never)
    const onChange = panel({ mayAttachReferral: true })
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith({ pricingOptionId: 'o1', membershipType: 'INDIVIDUAL', quoteId: 'q-1' }))
    expect(list).toHaveBeenCalledWith({ branchId: 'b1', status: 'ACTIVE', limit: 100 })
    quote.mockClear()

    await screen.findByRole('option', { name: 'Sara K.' })
    fireEvent.change(screen.getByLabelText('Referral partner'), { target: { value: 'pa1' } })
    // The reason is required: no price to confirm until it is there, and nothing is sent without it.
    expect(await screen.findByTestId('referral-pending')).toBeInTheDocument()
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith(null))
    fireEvent.change(screen.getByLabelText('Reason for the referral *'), { target: { value: 'too short' } })
    expect(quote).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText('Reason for the referral *'), { target: { value: `  ${REASON}  ` } })
    await waitFor(() => expect(quote).toHaveBeenCalledTimes(1))
    expect(quote.mock.calls[0][0]).toMatchObject({ memberId: 'u1', referralPartnerId: 'pa1', referralReason: REASON })
    // The discount line is the server's, shown as is.
    const box = await screen.findByTestId('charge-breakdown')
    expect(box).toHaveTextContent('Referral discount (referred by Sara K.)')
    expect(box).toHaveTextContent('-Rs 400')
    expect(box).toHaveTextContent('Rs 3,600')
    expect(onChange).toHaveBeenLastCalledWith({ pricingOptionId: 'o1', membershipType: 'INDIVIDUAL', quoteId: 'q-1' })
  })

  it('removing the partner goes back to the plain quote, which never carried either field', async () => {
    vi.spyOn(referralsApi, 'listPartners').mockResolvedValue(ok(PARTNERS) as never)
    const quote = vi.spyOn(staffQuoteApi, 'firstPayment').mockImplementation(async (b) =>
      ok('referralPartnerId' in b ? QUOTE : { ...QUOTE, quoteId: 'q-plain', lines: QUOTE.lines.slice(0, 1), total: '4000.00' }) as never)
    const onChange = panel({ mayAttachReferral: true })
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ quoteId: 'q-plain' })))
    await screen.findByRole('option', { name: 'Sara K.' })
    fireEvent.change(screen.getByLabelText('Referral partner'), { target: { value: 'pa1' } })
    fireEvent.change(await screen.findByLabelText('Reason for the referral *'), { target: { value: REASON } })
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ quoteId: 'q-1' })))
    fireEvent.change(screen.getByLabelText('Referral partner'), { target: { value: '' } })
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ quoteId: 'q-plain' })))
    expect(screen.queryByLabelText('Reason for the referral *')).not.toBeInTheDocument()
    const plain = quote.mock.calls.map(([b]) => b).filter((b) => !('referralPartnerId' in b))
    expect(plain.length).toBeGreaterThan(0)
    for (const b of plain) expect(b).not.toHaveProperty('referralReason')
    // Both fields always travel together.
    for (const [b] of quote.mock.calls) expect('referralPartnerId' in b).toBe('referralReason' in b)
  })

  it.each(['referral_partner_inactive', 'referral_limit_reached', 'referral_member_ineligible', 'referral_option_ineligible', 'referral_programme_disabled', 'referral_reason_required'])(
    'maps %s to plain words next to the referral fields and holds the quote back', async (code) => {
      vi.spyOn(referralsApi, 'listPartners').mockResolvedValue(ok(PARTNERS) as never)
      vi.spyOn(staffQuoteApi, 'firstPayment')
        .mockResolvedValueOnce(ok({ ...QUOTE, lines: QUOTE.lines.slice(0, 1) }) as never)
        .mockRejectedValue(apiError(code === 'referral_reason_required' ? 422 : 409, code, 'developer sentence'))
      const onChange = panel({ mayAttachReferral: true })
      await screen.findByRole('option', { name: 'Sara K.' })
      fireEvent.change(screen.getByLabelText('Referral partner'), { target: { value: 'pa1' } })
      fireEvent.change(await screen.findByLabelText('Reason for the referral *'), { target: { value: REASON } })
      expect(await screen.findByTestId('desk-referral-error')).toHaveTextContent(REFERRAL_ERROR_COPY[code])
      expect(screen.queryByTestId('quote-error')).not.toBeInTheDocument()
      expect(screen.getByTestId('desk-referral')).not.toHaveTextContent('developer sentence')
      await waitFor(() => expect(onChange).toHaveBeenLastCalledWith(null))
    })

  it('a partner outside the restricted staff member’s scope (404) is a normal not-found', async () => {
    vi.spyOn(referralsApi, 'listPartners').mockResolvedValue(ok(PARTNERS) as never)
    vi.spyOn(staffQuoteApi, 'firstPayment')
      .mockResolvedValueOnce(ok({ ...QUOTE, lines: QUOTE.lines.slice(0, 1) }) as never)
      .mockRejectedValue(apiError(404, 'not_found'))
    panel({ mayAttachReferral: true })
    await screen.findByRole('option', { name: 'Sara K.' })
    fireEvent.change(screen.getByLabelText('Referral partner'), { target: { value: 'pa1' } })
    fireEvent.change(await screen.findByLabelText('Reason for the referral *'), { target: { value: REASON } })
    expect(await screen.findByTestId('quote-error')).toHaveTextContent(NOT_FOUND_COPY)
  })

  it('if the partner list cannot be loaded, the member can still be added without a referral', async () => {
    vi.spyOn(referralsApi, 'listPartners').mockRejectedValue(apiError(403, 'permission_denied'))
    vi.spyOn(staffQuoteApi, 'firstPayment').mockResolvedValue(ok({ ...QUOTE, lines: QUOTE.lines.slice(0, 1) }) as never)
    const onChange = panel({ mayAttachReferral: true })
    expect(await screen.findByText(/partners could not be loaded/)).toBeInTheDocument()
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith({ pricingOptionId: 'o1', membershipType: 'INDIVIDUAL', quoteId: 'q-1' }))
  })
})

describe('NEW-435 and Phase 2 follow-up: Add Member', () => {
  const PLAN = { id: 'p1', name: 'Monthly', status: 'ACTIVE', currency: 'PKR', pricingOptions: OPTIONS }
  const mount = (context: MyContext) => {
    vi.spyOn(meApi, 'getContext').mockResolvedValue(ok(context) as never)
    vi.spyOn(organizationsApi, 'getMembers').mockResolvedValue(ok({ members: [{ id: 'u1', fullName: 'Ali Raza', email: 'ali@example.test', status: 'ACTIVE', membershipStatus: 'ACTIVE' }] }) as never)
    vi.spyOn(organizationsApi, 'getMemberGenderSummary').mockResolvedValue(null)
    vi.spyOn(organizationsApi, 'getBranches').mockResolvedValue(ok({ branches: [{ id: 'branch-1', branchName: 'Uptown', timezone: 'Asia/Karachi' }] }) as never)
    vi.spyOn(organizationsApi, 'getMine').mockResolvedValue(ok({ organization: { status: 'ACTIVE' } }) as never)
    vi.spyOn(organizationsApi, 'searchMember').mockResolvedValue(ok({ user: null }) as never)
    vi.spyOn(plansApi, 'getHostPlans').mockResolvedValue(ok({ plans: [PLAN] }) as never)
    vi.spyOn(subscriptionsApi, 'previewSubscription').mockResolvedValue(ok({ price: 4000, joiningFee: 0, securityFee: 0, total: 4000 }) as never)
    vi.spyOn(ledgerApi, 'today').mockResolvedValue(ok({ businessDate: '2026-12-08', ledgerDay: { status: 'OPEN' } }) as never)
    vi.spyOn(referralsApi, 'listPartners').mockResolvedValue(ok(PARTNERS) as never)
    return render(<QueryClientProvider client={client()}><MembersPage /></QueryClientProvider>)
  }
  const select = (scope: HTMLElement, option: string) => within(scope).getByRole('option', { name: option }).closest('select') as HTMLSelectElement

  const fillForm = async () => {
    await screen.findByText('Ali Raza')
    fireEvent.click(screen.getByRole('button', { name: /Add Member/ }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByPlaceholderText('member@example.com'), { target: { value: 'new@example.test' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lookup' }))
    await within(dialog).findByText(/a new one will be created/)
    fireEvent.change(within(dialog).getByPlaceholderText('John Doe'), { target: { value: 'Hina Qureshi' } })
    await waitFor(() => expect(within(dialog).getByRole('option', { name: 'Monthly' })).toBeInTheDocument())
    fireEvent.change(select(dialog, 'Monthly'), { target: { value: 'p1' } })
    fireEvent.change(select(dialog, 'Uptown'), { target: { value: 'branch-1' } })
    return dialog
  }
  const FRONT_DESK = withPermissions(frontDeskContext, ['members.view', 'members.create', 'payments.record'])
  const ATTACHER = withPermissions(FRONT_DESK, ['referrals.attach'])

  it('shows the Referral partner picker only to staff who hold referrals.attach at the branch', async () => {
    vi.spyOn(staffQuoteApi, 'firstPayment').mockResolvedValue(ok({ ...QUOTE, lines: QUOTE.lines.slice(0, 1) }) as never)
    mount(FRONT_DESK)
    const dialog = await fillForm()
    await within(dialog).findByTestId('staff-quote-panel', undefined, { timeout: 3000 })
    expect(within(dialog).queryByTestId('desk-referral')).not.toBeInTheDocument()
    cleanup(); vi.restoreAllMocks()
    vi.spyOn(staffQuoteApi, 'firstPayment').mockResolvedValue(ok({ ...QUOTE, lines: QUOTE.lines.slice(0, 1) }) as never)
    mount(ATTACHER)
    const second = await fillForm()
    expect(await within(second).findByTestId('desk-referral', undefined, { timeout: 3000 })).toBeInTheDocument()
  })

  it('a desk referral is bound to the quote: enrolling sends the quote id, not the referral fields', async () => {
    const quote = vi.spyOn(staffQuoteApi, 'firstPayment').mockResolvedValue(ok(QUOTE) as never)
    const enroll = vi.spyOn(organizationsApi, 'enrollMember').mockResolvedValue(ok({ status: 'EXECUTED' }) as never)
    mount(ATTACHER)
    const dialog = await fillForm()
    await within(dialog).findByRole('option', { name: 'Sara K.' }, { timeout: 3000 })
    fireEvent.change(within(dialog).getByLabelText('Referral partner'), { target: { value: 'pa1' } })
    fireEvent.change(within(dialog).getByLabelText('Reason for the referral *'), { target: { value: REASON } })
    await waitFor(() => expect(quote.mock.calls.some(([b]) => b.referralPartnerId === 'pa1' && b.referralReason === REASON)).toBe(true))
    expect(await within(dialog).findByText(/Referral discount \(referred by Sara K\.\)/)).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: /Enroll Member/ }))
    await waitFor(() => expect(enroll).toHaveBeenCalled())
    const body = enroll.mock.calls[0][0]
    expect(body).toMatchObject({ planId: 'p1', branchId: 'branch-1', pricingOptionId: 'o1', membershipType: 'INDIVIDUAL', quoteId: 'q-1' })
    expect(body).not.toHaveProperty('referralPartnerId')
    expect(body).not.toHaveProperty('referralReason')
  })

  it('an Add Member that goes for approval (REQUEST tier) carries the quote fields and says it was sent for approval', async () => {
    vi.spyOn(staffQuoteApi, 'firstPayment').mockResolvedValue(ok({ ...QUOTE, lines: QUOTE.lines.slice(0, 1), total: '4000.00' }) as never)
    // The server decides the tier: a REQUEST-tier caller gets 202 with only an approval request.
    const enroll = vi.spyOn(organizationsApi, 'enrollMember').mockResolvedValue(ok({ status: 'PENDING', approvalRequestId: 'req-1' }) as never)
    const collect = vi.spyOn(approvalsApi, 'collect').mockResolvedValue(ok({}) as never)
    mount(FRONT_DESK)
    const dialog = await fillForm()
    await within(dialog).findByTestId('charge-breakdown', undefined, { timeout: 3000 })
    fireEvent.click(within(dialog).getByRole('button', { name: /Enroll Member/ }))
    await waitFor(() => expect(enroll).toHaveBeenCalledTimes(1))
    expect(enroll.mock.calls[0][0]).toMatchObject({
      planId: 'p1', branchId: 'branch-1', pricingOptionId: 'o1', membershipType: 'INDIVIDUAL', quoteId: 'q-1',
      fullName: 'Hina Qureshi', email: 'new@example.test',
    })
    expect(enroll.mock.calls[0][0]).not.toHaveProperty('price')
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Sent for approval' }))
    // Someone who may record payments is asked whether the money is already in hand.
    fireEvent.click(await screen.findByRole('button', { name: 'Yes, mark as collected' }))
    await waitFor(() => expect(collect).toHaveBeenCalledWith('req-1', 'CASH'))
  })

  it('a waiver on a quoted Add Member sent for approval carries its reason too', async () => {
    vi.spyOn(staffQuoteApi, 'firstPayment').mockResolvedValue(ok({ ...QUOTE, lines: QUOTE.lines.slice(0, 1), joiningFeeWaived: true }) as never)
    const enroll = vi.spyOn(organizationsApi, 'enrollMember').mockResolvedValue(ok({ status: 'PENDING', approvalRequestId: 'req-2' }) as never)
    mount(withPermissions(FRONT_DESK, ['payments.waive_joining_fee']))
    const dialog = await fillForm()
    fireEvent.click(await within(dialog).findByTestId('waive-button', undefined, { timeout: 3000 }))
    const waiver = await screen.findAllByRole('dialog')
    const reason = within(waiver[waiver.length - 1]).getByLabelText(/reason/i)
    fireEvent.change(reason, { target: { value: 'Opening week offer for friends' } })
    fireEvent.click(within(waiver[waiver.length - 1]).getByRole('button', { name: /apply|waive/i }))
    await waitFor(() => expect(within(dialog).getByTestId('waiver-summary')).toBeInTheDocument())
    await waitFor(() => expect(within(dialog).getByRole('button', { name: /Enroll Member/ })).toBeEnabled())
    fireEvent.click(within(dialog).getByRole('button', { name: /Enroll Member/ }))
    await waitFor(() => expect(enroll).toHaveBeenCalled())
    expect(enroll.mock.calls[0][0]).toMatchObject({ quoteId: 'q-1', pricingOptionId: 'o1', waiveJoiningFee: true, reason: 'Opening week offer for friends' })
  })
})
