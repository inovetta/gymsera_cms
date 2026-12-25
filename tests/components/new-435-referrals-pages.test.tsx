/**
 * NEW-435 (gymsera_be docs/changes/NEW-435.md): the referral pages. Nothing here ran against a server:
 * every call answers with the contract's shapes. The CMS counts nothing and prices nothing; the
 * numbers on screen are the ones the mocked server sent.
 */
import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within, cleanup } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import PartnersPage from '@/app/(dashboard)/gym/referrals/page'
import PartnerPage from '@/app/(dashboard)/gym/referrals/partners/[id]/page'
import ProgrammePage from '@/app/(dashboard)/gym/referrals/programme/page'
import ReportPage from '@/app/(dashboard)/gym/referrals/report/page'
import { referralsApi, type ReferralPartner } from '@/lib/api/referrals'
import { plansApi } from '@/lib/api/plans'
import { organizationsApi } from '@/lib/api/organizations'
import { meApi, type MyContext } from '@/lib/api/me'
import { REFERRAL_ERROR_COPY, REFERRAL_FORBIDDEN, REFERRAL_NOT_FOUND, knownReferralError, referralErrorMessage, validReason } from '@/lib/referrals/errors'
import { resolveNotificationPath } from '@/lib/notifications/links'
import { ok } from '../fixtures/team'
import { frontDeskContext, ownerContext, withPermissions } from '../fixtures/context'

const toast = vi.hoisted(() => vi.fn())
const navState = vi.hoisted(() => ({ pathname: '/gym/referrals' }))
vi.mock('next/navigation', () => ({ useParams: () => ({ id: 'pa1' }), usePathname: () => navState.pathname, useRouter: () => ({ push: vi.fn() }) }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/layout/header', () => ({ Header: () => <div /> }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/hooks/use-auth', () => ({ useAuth: () => ({ user: { id: 'me', role: 'MEMBER' }, isPlatformAdmin: false, isGymHost: false }) }))

const apiError = (status: number, code: string, message = 'raw server text') => ({ response: { status, data: { code, message } } })
const counts = { totalLimit: 10, yearlyLimit: 4, totalUsed: 3, yearlyUsed: 2, totalRemaining: 7, yearlyRemaining: 2 }
const partner = (over: Partial<ReferralPartner> = {}): ReferralPartner => ({
  id: 'pa1', memberId: 'm1', userId: 'm1', displayName: 'Sara K.', status: 'ACTIVE', discountOverride: null,
  totalLimit: 10, yearlyLimit: 4, validUntil: null, notes: null, createdAt: '2026-12-01T00:00:00Z', counts, ...over,
})

const FEE = withPermissions(frontDeskContext, ['referrals.view'])
const MANAGER = withPermissions(frontDeskContext, ['referrals.view', 'referrals.manage'])

const mount = (node: React.ReactElement, context: MyContext = ownerContext) => {
  vi.spyOn(meApi, 'getContext').mockResolvedValue(ok(context) as never)
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      {node}
    </QueryClientProvider>
  )
}

beforeEach(() => {
  vi.spyOn(organizationsApi, 'getMine').mockResolvedValue(ok({ organization: { status: 'ACTIVE' } }) as never)
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); toast.mockClear() })

describe('NEW-435: error copy', () => {
  it('has plain words for every referral code, keyed on the code and not the server sentence', () => {
    for (const code of ['referral_programme_disabled', 'referral_partner_inactive', 'referral_limit_reached', 'referral_invitation_unavailable', 'referral_member_ineligible', 'referral_option_ineligible', 'referral_reason_required', 'referral_limit_below_usage']) {
      expect(knownReferralError(apiError(409, code, 'developer sentence'))).toBe(REFERRAL_ERROR_COPY[code])
      expect(REFERRAL_ERROR_COPY[code]).not.toMatch(/referral_|developer sentence/)
    }
    expect(referralErrorMessage(apiError(409, 'referral_limit_below_usage'), 'x')).toMatch(/lower than the invitations already used/)
  })

  it('does not say whether an email has an account when an invitation is unavailable', () => {
    expect(REFERRAL_ERROR_COPY.referral_invitation_unavailable).not.toMatch(/account|exist|registered|verified/i)
  })

  it('maps 404 to not found, 403 to a permission sentence, and leaves stale_quote to the pricing copy', () => {
    expect(referralErrorMessage(apiError(404, 'not_found'), 'x')).toBe(REFERRAL_NOT_FOUND)
    expect(referralErrorMessage({ response: { status: 403, data: {} } }, 'x')).toBe(REFERRAL_FORBIDDEN)
    expect(knownReferralError(apiError(409, 'stale_quote'))).toBeNull()
  })

  it('accepts a reason only when it is 10 to 500 characters once trimmed', () => {
    expect(validReason('too short')).toBe(false)
    expect(validReason('   ten chars!   ')).toBe(true)
    expect(validReason('x'.repeat(501))).toBe(false)
  })

  it('opens the partner from a partner notification', () => {
    expect(resolveNotificationPath('/host/referrals/partners/abc-1')).toBe('/gym/referrals/partners/abc-1')
  })
})

describe('NEW-435: partners list', () => {
  const page = (n: number, next: string | null) => ({ ...ok({ partners: [partner({ id: `pa${n}`, displayName: `Partner ${n}` })], nextCursor: next }) })

  it('shows the server counts as "invitations used", never counts itself, and pages by cursor', async () => {
    const list = vi.spyOn(referralsApi, 'listPartners').mockImplementation(async (p) => (p?.cursor ? page(2, null) : page(1, 'cur-2')) as never)
    mount(<PartnersPage />)
    const row = await screen.findByTestId('partner-row-pa1')
    expect(within(row).getByText('3 of 10')).toBeInTheDocument()
    expect(within(row).getByText('2 of 4')).toBeInTheDocument()
    expect(screen.getByText(/Each invitation, even one still waiting, counts toward/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    expect(await screen.findByTestId('partner-row-pa2')).toBeInTheDocument()
    expect(list).toHaveBeenLastCalledWith({ cursor: 'cur-2', limit: 20 })
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument()
  })

  it('sends the chosen status and branch filters', async () => {
    const list = vi.spyOn(referralsApi, 'listPartners').mockResolvedValue(page(1, null) as never)
    mount(<PartnersPage />, withPermissions(ownerContext, []))
    await screen.findByTestId('partner-row-pa1')
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'SUSPENDED' } })
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ status: 'SUSPENDED', limit: 20 }))
  })

  it('view only: no Add partner button; manage: the button is there', async () => {
    vi.spyOn(referralsApi, 'listPartners').mockResolvedValue(page(1, null) as never)
    mount(<PartnersPage />, FEE)
    await screen.findByTestId('partner-row-pa1')
    expect(screen.queryByRole('button', { name: /Add partner/ })).not.toBeInTheDocument()
    cleanup()
    mount(<PartnersPage />, MANAGER)
    expect(await screen.findByRole('button', { name: /Add partner/ })).toBeInTheDocument()
  })

  it('without referrals.view it shows no access and makes no referral call', async () => {
    const list = vi.spyOn(referralsApi, 'listPartners').mockResolvedValue(page(1, null) as never)
    mount(<PartnersPage />, frontDeskContext)
    expect(await screen.findByTestId('no-access')).toBeInTheDocument()
    expect(list).not.toHaveBeenCalled()
  })

  it('adds a partner by picking one existing member: sends memberId only', async () => {
    vi.spyOn(referralsApi, 'listPartners').mockResolvedValue(page(1, null) as never)
    vi.spyOn(organizationsApi, 'getMembers').mockResolvedValue(ok({ members: [{ id: 'm9', fullName: 'Ali Raza', email: 'ali@example.test', status: 'ACTIVE' }] }) as never)
    const create = vi.spyOn(referralsApi, 'createPartner').mockResolvedValue(ok({ partner: partner(), counts }) as never)
    mount(<PartnersPage />)
    fireEvent.click(await screen.findByRole('button', { name: /Add partner/ }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('Find the member'), { target: { value: 'ali' } })
    fireEvent.click(await within(dialog).findByRole('option', { name: /Ali Raza/ }))
    fireEvent.change(within(dialog).getByLabelText('Total invitations allowed'), { target: { value: '5' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add partner' }))
    await waitFor(() => expect(create).toHaveBeenCalled())
    const body = create.mock.calls[0][0]
    expect(body).toMatchObject({ memberId: 'm9', branchId: null, totalLimit: 5, yearlyLimit: null })
    expect(body).not.toHaveProperty('userId')
  })

  it('cannot add a partner until exactly one member or user is chosen', async () => {
    vi.spyOn(referralsApi, 'listPartners').mockResolvedValue(page(1, null) as never)
    mount(<PartnersPage />)
    fireEvent.click(await screen.findByRole('button', { name: /Add partner/ }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('button', { name: 'Add partner' })).toBeDisabled()
  })

  it('adds a user found by email as userId only', async () => {
    vi.spyOn(referralsApi, 'listPartners').mockResolvedValue(page(1, null) as never)
    vi.spyOn(organizationsApi, 'searchMember').mockResolvedValue(ok({ user: { id: 'u7', fullName: 'Hina Q', email: 'hina@example.test' } }) as never)
    const create = vi.spyOn(referralsApi, 'createPartner').mockResolvedValue(ok({ partner: partner(), counts }) as never)
    mount(<PartnersPage />)
    fireEvent.click(await screen.findByRole('button', { name: /Add partner/ }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByLabelText('A user, found by email'))
    fireEvent.change(within(dialog).getByLabelText("User's email"), { target: { value: 'hina@example.test' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Find' }))
    await within(dialog).findByTestId('partner-chosen')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add partner' }))
    await waitFor(() => expect(create).toHaveBeenCalled())
    expect(create.mock.calls[0][0]).toMatchObject({ userId: 'u7' })
    expect(create.mock.calls[0][0]).not.toHaveProperty('memberId')
  })
})

describe('NEW-435: partner detail', () => {
  const detail = (over: Record<string, unknown> = {}, invitations: unknown[] = [], next: string | null = null) =>
    ok({ partner: partner(), counts, invitations, nextCursor: next, ...over })
  const inv = (id: string, status: string) => ({ id, status, createdAt: '2026-12-02T00:00:00Z', expiresAt: '2026-12-16T00:00:00Z' })

  it('shows the counts as invitations used and the statuses, with no invited contact anywhere', async () => {
    vi.spyOn(referralsApi, 'getPartner').mockResolvedValue(detail({}, [inv('i1', 'PENDING'), inv('i2', 'CONFIRMED')]) as never)
    const { container } = mount(<PartnerPage />)
    expect(await screen.findByTestId('count-total')).toHaveTextContent('3 of 10 · 7 left')
    expect(screen.getByTestId('count-yearly')).toHaveTextContent('2 of 4 · 2 left')
    expect(within(screen.getByTestId('invitation-i1')).getByText('Invited')).toBeInTheDocument()
    expect(within(screen.getByTestId('invitation-i2')).getByText('Joined')).toBeInTheDocument()
    expect(container.textContent).toMatch(/Pending invitations count toward the limits/)
    expect(container.textContent).not.toMatch(/@/)
  })

  it('offers Cancel on a PENDING invitation only, and only to someone who can manage', async () => {
    vi.spyOn(referralsApi, 'getPartner').mockResolvedValue(detail({}, [inv('i1', 'PENDING'), inv('i2', 'RESERVED'), inv('i3', 'CONFIRMED'), inv('i4', 'EXPIRED')]) as never)
    const cancel = vi.spyOn(referralsApi, 'cancelInvitation').mockResolvedValue(ok({ id: 'i1', status: 'CANCELLED', counts }) as never)
    mount(<PartnerPage />, MANAGER)
    await screen.findByTestId('invitation-i1')
    expect(screen.getAllByRole('button', { name: 'Cancel' })).toHaveLength(1)
    expect(within(screen.getByTestId('invitation-i1')).getByRole('button', { name: 'Cancel' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(cancel).toHaveBeenCalledWith('i1'))
    cleanup()
    mount(<PartnerPage />, FEE)
    await screen.findByTestId('invitation-i1')
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Suspend' })).not.toBeInTheDocument()
    expect(screen.queryByTestId('invite-form')).not.toBeInTheDocument()
  })

  it('the invitation form is email only: no phone field, sends {contact:{email}}, never shows the address back', async () => {
    vi.spyOn(referralsApi, 'getPartner').mockResolvedValue(detail() as never)
    const invite = vi.spyOn(referralsApi, 'invite').mockResolvedValue(ok({ invitation: { id: 'i9', status: 'PENDING', createdAt: '', expiresAt: '' }, counts }) as never)
    const { container } = mount(<PartnerPage />, MANAGER)
    const form = await screen.findByTestId('invite-form')
    expect(within(form).queryByLabelText(/phone|mobile|otp|sms/i)).not.toBeInTheDocument()
    expect(form.querySelectorAll('input')).toHaveLength(1)
    const send = within(form).getByRole('button', { name: 'Send invitation' })
    expect(send).toBeDisabled()
    fireEvent.change(within(form).getByLabelText('Invite a friend by email'), { target: { value: 'friend@example.test' } })
    fireEvent.click(send)
    await waitFor(() => expect(invite).toHaveBeenCalledWith('pa1', 'friend@example.test', undefined))
    expect(await screen.findByTestId('invite-sent')).toBeInTheDocument()
    expect(container.textContent).not.toContain('friend@example.test')
    expect((within(form).getByLabelText('Invite a friend by email') as HTMLInputElement).value).toBe('')
  })

  it('an invitation refused at the limit is explained in plain words', async () => {
    vi.spyOn(referralsApi, 'getPartner').mockResolvedValue(detail() as never)
    vi.spyOn(referralsApi, 'invite').mockRejectedValue(apiError(409, 'referral_limit_reached'))
    mount(<PartnerPage />, MANAGER)
    const form = await screen.findByTestId('invite-form')
    fireEvent.change(within(form).getByLabelText('Invite a friend by email'), { target: { value: 'friend@example.test' } })
    fireEvent.click(within(form).getByRole('button', { name: 'Send invitation' }))
    expect(await screen.findByTestId('invite-error')).toHaveTextContent(REFERRAL_ERROR_COPY.referral_limit_reached)
  })

  it('Suspend needs a reason of 10 to 500 characters, then shows what the server cancelled and released', async () => {
    vi.spyOn(referralsApi, 'getPartner').mockResolvedValue(detail() as never)
    const transition = vi.spyOn(referralsApi, 'transition').mockResolvedValue(ok({ partner: partner({ status: 'SUSPENDED' }), counts, cancelledPendingCount: 2, releasedReservedCount: 1 }) as never)
    mount(<PartnerPage />, MANAGER)
    fireEvent.click(await screen.findByRole('button', { name: 'Suspend' }))
    const dialog = await screen.findByRole('dialog')
    const confirm = within(dialog).getByRole('button', { name: 'Suspend partner' })
    fireEvent.change(within(dialog).getByLabelText('Reason *'), { target: { value: 'too short' } })
    expect(confirm).toBeDisabled()
    fireEvent.change(within(dialog).getByLabelText('Reason *'), { target: { value: '  Left the gym last week  ' } })
    expect(confirm).toBeEnabled()
    fireEvent.click(confirm)
    await waitFor(() => expect(transition).toHaveBeenCalledWith('pa1', 'suspend', 'Left the gym last week'))
    expect(await screen.findByTestId('cancelled-pending')).toHaveTextContent('2')
    expect(screen.getByTestId('released-reserved')).toHaveTextContent('1')
  })

  it('End partnership uses the end route', async () => {
    vi.spyOn(referralsApi, 'getPartner').mockResolvedValue(detail() as never)
    const transition = vi.spyOn(referralsApi, 'transition').mockResolvedValue(ok({ partner: partner({ status: 'ENDED' }), counts, cancelledPendingCount: 0, releasedReservedCount: 0 }) as never)
    mount(<PartnerPage />, MANAGER)
    fireEvent.click(await screen.findByRole('button', { name: 'End partnership' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('Reason *'), { target: { value: 'Partnership finished by owner' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'End partnership' }))
    await waitFor(() => expect(transition).toHaveBeenCalledWith('pa1', 'end', 'Partnership finished by owner'))
  })

  it('edits override, limits, valid-until and notes; a limit below usage is explained', async () => {
    vi.spyOn(referralsApi, 'getPartner').mockResolvedValue(detail() as never)
    const update = vi.spyOn(referralsApi, 'updatePartner').mockRejectedValueOnce(apiError(409, 'referral_limit_below_usage')).mockResolvedValue(ok({ partner: partner(), counts }) as never)
    mount(<PartnerPage />, MANAGER)
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByLabelText(/different discount/))
    fireEvent.change(within(dialog).getByLabelText('Percent off *'), { target: { value: '15' } })
    fireEvent.change(within(dialog).getByLabelText('Total invitations allowed'), { target: { value: '2' } })
    fireEvent.change(within(dialog).getByLabelText('Valid until'), { target: { value: '2027-03-31' } })
    fireEvent.change(within(dialog).getByLabelText('Private notes'), { target: { value: 'Gym friend' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }))
    expect(await within(dialog).findByTestId('partner-form-error')).toHaveTextContent(/lower than the invitations already used/)
    expect(update).toHaveBeenCalledWith('pa1', { totalLimit: 2, yearlyLimit: 4, validUntil: '2027-03-31', notes: 'Gym friend', discountOverride: { type: 'PERCENT', value: 15 } })
  })

  it('a partner the server calls not found (out of scope) says so plainly', async () => {
    vi.spyOn(referralsApi, 'getPartner').mockRejectedValue(apiError(404, 'not_found'))
    mount(<PartnerPage />, MANAGER)
    expect(await screen.findByText(REFERRAL_NOT_FOUND)).toBeInTheDocument()
  })
})

describe('NEW-435: programme', () => {
  const programme = (over: Record<string, unknown> = {}) => ({
    id: 'pr1', businessId: 'g1', branchId: null, enabled: true, defaultDiscount: { type: 'PERCENT', value: 10, maxDiscountAmount: 500 },
    totalLimit: 20, yearlyLimit: 5, invitationValidityDays: 14, eligiblePricingOptionIds: ['o1'], ...over,
  })
  const plan = { id: 'pl1', name: 'Premium', status: 'ACTIVE', branchId: 'branch-1', pricingOptions: [
    { id: 'o1', status: 'ACTIVE', membershipType: 'INDIVIDUAL', durationUnit: 'MONTH', durationValue: 1, price: '4000', displayName: 'Monthly' },
    { id: 'o2', status: 'ACTIVE', membershipType: 'FAMILY', durationUnit: 'MONTH', durationValue: 1, price: '7000', displayName: 'Family' },
  ] }
  let get: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    get = vi.spyOn(referralsApi, 'getProgramme').mockResolvedValue(ok({ programme: programme(), effectiveSource: 'BUSINESS' }) as never)
    vi.spyOn(plansApi, 'getHostPlans').mockResolvedValue(ok({ plans: [plan] }) as never)
  })

  it('shows the server effectiveSource, lists only individual options, and saves the business-wide programme with branchId null', async () => {
    const put = vi.spyOn(referralsApi, 'putProgramme').mockResolvedValue(ok({ programme: programme(), effectiveSource: 'BUSINESS' }) as never)
    mount(<ProgrammePage />)
    expect(await screen.findByTestId('effective-source')).toHaveTextContent('business-wide programme')
    expect(screen.getByLabelText('Premium · Monthly')).toBeChecked()
    expect(screen.queryByLabelText(/Family/)).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Percent off *'), { target: { value: '12.5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save programme' }))
    await waitFor(() => expect(put).toHaveBeenCalled())
    expect(put.mock.calls[0][0]).toEqual({
      branchId: null, enabled: true, defaultDiscount: { type: 'PERCENT', value: 12.5, maxDiscountAmount: 500 },
      totalLimit: 20, yearlyLimit: 5, invitationValidityDays: 14, eligiblePricingOptionIds: ['o1'],
    })
  })

  it('a branch showing the business-wide programme says saving gives it its own, and saves with that branchId', async () => {
    get.mockImplementation(async (b?: string | null) => ok(b ? { programme: programme(), effectiveSource: 'BUSINESS' } : { programme: programme(), effectiveSource: 'BUSINESS' }) as never)
    const put = vi.spyOn(referralsApi, 'putProgramme').mockResolvedValue(ok({ programme: programme({ branchId: 'branch-1' }), effectiveSource: 'BRANCH' }) as never)
    mount(<ProgrammePage />)
    await screen.findByTestId('effective-source')
    fireEvent.change(screen.getByLabelText('Programme for'), { target: { value: 'branch-1' } })
    await waitFor(() => expect(get).toHaveBeenLastCalledWith('branch-1'))
    await waitFor(() => expect(screen.getByTestId('effective-source')).toHaveTextContent('Saving here gives this branch its own programme'))
    fireEvent.click(screen.getByRole('button', { name: 'Save programme' }))
    await waitFor(() => expect(put).toHaveBeenCalled())
    expect(put.mock.calls[0][0].branchId).toBe('branch-1')
  })

  it('no programme yet: says it is not set up, with an empty form that sends nulls for blank limits', async () => {
    get.mockResolvedValue(ok({ programme: null, effectiveSource: null }) as never)
    const put = vi.spyOn(referralsApi, 'putProgramme').mockResolvedValue(ok({ programme: programme(), effectiveSource: 'BUSINESS' }) as never)
    mount(<ProgrammePage />)
    expect(await screen.findByTestId('effective-source')).toHaveTextContent('not set up here yet')
    expect(screen.getByRole('button', { name: 'Save programme' })).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Percent off *'), { target: { value: '10' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save programme' }))
    await waitFor(() => expect(put).toHaveBeenCalled())
    expect(put.mock.calls[0][0]).toMatchObject({ totalLimit: null, yearlyLimit: null, invitationValidityDays: 14, eligiblePricingOptionIds: [], defaultDiscount: { maxDiscountAmount: null } })
  })

  it('referral_limit_below_usage is shown in plain words', async () => {
    vi.spyOn(referralsApi, 'putProgramme').mockRejectedValue(apiError(409, 'referral_limit_below_usage', 'limit_below_usage'))
    mount(<ProgrammePage />)
    await screen.findByTestId('effective-source')
    fireEvent.click(screen.getByRole('button', { name: 'Save programme' }))
    expect(await screen.findByTestId('programme-error')).toHaveTextContent(REFERRAL_ERROR_COPY.referral_limit_below_usage)
  })

  it('view only: shows the state and no form', async () => {
    mount(<ProgrammePage />, FEE)
    expect(await screen.findByTestId('programme-readonly')).toHaveTextContent('Referrals are on')
    expect(screen.queryByRole('button', { name: 'Save programme' })).not.toBeInTheDocument()
  })
})

describe('NEW-435: report', () => {
  const row = { partnerId: 'pa1', partnerName: 'Sara K.', status: 'ACTIVE', invitedCount: 5, reservedCount: 1, confirmedCount: 2, expiredCount: 1, releasedCount: 0, discountTotal: '1000.00', referredRevenue: '9000.00', currency: 'PKR' }

  it('shows the server rows and totals and sends only the chosen filters', async () => {
    vi.spyOn(referralsApi, 'listPartners').mockResolvedValue(ok({ partners: [partner()], nextCursor: null }) as never)
    const report = vi.spyOn(referralsApi, 'report').mockResolvedValue(ok({ rows: [row], totals: { invitedCount: 5, confirmedCount: 2, discountTotal: '1000.00', referredRevenue: '9000.00' } }) as never)
    mount(<ReportPage />)
    const r = await screen.findByTestId('report-row-pa1')
    expect(within(r).getByText('Sara K.')).toBeInTheDocument()
    expect(within(r).getByText(/9,000/)).toBeInTheDocument()
    expect(screen.getByTestId('report-totals')).toHaveTextContent('Total')
    expect(report).toHaveBeenLastCalledWith({})
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-01-01' } })
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-12-31' } })
    fireEvent.change(screen.getByLabelText('Invitation status'), { target: { value: 'CONFIRMED' } })
    await waitFor(() => expect(report).toHaveBeenLastCalledWith({ from: '2026-01-01', to: '2026-12-31', status: 'CONFIRMED' }))
    await waitFor(() => expect(screen.getByLabelText('Partner')).toHaveTextContent('Sara K.'))
    fireEvent.change(screen.getByLabelText('Partner'), { target: { value: 'pa1' } })
    await waitFor(() => expect(report).toHaveBeenLastCalledWith({ partnerId: 'pa1', from: '2026-01-01', to: '2026-12-31', status: 'CONFIRMED' }))
  })

  it('does not ask for a backwards date range', async () => {
    vi.spyOn(referralsApi, 'listPartners').mockResolvedValue(ok({ partners: [], nextCursor: null }) as never)
    const report = vi.spyOn(referralsApi, 'report').mockResolvedValue(ok({ rows: [], totals: {} }) as never)
    mount(<ReportPage />)
    await screen.findByText('No referrals in this view')
    report.mockClear()
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-31' } })
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-01-01' } })
    expect(await screen.findByText(/start date must be on or before/)).toBeInTheDocument()
    expect(report).not.toHaveBeenCalledWith(expect.objectContaining({ from: '2026-12-31', to: '2026-01-01' }))
  })

  it('a restricted manager only sees branches in their scope in the filter', async () => {
    vi.spyOn(referralsApi, 'listPartners').mockResolvedValue(ok({ partners: [], nextCursor: null }) as never)
    vi.spyOn(referralsApi, 'report').mockResolvedValue(ok({ rows: [], totals: {} }) as never)
    mount(<ReportPage />, FEE)
    await screen.findByText('No referrals in this view')
    // One in-scope branch: no branch filter at all.
    expect(screen.queryByLabelText('Branch')).not.toBeInTheDocument()
  })

  it('shows a not-found refusal in plain words', async () => {
    vi.spyOn(referralsApi, 'listPartners').mockResolvedValue(ok({ partners: [], nextCursor: null }) as never)
    vi.spyOn(referralsApi, 'report').mockRejectedValue(apiError(404, 'not_found'))
    mount(<ReportPage />)
    expect(await screen.findByText(REFERRAL_NOT_FOUND)).toBeInTheDocument()
  })
})
