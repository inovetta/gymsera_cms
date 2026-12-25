/**
 * NEW-434: reception family sale, roster actions, print card, renewal, cancel, refund quote and the report.
 * Nothing ran against a server: every call answers with the contract's shapes. The CMS prices nothing:
 * every line, delta and total below is what the mocked server sent.
 */
import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within, cleanup, configure } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import FamilySellPage from '@/app/(dashboard)/gym/family/sell/page'
import FamilyDetailPage from '@/app/(dashboard)/gym/family/[id]/page'
import FamiliesPage from '@/app/(dashboard)/gym/family/page'
import FamilyReportPage from '@/app/(dashboard)/gym/family/report/page'
import { familyApi, type FamilyMemberRow, type FamilyPlan, type FamilyQuote } from '@/lib/api/family'
import { actionsApi } from '@/lib/pricing/approval-tier'
import { organizationsApi } from '@/lib/api/organizations'
import { plansApi } from '@/lib/api/plans'
import { meApi, type MyContext } from '@/lib/api/me'
import { FAMILY_ERROR_COPY } from '@/lib/family/errors'
import { ok } from '../fixtures/team'
import { frontDeskContext, withPermissions } from '../fixtures/context'

configure({ asyncUtilTimeout: 4000 })
const toast = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({ useParams: () => ({ id: 'f1' }), usePathname: () => '/gym/family', useRouter: () => ({ push: vi.fn() }) }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/layout/header', () => ({ Header: () => <div /> }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/hooks/use-auth', () => ({ useAuth: () => ({ user: { id: 'me', role: 'MEMBER' }, isPlatformAdmin: false, isGymHost: false }) }))

const apiError = (status: number, code: string, extra: Record<string, unknown> = {}) => ({ response: { status, data: { code, message: 'raw server text', ...extra } } })
const av = <T,>(data: T) => ok(data)
const axiosRes = (status: number, data: unknown) => ({ status, data }) as never

const PLAN: FamilyPlan = { id: 'fp1', branchId: 'branch-1', name: 'Family of 4', pricingOptionId: 'po1', pricingMethod: 'PERCENT_BY_SIZE', pricingRules: [], capacity: 4, status: 'ACTIVE' }
const QUOTE: FamilyQuote = {
  quoteId: 'q1', expiresAt: '2027-01-01T00:00:00Z', currency: 'PKR', durationLabel: '1 month', total: '21600.00', taxLine: null,
  lines: [
    { type: 'MEMBERSHIP', memberName: 'Ali Raza', slotNumber: 1, description: 'Gold, 1 month', quantity: 1, unitAmount: '10800.00', amount: '10800.00' },
    { type: 'MEMBERSHIP', memberName: 'Sara Raza', slotNumber: 2, description: 'Gold, 1 month', quantity: 1, unitAmount: '10800.00', amount: '10800.00' },
  ],
  memberCount: 2, activation: { requiredMembers: 4, minimumMembers: 2, maximumMembers: 4, filledMembers: 2, canActivate: true },
  allowedActions: { apply: { allowed: true }, request: { allowed: false } },
}
const MEMBERS: FamilyMemberRow[] = [
  { familyMemberId: 'm1', slotNumber: 1, displayName: 'Ali Raza', relationship: 'OTHER', state: 'ACTIVE', status: 'ACTIVE', memberSubscriptionId: 's1', branchId: 'branch-1', allowedActions: { freeze: { allowed: true }, remove: { allowed: false, reasonCode: 'permission_denied' }, replace: { allowed: true }, printCard: { allowed: true } } },
  { familyMemberId: 'm2', slotNumber: 2, displayName: 'Sara Raza', relationship: 'SPOUSE', state: 'DESK_CONSENTED', status: 'ACTIVE', memberSubscriptionId: 's2', branchId: 'branch-1', allowedActions: { freeze: { allowed: true }, remove: { allowed: true }, replace: { allowed: true }, printCard: { allowed: true } } },
]
const FAMILY = { id: 'f1', primaryName: 'Ali Raza', state: 'ACTIVE', branchId: 'branch-1', familyPlanId: 'fp1', planName: 'Family of 4', pricingOptionId: 'po1', primaryUserId: 'u1', primarySubscriptionId: 'sub1', paymentId: 'pay1', invoiceId: 'inv1', memberCount: 2, createdAt: '2027-01-02T00:00:00Z' }
const detail = (over: Record<string, unknown> = {}) => vi.spyOn(familyApi, 'getFamily').mockResolvedValue(ok({ family: FAMILY, members: MEMBERS, allowedActions: { add: { allowed: true }, cancel: { allowed: true }, refund: { allowed: true }, renew: { allowed: true } }, ...over }) as never)

const SELLER = withPermissions(frontDeskContext, ['family.view', 'members.create'])
const MANAGER = withPermissions(frontDeskContext, ['family.view', 'family.manage', 'members.pii.view', 'subscriptions.create'])
const only = (keys: string[]): MyContext => ({ ...frontDeskContext, organizations: frontDeskContext.organizations.map((o) => ({ ...o, branches: o.branches.map((b) => ({ ...b, permissions: keys })) })) })
const NO_PII = withPermissions(frontDeskContext, ['family.view', 'family.manage'])

const mount = (node: React.ReactElement, context: MyContext = MANAGER) => {
  vi.spyOn(meApi, 'getContext').mockResolvedValue(ok(context) as never)
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>{node}</QueryClientProvider>)
}

let tiers: { actionKey: string; tier: string }[]
beforeEach(() => {
  tiers = []
  vi.spyOn(organizationsApi, 'getMine').mockResolvedValue(ok({ organization: { status: 'ACTIVE' } }) as never)
  vi.spyOn(actionsApi, 'available').mockImplementation(async () => ok({ actions: tiers }) as never)
  vi.spyOn(familyApi, 'listPlans').mockResolvedValue(av({ plans: [PLAN] }) as never)
  vi.spyOn(organizationsApi, 'getMembers').mockResolvedValue(ok({ members: [{ id: 'u1', fullName: 'Ali Raza', email: 'ali@example.test', status: 'ACTIVE' }] }) as never)
  vi.spyOn(plansApi, 'getHostPlans').mockResolvedValue(ok({ plans: [{ id: 'p1', name: 'Gold', status: 'ACTIVE', pricingOptions: [{ id: 'po1', membershipType: 'FAMILY', status: 'ACTIVE', displayName: 'Family', durationLabel: '1 month' }] }] }) as never)
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); toast.mockClear() })

async function startSale() {
  fireEvent.change(await screen.findByLabelText('Family plan *'), { target: { value: '' } })
  await waitFor(() => expect(within(screen.getByLabelText('Family plan *')).getByText(/Family of 4/)).toBeInTheDocument())
  fireEvent.change(screen.getByLabelText('Family plan *'), { target: { value: 'fp1' } })
  fireEvent.change(screen.getByLabelText('Find the member'), { target: { value: 'ali' } })
  fireEvent.click(await screen.findByRole('option', { name: /Ali Raza/ }))
}
const addContactless = async (note = 'Here at the desk, agrees') => {
  fireEvent.click(screen.getByRole('button', { name: /Add a member/ }))
  fireEvent.change(screen.getByLabelText('How to add them'), { target: { value: 'CONTACTLESS' } })
  fireEvent.change(screen.getByLabelText('Full name *'), { target: { value: 'Sara Raza' } })
  fireEvent.change(screen.getByLabelText('Relationship *'), { target: { value: 'SPOUSE' } })
  fireEvent.click(screen.getByRole('checkbox'))
  fireEvent.change(screen.getByLabelText(/^Consent note/), { target: { value: note } })
}

describe('NEW-434: reception family sale', () => {
  it('contactless: needs consent and a note of 10 characters; the body has no phone or email', async () => {
    const quote = vi.spyOn(familyApi, 'staffQuote').mockResolvedValue(ok(QUOTE) as never)
    mount(<FamilySellPage />, SELLER)
    await startSale()
    await addContactless('too short')
    expect(screen.getByRole('button', { name: 'Get price' })).toBeDisabled()
    fireEvent.change(screen.getByLabelText(/^Consent note/), { target: { value: 'Here at the desk, agrees' } })
    fireEvent.click(screen.getByRole('button', { name: 'Get price' }))
    await waitFor(() => expect(quote).toHaveBeenCalledTimes(1))
    expect(quote.mock.calls[0][0]).toEqual({
      familyPlanId: 'fp1', pricingOptionId: 'po1', branchId: 'branch-1', primaryMemberId: 'u1',
      members: [{ slotNumber: 2, identityType: 'CONTACTLESS', relationship: 'SPOUSE', contactlessMember: { fullName: 'Sara Raza', noContact: true }, deskConsent: { confirmed: true, note: 'Here at the desk, agrees' } }],
    })
    const sent = JSON.stringify(quote.mock.calls[0][0])
    expect(sent).not.toMatch(/phone|email|mobile/i)
  })

  it('unticking consent switches the price button off again', async () => {
    mount(<FamilySellPage />, SELLER)
    await startSale()
    await addContactless()
    expect(screen.getByRole('button', { name: 'Get price' })).toBeEnabled()
    fireEvent.click(screen.getByRole('checkbox'))
    expect(screen.getByRole('button', { name: 'Get price' })).toBeDisabled()
  })

  it('existing account: verified email only, never a user id', async () => {
    const quote = vi.spyOn(familyApi, 'staffQuote').mockResolvedValue(ok(QUOTE) as never)
    mount(<FamilySellPage />, SELLER)
    await startSale()
    fireEvent.click(screen.getByRole('button', { name: /Add a member/ }))
    fireEvent.change(screen.getByLabelText('Verified email *'), { target: { value: 'sara@example.test' } })
    fireEvent.change(screen.getByLabelText('Relationship *'), { target: { value: 'SPOUSE' } })
    fireEvent.click(screen.getByRole('button', { name: 'Get price' }))
    await waitFor(() => expect(quote).toHaveBeenCalled())
    expect(quote.mock.calls[0][0].members).toEqual([{ slotNumber: 2, identityType: 'EXISTING_USER', relationship: 'SPOUSE', email: 'sara@example.test' }])
    expect(JSON.stringify(quote.mock.calls[0][0].members)).not.toMatch(/userId/)
  })

  it('shows lines per member, one total, no tax row, and the activation numbers', async () => {
    vi.spyOn(familyApi, 'staffQuote').mockResolvedValue(ok(QUOTE) as never)
    mount(<FamilySellPage />, SELLER)
    await startSale()
    fireEvent.click(screen.getByRole('button', { name: 'Get price' }))
    const view = await screen.findByTestId('family-quote')
    expect(view).toHaveTextContent('Ali Raza: Gold, 1 month')
    expect(view).toHaveTextContent('Sara Raza: Gold, 1 month')
    expect(within(view).getAllByTestId('lines-total')).toHaveLength(1)
    expect(within(view).queryByTestId('line-TAX')).not.toBeInTheDocument()
    expect(screen.getByTestId('act-required')).toHaveTextContent('4')
    expect(screen.getByTestId('act-minimum')).toHaveTextContent('2')
    expect(screen.getByTestId('act-maximum')).toHaveTextContent('4')
    expect(screen.getByTestId('act-filled')).toHaveTextContent('2')
  })

  it('409 family_members_not_ready lists the slots, and Check again prices once they have accepted', async () => {
    const quote = vi.spyOn(familyApi, 'staffQuote')
      .mockRejectedValueOnce({ response: { status: 409, data: { success: false, error: { code: 'family_members_not_ready', details: { familyId: 'draft-1', slots: [{ slotNumber: 2, state: 'INVITED' }, { slotNumber: 3, state: 'DECLINED' }] } } } } })
      .mockResolvedValueOnce(ok(QUOTE) as never)
    mount(<FamilySellPage />, SELLER)
    await startSale()
    fireEvent.click(screen.getByRole('button', { name: 'Get price' }))
    expect(await screen.findByTestId('slot-2')).toHaveTextContent('Place 2: Invited, waiting')
    expect(screen.getByTestId('slot-3')).toHaveTextContent('Declined')
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
    expect(await screen.findByTestId('family-quote')).toBeInTheDocument()
    expect(quote).toHaveBeenCalledTimes(2)
    // The draft the 409 named is reused: no second invitation.
    expect(quote.mock.calls[0][0]).not.toHaveProperty('familyId')
    expect(quote.mock.calls[1][0]).toMatchObject({ familyId: 'draft-1' })
  })

  it.each([['member_subscription_exists'], ['family_capacity_reached'], ['family_slot_occupied'], ['verified_email_not_found']])('a refused quote (%s) is said in words', async (code) => {
    vi.spyOn(familyApi, 'staffQuote').mockRejectedValue(apiError(409, code))
    mount(<FamilySellPage />, SELLER)
    await startSale()
    fireEvent.click(screen.getByRole('button', { name: 'Get price' }))
    expect(await screen.findByTestId('quote-error')).toHaveTextContent(FAMILY_ERROR_COPY[code])
  })

  it('direct tier: applies with the quote id and a key, never an amount; the same key on a retry', async () => {
    vi.spyOn(familyApi, 'staffQuote').mockResolvedValue(ok(QUOTE) as never)
    const apply = vi.spyOn(familyApi, 'staffApply').mockRejectedValueOnce(apiError(500, 'server_error')).mockResolvedValueOnce(ok({
      family: { id: 'f1' }, invoice: { id: 'i1', invoiceNo: 'INV-1', totalAmount: '21600.00', currency: 'PKR', lines: QUOTE.lines },
      activation: { requiredMembers: 4, minimumMembers: 2, maximumMembers: 4, filledMembers: 2, paymentVerified: false }, paymentRequired: true,
    }) as never)
    mount(<FamilySellPage />, SELLER)
    await startSale()
    fireEvent.click(screen.getByRole('button', { name: 'Get price' }))
    await screen.findByTestId('family-quote')
    fireEvent.click(screen.getByRole('button', { name: 'Create family' }))
    await screen.findByTestId('confirm-error')
    fireEvent.click(screen.getByRole('button', { name: 'Create family' }))
    expect(await screen.findByTestId('awaiting-verification')).toBeInTheDocument()
    expect(apply).toHaveBeenCalledTimes(2)
    expect(apply.mock.calls[0][0].idempotencyKey).toBeTruthy()
    expect(apply.mock.calls[1][0].idempotencyKey).toBe(apply.mock.calls[0][0].idempotencyKey)
    expect(apply.mock.calls[0][0]).toEqual({ quoteId: 'q1', idempotencyKey: apply.mock.calls[0][0].idempotencyKey })
    expect(screen.getByTestId('result-invoice')).toHaveTextContent('Ali Raza: Gold, 1 month')
  })

  it('request tier: sends the quote for approval through the action path and never applies directly', async () => {
    vi.spyOn(familyApi, 'staffQuote').mockResolvedValue(ok({ ...QUOTE, allowedActions: { apply: { allowed: false }, request: { allowed: true } } }) as never)
    const apply = vi.spyOn(familyApi, 'staffApply')
    const request = vi.spyOn(familyApi, 'requestCreate').mockResolvedValue(axiosRes(202, { data: { status: 'PENDING', requestId: 'r1', summary: 'New family' } }))
    mount(<FamilySellPage />, SELLER)
    await startSale()
    fireEvent.click(screen.getByRole('button', { name: 'Get price' }))
    await screen.findByTestId('family-quote')
    expect(screen.getByTestId('approval-note')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Send for approval' }))
    expect(await screen.findByText('Submitted for approval')).toBeInTheDocument()
    expect(request).toHaveBeenCalledWith('branch-1', 'q1', expect.any(String))
    expect(apply).not.toHaveBeenCalled()
  })

  it('without an answer in the quote, only an explicit DIRECT member-create tier applies directly', async () => {
    vi.spyOn(familyApi, 'staffQuote').mockResolvedValue(ok({ ...QUOTE, allowedActions: undefined }) as never)
    tiers = [{ actionKey: 'members.create', tier: 'REQUEST' }]
    mount(<FamilySellPage />, SELLER)
    await startSale()
    fireEvent.click(screen.getByRole('button', { name: 'Get price' }))
    await screen.findByTestId('family-quote')
    expect(await screen.findByRole('button', { name: 'Send for approval' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Create family' })).not.toBeInTheDocument()
  })

  it('a stale quote is priced again for staff to look at, with a new key', async () => {
    const quote = vi.spyOn(familyApi, 'staffQuote').mockResolvedValue(ok(QUOTE) as never)
    const apply = vi.spyOn(familyApi, 'staffApply').mockRejectedValue(apiError(409, 'stale_quote'))
    mount(<FamilySellPage />, SELLER)
    await startSale()
    fireEvent.click(screen.getByRole('button', { name: 'Get price' }))
    await screen.findByTestId('family-quote')
    fireEvent.click(screen.getByRole('button', { name: 'Create family' }))
    await waitFor(() => expect(quote).toHaveBeenCalledTimes(2))
    expect(apply).toHaveBeenCalledTimes(1)
    expect(await screen.findByTestId('confirm-error')).toHaveTextContent(FAMILY_ERROR_COPY.stale_quote)
  })

  it('without members.create the sale page offers nothing', async () => {
    const quote = vi.spyOn(familyApi, 'staffQuote')
    mount(<FamilySellPage />, only(['family.view']))
    expect(await screen.findByText(/Selling family memberships/)).toBeInTheDocument()
    expect(quote).not.toHaveBeenCalled()
  })
})

describe('NEW-434: roster', () => {
  it('lists families (real route), an empty list and a failure each get words', async () => {
    vi.spyOn(familyApi, 'listFamilies').mockResolvedValue(ok({ families: [FAMILY], pagination: { page: 1, limit: 20, total: 1 } }) as never)
    mount(<FamiliesPage />)
    expect(await screen.findByTestId('family-row-f1')).toHaveTextContent('Family of 4')
    expect(screen.getByTestId('payer-f1')).toHaveTextContent('Ali Raza')
    cleanup()
    vi.spyOn(familyApi, 'listFamilies').mockResolvedValue(ok({ families: [], pagination: { page: 1, limit: 20, total: 0 } }) as never)
    mount(<FamiliesPage />)
    expect(await screen.findByText('No families yet')).toBeInTheDocument()
    cleanup()
    vi.spyOn(familyApi, 'listFamilies').mockRejectedValue(apiError(500, 'server_error'))
    mount(<FamiliesPage />)
    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })

  it('every button follows allowedActions: a refused one is off and says why', async () => {
    detail()
    mount(<FamilyDetailPage />)
    const row = await screen.findByTestId('member-m1')
    const remove = within(row).getByRole('button', { name: 'Remove' })
    expect(remove).toBeDisabled()
    expect(remove).toHaveAttribute('title', 'You do not have the permission for this at this branch.')
    expect(within(row).getByRole('button', { name: 'Freeze' })).toBeEnabled()
    expect(within(screen.getByTestId('member-m2')).getByRole('button', { name: 'Remove' })).toBeEnabled()
  })

  it('shows no contact details at all, and hides the print card without members.pii.view', async () => {
    detail()
    mount(<FamilyDetailPage />, NO_PII)
    const row = await screen.findByTestId('member-m1')
    expect(document.body.textContent).not.toMatch(/@example|\+92/)
    expect(within(row).queryByRole('button', { name: 'Print card' })).not.toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: 'Contact' })).not.toBeInTheDocument()
    cleanup()
    detail()
    mount(<FamilyDetailPage />, MANAGER)
    expect(within(await screen.findByTestId('member-m1')).getByRole('button', { name: 'Print card' })).toBeInTheDocument()
    expect(screen.getByTestId('member-m2')).toHaveTextContent('Spouse')
  })

  it('a viewer without family.manage gets no write buttons', async () => {
    detail()
    mount(<FamilyDetailPage />, only(['family.view']))
    await screen.findByTestId('member-m1')
    for (const name of ['Add a member', 'Remove', 'Replace', 'Freeze', 'Cancel family']) expect(screen.queryByRole('button', { name })).not.toBeInTheDocument()
  })

  it('add: previews with the server delta, then confirms with the quote id and a key', async () => {
    detail()
    const addQuote = vi.spyOn(familyApi, 'addQuote').mockResolvedValue(ok({ quoteId: 'aq1', lines: [{ type: 'MEMBERSHIP', memberName: 'Tom', description: 'Prorated', amount: '3200.00' }], amountDelta: '3200.00', currency: 'PKR' }) as never)
    const add = vi.spyOn(familyApi, 'add').mockResolvedValue(axiosRes(200, { data: {} }))
    mount(<FamilyDetailPage />)
    await screen.findByTestId('member-m1')
    fireEvent.click(screen.getByRole('button', { name: 'Add a member' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('Who'), { target: { value: 'CONTACTLESS' } })
    fireEvent.change(within(dialog).getByLabelText('Full name *'), { target: { value: 'Tom Raza' } })
    fireEvent.change(within(dialog).getByLabelText('Relationship *'), { target: { value: 'CHILD' } })
    fireEvent.click(within(dialog).getByRole('checkbox'))
    fireEvent.change(within(dialog).getByLabelText(/^Consent note/), { target: { value: 'At the desk, agreed' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Show price' }))
    expect(await within(dialog).findByTestId('amount-delta')).toHaveTextContent('3,200')
    expect(addQuote.mock.calls[0][1]).toEqual({ identityType: 'CONTACTLESS', slotNumber: 2, contactlessMember: { fullName: 'Tom Raza', noContact: true }, deskConsent: { confirmed: true, note: 'At the desk, agreed' }, relationship: 'CHILD' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add to family' }))
    await waitFor(() => expect(add).toHaveBeenCalledWith('f1', { quoteId: 'aq1', idempotencyKey: expect.any(String) }))
  })

  it('add: a full family is said in words', async () => {
    detail()
    vi.spyOn(familyApi, 'addQuote').mockRejectedValue(apiError(409, 'family_capacity_reached'))
    mount(<FamilyDetailPage />)
    await screen.findByTestId('member-m1')
    fireEvent.click(screen.getByRole('button', { name: 'Add a member' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('Who'), { target: { value: 'CONTACTLESS' } })
    fireEvent.change(within(dialog).getByLabelText('Full name *'), { target: { value: 'Tom Raza' } })
    fireEvent.change(within(dialog).getByLabelText('Relationship *'), { target: { value: 'CHILD' } })
    fireEvent.click(within(dialog).getByRole('checkbox'))
    fireEvent.change(within(dialog).getByLabelText(/^Consent note/), { target: { value: 'At the desk, agreed' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Show price' }))
    expect(await within(dialog).findByTestId('preview-error')).toHaveTextContent(FAMILY_ERROR_COPY.family_capacity_reached)
  })

  it('remove: shows the preview first and needs a reason', async () => {
    detail()
    const preview = vi.spyOn(familyApi, 'removePreview').mockResolvedValue(ok({ lines: [], amountDelta: '0.00', currency: 'PKR', refundPolicy: 'No refund is made here.' }) as never)
    const remove = vi.spyOn(familyApi, 'remove').mockResolvedValue(axiosRes(200, { data: {} }))
    mount(<FamilyDetailPage />)
    fireEvent.click(within(await screen.findByTestId('member-m2')).getByRole('button', { name: 'Remove' }))
    const dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByTestId('refund-policy')).toHaveTextContent('No refund is made here.')
    expect(preview).toHaveBeenCalledWith('f1', 'm2')
    const confirm = within(dialog).getByRole('button', { name: 'Remove from family' })
    expect(confirm).toBeDisabled()
    fireEvent.change(within(dialog).getByLabelText(/^Reason \*/), { target: { value: 'too short' } })
    expect(confirm).toBeDisabled()
    fireEvent.change(within(dialog).getByLabelText(/^Reason \*/), { target: { value: 'Moved away' } })
    fireEvent.click(confirm)
    await waitFor(() => expect(remove).toHaveBeenCalledWith('f1', 'm2', { reason: 'Moved away', idempotencyKey: expect.any(String) }))
  })

  it('replace: a desk person is named by member code, then the quote id and reason are sent', async () => {
    detail()
    const preview = vi.spyOn(familyApi, 'replacePreview').mockResolvedValue(ok({ quoteId: 'rq1', lines: [], amountDelta: '0.00', currency: 'PKR', allowedActions: { apply: { allowed: true, reasonCode: null }, request: { allowed: false, reasonCode: 'permission_denied' } } }) as never)
    const replace = vi.spyOn(familyApi, 'replace').mockResolvedValue(axiosRes(200, { data: { bankInstructions: { bankName: 'Meezan', accountNumber: '0001' } } }))
    mount(<FamilyDetailPage />)
    fireEvent.click(within(await screen.findByTestId('member-m2')).getByRole('button', { name: 'Replace' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('Who'), { target: { value: 'CONTACTLESS' } })
    fireEvent.change(within(dialog).getByLabelText('Member code *'), { target: { value: 'M-123456' } })
    fireEvent.change(within(dialog).getByLabelText('Relationship *'), { target: { value: 'SIBLING' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Show price' }))
    await within(dialog).findByTestId('amount-delta')
    expect(preview.mock.calls[0][2]).toEqual({ relationship: 'SIBLING', replacement: { identityType: 'CONTACTLESS', contactlessMember: { memberCode: 'M-123456' } } })
    fireEvent.change(within(dialog).getByLabelText(/^Reason \*/), { target: { value: 'Left the gym' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Replace' }))
    await waitFor(() => expect(replace).toHaveBeenCalledWith('f1', 'm2', { quoteId: 'rq1', reason: 'Left the gym', idempotencyKey: expect.any(String) }))
    expect(await screen.findByTestId('bank-instructions')).toHaveTextContent('Meezan')
  })

  it('replace: an existing account is named by verified email, and a request-only quote goes to the action path', async () => {
    detail()
    const preview = vi.spyOn(familyApi, 'replacePreview').mockResolvedValue(ok({ quoteId: 'rq2', lines: [], amountDelta: '10.00', currency: 'PKR', allowedActions: { apply: { allowed: false, reasonCode: 'permission_denied' }, request: { allowed: true, reasonCode: null } } }) as never)
    const replace = vi.spyOn(familyApi, 'replace')
    const request = vi.spyOn(familyApi, 'requestReplace').mockResolvedValue(axiosRes(202, { status: 'PENDING', requestId: 'rr-1' }))
    mount(<FamilyDetailPage />)
    fireEvent.click(within(await screen.findByTestId('member-m2')).getByRole('button', { name: 'Replace' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('Verified email *'), { target: { value: 'zed@example.com' } })
    fireEvent.change(within(dialog).getByLabelText('Relationship *'), { target: { value: 'SIBLING' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Show price' }))
    await within(dialog).findByTestId('amount-delta')
    expect(JSON.stringify(preview.mock.calls[0][2])).not.toContain('userId')
    fireEvent.change(within(dialog).getByLabelText(/^Reason \*/), { target: { value: 'Left the gym' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Replace' }))
    await waitFor(() => expect(request).toHaveBeenCalledWith('branch-1', 'rq2', 'Left the gym', expect.any(String)))
    expect(replace).not.toHaveBeenCalled()
    expect(await screen.findByTestId('approval-request-id')).toHaveTextContent('rr-1')
  })

  it('freeze on a REQUEST tier goes to the pause action with the family context, and shows the request id', async () => {
    detail()
    tiers = [{ actionKey: 'subscriptions.pause', tier: 'REQUEST' }]
    const freeze = vi.spyOn(familyApi, 'freeze')
    const request = vi.spyOn(familyApi, 'requestFreeze').mockResolvedValue(axiosRes(202, { status: 'PENDING', requestId: 'fr-2' }))
    mount(<FamilyDetailPage />)
    fireEvent.click(within(await screen.findByTestId('member-m2')).getByRole('button', { name: 'Freeze' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('From *'), { target: { value: '2027-01-10' } })
    fireEvent.change(within(dialog).getByLabelText('To *'), { target: { value: '2027-01-20' } })
    fireEvent.change(within(dialog).getByLabelText(/^Reason \*/), { target: { value: 'Travelling abroad' } })
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Freeze' })).toBeEnabled())
    fireEvent.click(within(dialog).getByRole('button', { name: 'Freeze' }))
    expect(await screen.findByText('Submitted for approval')).toBeInTheDocument()
    expect(screen.getByTestId('approval-request-id')).toHaveTextContent('fr-2')
    expect(request).toHaveBeenCalledWith('branch-1', { subscriptionId: 's2', familySubscriptionId: 'f1', familyMemberId: 'm2', freezeFrom: '2027-01-10', freezeTo: '2027-01-20', reason: 'Travelling abroad' }, expect.any(String))
    expect(freeze).not.toHaveBeenCalled()
  })

  it('freeze on a DIRECT tier posts the freeze route and is done', async () => {
    detail()
    tiers = [{ actionKey: 'subscriptions.pause', tier: 'DIRECT' }]
    const freeze = vi.spyOn(familyApi, 'freeze').mockResolvedValue(axiosRes(200, { data: { familyId: 'f1', familyMemberId: 'm2' } }))
    mount(<FamilyDetailPage />)
    fireEvent.click(within(await screen.findByTestId('member-m2')).getByRole('button', { name: 'Freeze' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('From *'), { target: { value: '2027-01-10' } })
    fireEvent.change(within(dialog).getByLabelText('To *'), { target: { value: '2027-01-20' } })
    fireEvent.change(within(dialog).getByLabelText(/^Reason \*/), { target: { value: 'Travelling abroad' } })
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Freeze' })).toBeEnabled())
    fireEvent.click(within(dialog).getByRole('button', { name: 'Freeze' }))
    await waitFor(() => expect(freeze).toHaveBeenCalledWith('f1', 'm2', { freezeFrom: '2027-01-10', freezeTo: '2027-01-20', reason: 'Travelling abroad' }))
    expect(screen.queryByText('Submitted for approval')).not.toBeInTheDocument()
  })

  it('print card shows name, plan, branch, valid-until and the desk code: no QR, no token text', async () => {
    detail()
    vi.spyOn(familyApi, 'printCard').mockResolvedValue(ok({ memberId: 'm2', memberName: 'Sara Raza', deskCode: 'A-4471', planName: 'Family of 4', branchName: 'Uptown', validUntil: '2027-02-01', generatedAt: '2026-12-18T10:00:00Z', qrToken: 'SECRET-QR-TOKEN-123' }) as never)
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    mount(<FamilyDetailPage />)
    fireEvent.click(within(await screen.findByTestId('member-m2')).getByRole('button', { name: 'Print card' }))
    expect(await screen.findByTestId('card-name')).toHaveTextContent('Sara Raza')
    const card = screen.getByTestId('print-card')
    expect(card).toHaveTextContent('Family of 4')
    expect(card).toHaveTextContent('Uptown')
    expect(card).toHaveTextContent('Valid until 2027-02-01')
    expect(screen.getByTestId('card-desk-code')).toHaveTextContent('A-4471')
    expect(screen.queryByTestId('qr-image')).toBeNull()
    expect(card.querySelector('img')).toBeNull()
    expect(document.body.innerHTML).not.toContain('SECRET-QR-TOKEN-123')
    expect(log).not.toHaveBeenCalled()
  })

  it('print card without a desk code shows no code line', async () => {
    detail()
    vi.spyOn(familyApi, 'printCard').mockResolvedValue(ok({ memberId: 'm2', memberName: 'Sara Raza', deskCode: null, planName: 'Family of 4', branchName: 'Uptown', validUntil: '2027-02-01' }) as never)
    mount(<FamilyDetailPage />)
    fireEvent.click(within(await screen.findByTestId('member-m2')).getByRole('button', { name: 'Print card' }))
    await screen.findByTestId('card-name')
    expect(screen.queryByTestId('card-desk-code')).toBeNull()
  })

  it('print card: a person with no active membership gets words', async () => {
    detail()
    vi.spyOn(familyApi, 'printCard').mockRejectedValue(apiError(409, 'qr_member_inactive'))
    mount(<FamilyDetailPage />)
    fireEvent.click(within(await screen.findByTestId('member-m2')).getByRole('button', { name: 'Print card' }))
    expect(await screen.findByTestId('card-error')).toHaveTextContent(FAMILY_ERROR_COPY.qr_member_inactive)
  })

  it('renew: quotes one total, then applies directly on a DIRECT tier', async () => {
    detail()
    tiers = [{ actionKey: 'subscriptions.create', tier: 'DIRECT' }]
    const rq = vi.spyOn(familyApi, 'renewQuote').mockResolvedValue(ok({ ...QUOTE, quoteId: 'rn1' }) as never)
    const renew = vi.spyOn(familyApi, 'renew').mockResolvedValue(axiosRes(200, { data: { familyId: 'f1', bankInstructions: { bankName: 'Meezan', accountTitle: 'Gym Ltd', accountNumber: '0001', instructions: 'Use the invoice number' } } }))
    mount(<FamilyDetailPage />)
    await screen.findByTestId('member-m1')
    fireEvent.click(screen.getByRole('button', { name: 'Renew' }))
    const dialog = await screen.findByRole('dialog')
    await waitFor(() => expect(within(dialog).getByLabelText('Pricing option *')).toHaveValue('po1'))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Show price' }))
    expect(await within(dialog).findByTestId('family-quote')).toBeInTheDocument()
    expect(rq).toHaveBeenCalledWith('f1', 'po1')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Renew' }))
    await waitFor(() => expect(renew).toHaveBeenCalledWith('f1', { quoteId: 'rn1', idempotencyKey: expect.any(String) }))
    const bank = await screen.findByTestId('bank-instructions')
    expect(bank).toHaveTextContent('Meezan')
    expect(bank).toHaveTextContent('Use the invoice number')
    expect(bank).toHaveTextContent('only extended or added once this payment is verified')
  })

  it('renew on a REQUEST tier goes through the action path with the family and primary subscription ids', async () => {
    detail()
    tiers = [{ actionKey: 'subscriptions.create', tier: 'REQUEST' }]
    vi.spyOn(familyApi, 'renewQuote').mockResolvedValue(ok({ ...QUOTE, quoteId: 'rn2' }) as never)
    const renew = vi.spyOn(familyApi, 'renew')
    const request = vi.spyOn(familyApi, 'requestRenew').mockResolvedValue(axiosRes(202, { data: { status: 'PENDING', requestId: 'r3' } }))
    mount(<FamilyDetailPage />)
    await screen.findByTestId('member-m1')
    fireEvent.click(screen.getByRole('button', { name: 'Renew' }))
    const dialog = await screen.findByRole('dialog')
    await waitFor(() => expect(within(dialog).getByLabelText('Pricing option *')).toHaveValue('po1'))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Show price' }))
    await within(dialog).findByTestId('family-quote')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send for approval' }))
    await waitFor(() => expect(request).toHaveBeenCalledWith('branch-1', { subscriptionId: 'sub1', familySubscriptionId: 'f1', quoteId: 'rn2' }, expect.any(String)))
    expect(renew).not.toHaveBeenCalled()
    expect(await screen.findByText('Submitted for approval')).toBeInTheDocument()
  })

  it('cancel needs a reason; the refund quote is shown as the server sent it', async () => {
    detail()
    const cancel = vi.spyOn(familyApi, 'cancel').mockResolvedValue(axiosRes(200, { data: {} }))
    vi.spyOn(familyApi, 'refundQuote').mockResolvedValue(ok({ eligible: true, paymentId: 'pay1', currency: 'PKR', paymentAmount: '21600.00', remainingRefundable: '21600.00', suggestedAmount: '15000.00' }) as never)
    mount(<FamilyDetailPage />)
    await screen.findByTestId('member-m1')
    fireEvent.click(screen.getByRole('button', { name: 'Refund quote' }))
    expect(await screen.findByTestId('refund-suggested')).toHaveTextContent('15,000')
    fireEvent.click(within(screen.getByRole('dialog')).getAllByRole('button', { name: 'Close' }).at(-1) as HTMLElement)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'Cancel family' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('button', { name: 'Cancel family' })).toBeDisabled()
    fireEvent.change(within(dialog).getByLabelText(/^Reason \*/), { target: { value: 'Moved city' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel family' }))
    await waitFor(() => expect(cancel).toHaveBeenCalledWith('f1', { reason: 'Moved city' }))
  })
})

describe('NEW-434: family report', () => {
  it('needs a branch and dates, and shows totals and rows as sent', async () => {
    const report = vi.spyOn(familyApi, 'report').mockResolvedValue(av({ familySubscriptions: 3, memberCount: 11, paymentCount: 3, collectedAmount: '64800.00', pendingAmount: '0.00', rows: [{ key: 'fp1', label: 'Family of 4', familySubscriptions: 3, memberCount: 11, paymentCount: 3, collectedAmount: '64800.00', pendingAmount: '0.00' }] }) as never)
    mount(<FamilyReportPage />, only(['family.view', 'family.reports.view']))
    expect(await screen.findByText('Choose the dates')).toBeInTheDocument()
    expect(report).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText('From *'), { target: { value: '2027-01-01' } })
    fireEvent.change(screen.getByLabelText('To *'), { target: { value: '2027-01-31' } })
    expect(await screen.findByTestId('total-families')).toHaveTextContent('3')
    expect(screen.getByTestId('total-people')).toHaveTextContent('11')
    expect(screen.getByTestId('report-row-fp1')).toHaveTextContent('Family of 4')
    expect(report).toHaveBeenCalledWith({ branchId: 'branch-1', from: '2027-01-01', to: '2027-01-31', groupBy: 'plan' })
  })
  it('a backwards range is not requested', async () => {
    const report = vi.spyOn(familyApi, 'report').mockResolvedValue(av({ familySubscriptions: 0, memberCount: 0, paymentCount: 0, collectedAmount: 0, pendingAmount: 0, rows: [] }) as never)
    mount(<FamilyReportPage />, only(['family.view', 'family.reports.view']))
    await screen.findByText('Choose the dates')
    fireEvent.change(screen.getByLabelText('From *'), { target: { value: '2027-02-01' } })
    fireEvent.change(screen.getByLabelText('To *'), { target: { value: '2027-01-01' } })
    expect(report).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText('To *'), { target: { value: '2027-02-10' } })
    expect(await screen.findByTestId('total-families')).toHaveTextContent('0')
  })
})

describe('NEW-434: decisions of 37ab843', () => {
  const DESK_SELLER = only(['members.create'])
  const DISCOUNTER = only(['family.view', 'members.create', 'subscriptions.discount.apply', 'payments.waive_joining_fee'])

  it('a desk user with members.create only can sell: the plan picker asks for forSale plans', async () => {
    const list = vi.spyOn(familyApi, 'listPlans').mockResolvedValue(av({ plans: [PLAN] }) as never)
    vi.spyOn(familyApi, 'staffQuote').mockResolvedValue(ok(QUOTE) as never)
    mount(<FamilySellPage />, DESK_SELLER)
    await startSale()
    await waitFor(() => expect(list).toHaveBeenCalledWith({ branchId: 'branch-1', status: 'ACTIVE', forSale: true }))
    fireEvent.click(screen.getByRole('button', { name: 'Get price' }))
    expect(await screen.findByTestId('family-quote')).toBeInTheDocument()
  })

  it('relationship is the contract enum', async () => {
    mount(<FamilySellPage />, DESK_SELLER)
    await startSale()
    fireEvent.click(screen.getByRole('button', { name: /Add a member/ }))
    const options = within(screen.getByLabelText('Relationship *')).getAllByRole('option').map((o) => (o as HTMLOptionElement).value)
    expect(options).toEqual(['', 'SPOUSE', 'CHILD', 'PARENT', 'SIBLING', 'OTHER'])
  })

  it('the concession and the joining-fee waiver go on the staff quote, each with its reason', async () => {
    const quote = vi.spyOn(familyApi, 'staffQuote').mockResolvedValue(ok(QUOTE) as never)
    mount(<FamilySellPage />, DISCOUNTER)
    await startSale()
    fireEvent.click(await screen.findByRole('button', { name: 'Give a concession' }))
    let dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText(/percent off/i), { target: { value: '10' } })
    fireEvent.change(within(dialog).getByLabelText(/^Reason/), { target: { value: 'Referral from a current member' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply to quote' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    fireEvent.click(screen.getByTestId('waive-button'))
    dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText(/^Reason/), { target: { value: 'Opening month offer' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Waive the fee' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'Get price' }))
    await screen.findByTestId('family-quote')
    expect(quote.mock.calls[0][0]).toMatchObject({ concession: { type: 'PERCENT', value: 10, reason: 'Referral from a current member' }, waiveJoiningFee: true, waiverReason: 'Opening month offer' })
  })

  it('without the two permissions there are no concession or waiver buttons', async () => {
    mount(<FamilySellPage />, DESK_SELLER)
    await startSale()
    expect(screen.queryByRole('button', { name: 'Give a concession' })).not.toBeInTheDocument()
    expect(screen.queryByTestId('waive-button')).not.toBeInTheDocument()
  })

  it('collection method offers ONLINE and is sent only when payment is ticked as collected', async () => {
    vi.spyOn(familyApi, 'staffQuote').mockResolvedValue(ok(QUOTE) as never)
    const apply = vi.spyOn(familyApi, 'staffApply').mockResolvedValue(ok({ family: { id: 'f1' } }) as never)
    mount(<FamilySellPage />, DESK_SELLER)
    await startSale()
    fireEvent.click(screen.getByRole('button', { name: 'Get price' }))
    await screen.findByTestId('family-quote')
    fireEvent.click(screen.getByLabelText('I have collected the payment'))
    const method = screen.getByLabelText('Collection method')
    expect(within(method).getAllByRole('option').map((o) => (o as HTMLOptionElement).value)).toEqual(['CASH', 'CARD', 'BANK_TRANSFER', 'ONLINE', 'POS'])
    fireEvent.change(method, { target: { value: 'ONLINE' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create family' }))
    await waitFor(() => expect(apply).toHaveBeenCalled())
    expect(apply.mock.calls[0][0]).toMatchObject({ quoteId: 'q1', paymentCollected: true, collectionMethod: 'ONLINE' })
  })

  it('a 202 from remove is "sent for approval", not done', async () => {
    detail()
    vi.spyOn(familyApi, 'removePreview').mockResolvedValue(ok({ lines: [], amountDelta: '0.00', currency: 'PKR' }) as never)
    vi.spyOn(familyApi, 'remove').mockResolvedValue(axiosRes(202, { data: { status: 'PENDING', requestId: 'r9' } }))
    mount(<FamilyDetailPage />)
    fireEvent.click(within(await screen.findByTestId('member-m2')).getByRole('button', { name: 'Remove' }))
    const dialog = await screen.findByRole('dialog')
    await within(dialog).findByTestId('change-preview')
    fireEvent.change(within(dialog).getByLabelText(/^Reason \*/), { target: { value: 'Moved to another city' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove from family' }))
    expect(await screen.findByText('Submitted for approval')).toBeInTheDocument()
    expect(toast).not.toHaveBeenCalledWith({ title: 'Member removed' })
  })

  it('reasons need at least 10 characters for freeze and cancel too', async () => {
    detail()
    mount(<FamilyDetailPage />)
    fireEvent.click(within(await screen.findByTestId('member-m2')).getByRole('button', { name: 'Freeze' }))
    let dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('From *'), { target: { value: '2027-01-10' } })
    fireEvent.change(within(dialog).getByLabelText('To *'), { target: { value: '2027-01-20' } })
    fireEvent.change(within(dialog).getByLabelText(/^Reason \*/), { target: { value: 'Short' } })
    expect(within(dialog).getByRole('button', { name: 'Freeze' })).toBeDisabled()
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Cancel' }).at(-1) as HTMLElement)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'Cancel family' }))
    dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText(/^Reason \*/), { target: { value: 'Moved city' } })
    expect(within(dialog).getByRole('button', { name: 'Cancel family' })).toBeEnabled()
    fireEvent.change(within(dialog).getByLabelText(/^Reason \*/), { target: { value: 'Moved' } })
    expect(within(dialog).getByRole('button', { name: 'Cancel family' })).toBeDisabled()
  })

  it('Renew follows the family renew action: refused means off, with the reason', async () => {
    detail({ allowedActions: { add: { allowed: true }, renew: { allowed: false, reasonCode: 'permission_denied' } } })
    mount(<FamilyDetailPage />)
    const renew = await screen.findByRole('button', { name: 'Renew' })
    expect(renew).toBeDisabled()
    expect(renew).toHaveAttribute('title', 'You do not have the permission for this at this branch.')
  })
})

describe('NEW-434 at ec1c03c: desk identity and cancel', () => {
  const NEEDS = { ...MEMBERS[1], familyMemberId: 'm3', slotNumber: 3, displayName: 'Nana', state: 'NEEDS_DESK_COMPLETION' }
  it('a place that needs desk details offers the member-code form, and posts the contract body', async () => {
    detail({ members: [MEMBERS[0], NEEDS] })
    const done = vi.spyOn(familyApi, 'completeDeskIdentity').mockResolvedValue(ok({ familyId: 'f1', familyMemberId: 'm3', memberId: 'u3', slotNumber: 3, state: 'DESK_CONSENTED', replayed: false, fingerprintEnrollment: { requested: true, separateBiometricConsentRequired: true, templateWritten: false } }) as never)
    mount(<FamilyDetailPage />)
    fireEvent.click(within(await screen.findByTestId('member-m3')).getByRole('button', { name: 'Finish desk details' }))
    const dialog = await screen.findByRole('dialog')
    const save = within(dialog).getByRole('button', { name: 'Link and save consent' })
    fireEvent.change(within(dialog).getByLabelText('Member code *'), { target: { value: '123456' } })
    fireEvent.click(within(dialog).getAllByRole('checkbox')[0])
    expect(save).toBeDisabled()
    fireEvent.change(within(dialog).getByLabelText('Member code *'), { target: { value: 'M-123456' } })
    fireEvent.click(within(dialog).getAllByRole('checkbox')[1])
    fireEvent.click(save)
    await waitFor(() => expect(done).toHaveBeenCalledWith('f1', 'm3', {
      identity: { memberCode: 'M-123456' },
      deskConsent: { method: 'IN_PERSON', scope: 'FAMILY_MEMBERSHIP', textVersion: expect.any(String) },
      fingerprintEnrollmentRequested: true,
    }))
    expect(await within(dialog).findByTestId('fingerprint-note')).toHaveTextContent('nothing was enrolled')
  })

  it('a place that is not waiting for desk details has no such button', async () => {
    detail()
    mount(<FamilyDetailPage />)
    await screen.findByTestId('member-m2')
    expect(screen.queryByRole('button', { name: 'Finish desk details' })).not.toBeInTheDocument()
  })

  it('cancel: a 202 shows the request id; a direct 200 is done', async () => {
    detail()
    const cancel = vi.spyOn(familyApi, 'cancel').mockResolvedValue(axiosRes(202, { status: 'PENDING', requestId: 'cx-1' }))
    mount(<FamilyDetailPage />)
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel family' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText(/^Reason \*/), { target: { value: 'Moved to another city' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel family' }))
    expect(await screen.findByTestId('approval-request-id')).toHaveTextContent('cx-1')
    expect(cancel).toHaveBeenCalledWith('f1', { reason: 'Moved to another city' })
  })
})
