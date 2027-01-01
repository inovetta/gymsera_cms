/**
 * NEW-432 (final contract): plan audience, the option's own discount, the staff quote and manual
 * concession, lifecycle quotes and the membership-revenue report. The CMS prices nothing: every
 * amount below is what a mocked server sent.
 */
import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import PlansPage from '@/app/(dashboard)/gym/plans/page'
import { PlanFormPage } from '@/components/features/plans/plan-form-page'
import { OptionFormDialog } from '@/components/features/pricing/option-form-dialog'
import { StaffQuotePanel } from '@/components/features/pricing/staff-quote-panel'
import { actionsApi, routeFor } from '@/lib/pricing/approval-tier'
import { ChargeBreakdown } from '@/components/features/payments/charge-breakdown'
import { quotedFrom } from '@/lib/payments/charge'
import { LifecycleQuoteDialog } from '@/components/features/pricing/lifecycle-quote-dialog'
import { MembershipRevenueSection } from '@/components/features/pricing/membership-revenue'
import { plansApi } from '@/lib/api/plans'
import { subscriptionsApi } from '@/lib/api/subscriptions'
import { organizationsApi } from '@/lib/api/organizations'
import { revenueApi, staffQuoteApi } from '@/lib/api/pricing'
import { audienceChoices, audienceFilterChoices, scopeFromPlanList, AUDIENCE_CHANGE_WARNING } from '@/lib/pricing/audience'
import { pricingErrorMessage, isNotFound, isRequoteError } from '@/lib/pricing/errors'
import { updatePayload, EMPTY_PLAN_FORM } from '@/lib/plans/plan-form'
import { ok } from '../fixtures/team'

Element.prototype.scrollIntoView ??= vi.fn()
Element.prototype.hasPointerCapture ??= vi.fn()
Element.prototype.releasePointerCapture ??= vi.fn()
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver

const push = vi.fn()
const toast = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, replace: vi.fn() }), useParams: () => ({ id: 'p1' }) }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/layout/header', () => ({ Header: () => <div /> }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/hooks/use-auth', () => ({ useAuth: () => ({ user: { id: 'me', role: 'GYM_HOST' }, isPlatformAdmin: false, isGymHost: true }) })) // the account owner: with no team context the plan controls stay on for the owner only
vi.mock('@/components/ui/dropdown-menu', () => ({
  DropdownMenu: ({ children }: any) => <div>{children}</div>,
  DropdownMenuTrigger: ({ children }: any) => <div>{children}</div>,
  DropdownMenuContent: ({ children }: any) => <div>{children}</div>,
  DropdownMenuItem: ({ children, onClick }: any) => <button onClick={onClick}>{children}</button>,
}))

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
const wrap = (ui: React.ReactElement) => render(<QueryClientProvider client={client()}>{ui}</QueryClientProvider>)
const apiError = (status: number, code: string, message = 'raw server text') => ({ response: { status, data: { code, message } } })

const plan = (over: Record<string, unknown> = {}) => ({
  id: 'p1', businessId: 'g1', branchId: 'b1', name: 'Premium', durationType: 'MONTHLY', durationValue: 1, price: '4000.00',
  joiningFee: '0.00', securityFee: '0.00', freezeLimitDays: 0, isTrial: false, status: 'ACTIVE', isPublic: true, currency: 'PKR',
  audience: 'EVERYONE', ...over,
})
const branches = [{ id: 'b1', branchName: 'Uptown', status: 'ACTIVE', currency: 'PKR' }]

let plans: unknown[]
let scope: string | undefined
beforeEach(() => {
  toast.mockClear(); push.mockClear()
  plans = [plan()]
  scope = undefined
  vi.spyOn(plansApi, 'getHostPlans').mockImplementation(async () => ({ ...ok({ plans }), meta: { genderScope: scope ?? null } }) as never)
  vi.spyOn(organizationsApi, 'getBranches').mockResolvedValue(ok({ branches }) as never)
})
afterEach(() => vi.restoreAllMocks())

describe('NEW-432: audience helpers and error copy', () => {
  it('shows a restricted staff member only the audience they may write', () => {
    expect(audienceChoices('BOTH')).toEqual(['EVERYONE', 'WOMEN', 'MEN'])
    expect(audienceChoices('FEMALE_ONLY')).toEqual(['WOMEN'])
    expect(audienceChoices('MALE_ONLY')).toEqual(['MEN'])
    expect(audienceFilterChoices('FEMALE_ONLY')).toEqual(['EVERYONE', 'WOMEN'])
  })

  it('reads the restricted scope from the plan list meta, not the member list', () => {
    expect(scopeFromPlanList({ meta: { genderScope: 'WOMEN' } })).toBe('FEMALE_ONLY')
    expect(scopeFromPlanList({ meta: { genderScope: 'MEN' } })).toBe('MALE_ONLY')
    expect(scopeFromPlanList({ meta: { genderScope: null } })).toBe('BOTH')
    expect(scopeFromPlanList({})).toBe('BOTH')
  })

  it('has clear text for the audience and quote codes, and treats a 404 as not found', () => {
    expect(pricingErrorMessage(apiError(409, 'plan_audience_mismatch'), 'x')).toMatch(/doesn't match who the plan is for/)
    expect(pricingErrorMessage(apiError(409, 'profile_gender_required'), 'x')).toMatch(/gender isn't recorded/)
    expect(pricingErrorMessage(apiError(422, 'plan_audience_incompatible_with_gym_gender'), 'x')).toMatch(/women-only gym can't have a men-only plan/)
    expect(pricingErrorMessage(apiError(422, 'manual_concession_reason_required'), 'x')).toMatch(/reason is required/i)
    expect(pricingErrorMessage(apiError(409, 'duplicate_active_pricing_option'), 'x')).toMatch(/already exists/)
    expect(isNotFound(apiError(404, 'not_found'))).toBe(true)
    expect(isRequoteError(apiError(409, 'stale_quote'))).toBe(true)
    expect(isRequoteError(apiError(409, 'plan_audience_mismatch'))).toBe(false)
  })

  it('an update body carries the audience only when it changed', () => {
    const form = { ...EMPTY_PLAN_FORM, name: 'A', audience: 'WOMEN' as const }
    expect(updatePayload(form, 'WOMEN')).not.toHaveProperty('audience')
    expect(updatePayload(form, 'EVERYONE')).toHaveProperty('audience', 'WOMEN')
    expect(updatePayload({ ...form, audience: 'EVERYONE' })).not.toHaveProperty('audience')
  })
})

describe('NEW-432: plan audience on the screens', () => {
  it('cards show an audience badge (none for Everyone) and the list filters by audience', async () => {
    plans = [plan({ id: 'p1', name: 'Premium' }), plan({ id: 'p2', name: 'Ladies', audience: 'WOMEN' }), plan({ id: 'p3', name: 'Gents', audience: 'MEN' })]
    wrap(<PlansPage />)
    expect(await screen.findByTestId('plan-audience-p2')).toHaveTextContent('Women only')
    expect(screen.getByTestId('plan-audience-p3')).toHaveTextContent('Men only')
    expect(screen.queryByTestId('plan-audience-p1')).not.toBeInTheDocument()
    fireEvent.click(within(screen.getByTestId('audience-filter')).getByRole('combobox'))
    fireEvent.click(await screen.findByRole('option', { name: 'Women only' }))
    await waitFor(() => expect(screen.queryByTestId('plan-card-p3')).not.toBeInTheDocument())
    expect(screen.getByTestId('plan-card-p2')).toBeInTheDocument()
    expect(screen.queryByTestId('plan-card-p1')).not.toBeInTheDocument()
  })

  it('an API with no audience shows no filter and no badge', async () => {
    plans = [{ ...plan(), audience: undefined }]
    wrap(<PlansPage />)
    await screen.findByTestId('plan-card-p1')
    expect(screen.queryByTestId('audience-filter')).not.toBeInTheDocument()
  })

  it('a restricted staff member is offered only their own audience when creating', async () => {
    scope = 'WOMEN'
    wrap(<PlanFormPage />)
    await screen.findByLabelText(/plan name/i)
    const select = await screen.findByRole('combobox', { name: 'Audience' })
    await waitFor(() => expect(select).toHaveTextContent('Women only'))
    fireEvent.click(select)
    expect(await screen.findByRole('option', { name: 'Women only' })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'Men only' })).not.toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'Everyone' })).not.toBeInTheDocument()
  })

  it('warns, with the contract words, when the audience of a plan with active members is edited', async () => {
    plans = [plan({ activeSubscriptionCount: 12 })]
    const update = vi.spyOn(plansApi, 'updatePlan').mockResolvedValue(ok({ plan: plan({ audience: 'WOMEN', activeSubscriptionCount: 12 }) }) as never)
    wrap(<PlanFormPage planId="p1" />)
    await waitFor(() => expect(screen.getByLabelText(/plan name/i)).toHaveValue('Premium'))
    expect(screen.queryByTestId('audience-warning')).not.toBeInTheDocument()
    const select = await screen.findByRole('combobox', { name: 'Audience' })
    await waitFor(() => expect(select).not.toBeDisabled())
    fireEvent.click(select)
    fireEvent.click(await screen.findByRole('option', { name: 'Women only' }))
    expect(screen.getByTestId('audience-warning')).toHaveTextContent('Existing members are not affected; it only changes who can buy from now on.')
    expect(AUDIENCE_CHANGE_WARNING).toBe('Existing members are not affected; it only changes who can buy from now on.')
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }))
    await waitFor(() => expect(update).toHaveBeenCalled())
    expect(update.mock.calls[0][1]).toMatchObject({ audience: 'WOMEN' })
  })

  it('a plan the server answers 404 for (out of scope) is a normal not-found state', async () => {
    vi.spyOn(plansApi, 'getHostPlans').mockRejectedValue(apiError(404, 'not_found'))
    wrap(<PlanFormPage planId="p1" />)
    expect(await screen.findByTestId('plan-not-found')).toHaveTextContent(/not found/i)
  })

  it('shows the women-only-gym validation error in plain words', async () => {
    vi.spyOn(plansApi, 'updatePlan').mockRejectedValue(apiError(422, 'plan_audience_incompatible_with_gym_gender'))
    wrap(<PlanFormPage planId="p1" />)
    await waitFor(() => expect(screen.getByLabelText(/plan name/i)).toHaveValue('Premium'))
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }))
    await waitFor(() => expect(toast).toHaveBeenCalled())
    expect(JSON.stringify(toast.mock.calls)).toMatch(/women-only gym can't have a men-only plan/)
  })
})

describe('NEW-432: the option form sends its own discount', () => {
  it('edit shows the stored name and clears a discount with nulls', () => {
    const onSubmit = vi.fn()
    const option = { id: 'o1', status: 'ACTIVE', displayName: 'Summer', durationUnit: 'MONTH', durationValue: 3, durationLabel: '3 months', membershipType: 'INDIVIDUAL', price: '10200.00', discountType: 'PERCENT', discountValue: 15 } as never
    render(<OptionFormDialog open onOpenChange={() => {}} onSubmit={onSubmit} option={option} />)
    expect(screen.getByLabelText(/name/i)).toHaveValue('Summer')
    fireEvent.change(screen.getByLabelText('Discount (%)'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save option' }))
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ label: 'Summer', discountType: null, discountValue: null })
  })

  it('create sends label, duration, price and the discount fields exactly', async () => {
    const onSubmit = vi.fn()
    render(<OptionFormDialog open onOpenChange={() => {}} onSubmit={onSubmit} currency="PKR" />)
    fireEvent.change(screen.getByLabelText(/name \*/i), { target: { value: 'Monthly' } })
    fireEvent.change(screen.getByLabelText(/price/i), { target: { value: '4000' } })
    fireEvent.change(screen.getByLabelText('Discount (%)'), { target: { value: '15' } })
    fireEvent.change(screen.getByLabelText(/most discount/i), { target: { value: '500' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add option' }))
    expect(onSubmit).toHaveBeenCalledWith({
      label: 'Monthly', membershipType: 'INDIVIDUAL', durationUnit: 'MONTH', durationValue: 1, price: 4000,
      discountType: 'PERCENT', discountValue: 15, maxDiscountAmount: 500,
    })
  })

  it('edit prefills the discount from the read shape and does not need a name', () => {
    const onSubmit = vi.fn()
    const option = { id: 'o1', status: 'ACTIVE', durationUnit: 'MONTH', durationValue: 3, durationLabel: '3 months', membershipType: 'INDIVIDUAL', price: '10200.00', discountType: 'PERCENT', discountValue: 15 } as never
    render(<OptionFormDialog open onOpenChange={() => {}} onSubmit={onSubmit} option={option} />)
    expect(screen.getByLabelText('Discount (%)')).toHaveValue('15')
    fireEvent.click(screen.getByRole('button', { name: 'Save option' }))
    const body = onSubmit.mock.calls[0][0]
    expect(body).not.toHaveProperty('label')
    expect(body).toMatchObject({ discountType: 'PERCENT', discountValue: 15, durationValue: 3 })
  })
})

const OPTIONS = [
  { id: 'o1', status: 'ACTIVE', durationUnit: 'MONTH', durationValue: 1, durationLabel: '1 month', membershipType: 'INDIVIDUAL', price: '4000.00' },
  { id: 'o3', status: 'ACTIVE', durationUnit: 'MONTH', durationValue: 3, durationLabel: '3 months', membershipType: 'INDIVIDUAL', price: '10200.00', discountType: 'PERCENT', discountValue: 15 },
] as never[]
const QUOTE = {
  quoteId: 'q-1', expiresAt: '2027-01-10T10:10:00Z', currency: 'PKR', joiningFeeIncluded: true, taxLine: null, total: '9650.00',
  lines: [
    { type: 'MEMBERSHIP', description: '3 months', amount: '12000.00' },
    { type: 'DISCOUNT', description: 'Manual concession', amount: '-2350.00' },
  ],
  period: { startDate: '2027-01-10', endDate: '2027-04-09' },
}

describe('NEW-432: staff quote and manual concession in Add Member', () => {
  it('asks the server for the quote of an existing member and shows its lines and total as sent', async () => {
    const quote = vi.spyOn(staffQuoteApi, 'firstPayment').mockResolvedValue(ok(QUOTE) as never)
    const onChange = vi.fn()
    wrap(<StaffQuotePanel planId="p1" branchId="b1" options={OPTIONS} currency="PKR" memberId="u1" mayConcede={false} onChange={onChange} />)
    const box = await screen.findByTestId('charge-breakdown')
    expect(quote).toHaveBeenCalledWith({ memberId: 'u1', planId: 'p1', branchId: 'b1', pricingOptionId: 'o1', membershipType: 'INDIVIDUAL' })
    expect(box).toHaveTextContent('-Rs 2,350')
    expect(box).toHaveTextContent('Rs 9,650')
    expect(screen.queryByRole('button', { name: /concession/i })).not.toBeInTheDocument()
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith({ pricingOptionId: 'o1', membershipType: 'INDIVIDUAL', quoteId: 'q-1' }))
  })

  it('a new member is quoted with their name and recorded gender', async () => {
    const quote = vi.spyOn(staffQuoteApi, 'firstPayment').mockResolvedValue(ok(QUOTE) as never)
    wrap(<StaffQuotePanel planId="p1" branchId="b1" options={OPTIONS} newMember={{ fullName: ' Sara ', gymGender: 'FEMALE' }} mayConcede={false} onChange={vi.fn()} />)
    await screen.findByTestId('charge-breakdown')
    expect(quote.mock.calls[0][0]).toMatchObject({ newMember: { fullName: 'Sara', gymGender: 'FEMALE' } })
    expect(quote.mock.calls[0][0]).not.toHaveProperty('memberId')
  })

  it('waits for a name before quoting a new member', () => {
    const quote = vi.spyOn(staffQuoteApi, 'firstPayment').mockResolvedValue(ok(QUOTE) as never)
    wrap(<StaffQuotePanel planId="p1" branchId="b1" options={OPTIONS} newMember={{ fullName: '' }} mayConcede onChange={vi.fn()} />)
    expect(screen.getByText(/enter the member's name/i)).toBeInTheDocument()
    expect(quote).not.toHaveBeenCalled()
  })

  it('the concession needs a reason, then is sent with the quote request', async () => {
    const quote = vi.spyOn(staffQuoteApi, 'firstPayment').mockResolvedValue(ok(QUOTE) as never)
    wrap(<StaffQuotePanel planId="p1" branchId="b1" options={OPTIONS} currency="PKR" memberId="u1" mayConcede onChange={vi.fn()} />)
    await screen.findByTestId('charge-breakdown')
    fireEvent.click(screen.getByRole('button', { name: 'Give a concession' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText(/percent off/i), { target: { value: '10' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply to quote' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent(/reason is required/i)
    expect(quote).toHaveBeenCalledTimes(1)
    fireEvent.change(within(dialog).getByLabelText(/reason/i), { target: { value: 'Referral from a current member' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply to quote' }))
    await waitFor(() => expect(quote).toHaveBeenCalledTimes(2))
    expect(quote.mock.calls[1][0]).toMatchObject({ concession: { type: 'PERCENT', value: 10, reason: 'Referral from a current member' } })
  })

  it('shows a refused quote in plain words', async () => {
    vi.spyOn(staffQuoteApi, 'firstPayment').mockRejectedValue(apiError(409, 'plan_audience_mismatch'))
    wrap(<StaffQuotePanel planId="p1" branchId="b1" options={OPTIONS} memberId="u1" mayConcede={false} onChange={vi.fn()} />)
    expect(await screen.findByTestId('quote-error')).toHaveTextContent(/doesn't match who the plan is for/)
  })
})

describe('NEW-432: lifecycle quotes: quote, confirm, then apply or send for approval', () => {
  const LQ = { ...QUOTE, subscriptionId: 's1', operation: 'RENEW', pricingOptionId: 'o1', membershipType: 'INDIVIDUAL', plan: { id: 'p9' }, lines: [{ type: 'MEMBERSHIP', description: '1 month', amount: '4000.00' }], total: undefined, amount: 4000 }
  const tiers = (create: string, change: string) => ok({ branchId: 'b1', actions: [{ actionKey: 'subscriptions.create', tier: create }, { actionKey: 'subscriptions.plan.change', tier: change }] }) as never
  const dialog = (kind: 'renew' | 'changePlan' | 'upgrade' = 'renew') =>
    wrap(<LifecycleQuoteDialog open onOpenChange={() => {}} kind={kind} subscriptionId="s1" branchId="b1" memberUserId="u1" currentPlanId="p1" currency="PKR" />)
  const priced = async () => { fireEvent.click(screen.getByRole('button', { name: 'Get price' })); await screen.findByTestId('lifecycle-quote') }

  it('maps tiers to routes: only an explicit DIRECT is direct', () => {
    const at = (tier?: string) => ({ actions: [{ actionKey: 'subscriptions.create', tier }] })
    expect(routeFor('renew', at('DIRECT'))).toBe('direct')
    expect(routeFor('renew', at('REQUEST'))).toBe('approval')
    expect(routeFor('renew', at('OFF'))).toBe('off')
    expect(routeFor('renew', at('SOMETHING_NEW'))).toBe('approval')
    expect(routeFor('renew', { actions: [] })).toBe('approval')
    expect(routeFor('renew', null)).toBe('approval')
    expect(routeFor('upgrade', { actions: [{ actionKey: 'subscriptions.create', tier: 'DIRECT' }] })).toBe('approval')
  })

  it('direct tier: quotes, then applies with the three quote fields and files no request', async () => {
    vi.spyOn(actionsApi, 'available').mockResolvedValue(tiers('DIRECT', 'DIRECT'))
    const renew = vi.spyOn(staffQuoteApi, 'renew').mockResolvedValue(ok(LQ) as never)
    const apply = vi.spyOn(staffQuoteApi, 'apply').mockResolvedValue(ok({}) as never)
    const request = vi.spyOn(actionsApi, 'submitRequest').mockResolvedValue(ok({}) as never)
    dialog()
    await priced()
    expect(renew).toHaveBeenCalledWith('s1', {})
    expect(screen.getByTestId('lifecycle-quote')).toHaveTextContent('Rs 4,000')
    fireEvent.click(await screen.findByRole('button', { name: 'Apply renewal' }))
    await waitFor(() => expect(apply).toHaveBeenCalled())
    expect(apply).toHaveBeenCalledWith('renew', 's1', { pricingOptionId: 'o1', membershipType: 'INDIVIDUAL', quoteId: 'q-1' })
    expect(request).not.toHaveBeenCalled()
  })

  it('approval tier: files the request with the quote fields in the payload, never calls the apply route, and says so', async () => {
    vi.spyOn(actionsApi, 'available').mockResolvedValue(tiers('REQUEST', 'REQUEST'))
    vi.spyOn(staffQuoteApi, 'renew').mockResolvedValue(ok(LQ) as never)
    const apply = vi.spyOn(staffQuoteApi, 'apply').mockResolvedValue(ok({}) as never)
    const request = vi.spyOn(actionsApi, 'submitRequest').mockResolvedValue(ok({}) as never)
    dialog()
    await priced()
    expect(await screen.findByTestId('lifecycle-approval-note')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Apply renewal' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Send for approval' }))
    await waitFor(() => expect(request).toHaveBeenCalled())
    expect(request).toHaveBeenCalledWith('b1', 'renew', { branchId: 'b1', subscriptionId: 's1', memberUserId: 'u1', pricingOptionId: 'o1', membershipType: 'INDIVIDUAL', quoteId: 'q-1' })
    expect(apply).not.toHaveBeenCalled()
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Sent for approval' })))
  })

  it('change plan and upgrade file newPlanId from the quote and use the plan-change tier', async () => {
    vi.spyOn(actionsApi, 'available').mockResolvedValue(tiers('DIRECT', 'REQUEST'))
    vi.spyOn(staffQuoteApi, 'upgrade').mockResolvedValue(ok({ ...LQ, operation: 'UPGRADE' }) as never)
    const request = vi.spyOn(actionsApi, 'submitRequest').mockResolvedValue(ok({}) as never)
    dialog('upgrade')
    await priced()
    fireEvent.click(await screen.findByRole('button', { name: 'Send for approval' }))
    await waitFor(() => expect(request).toHaveBeenCalled())
    expect(request).toHaveBeenCalledWith('b1', 'upgrade', expect.objectContaining({ newPlanId: 'p9', subscriptionId: 's1', memberUserId: 'u1', pricingOptionId: 'o1', quoteId: 'q-1', membershipType: 'INDIVIDUAL' }))
  })

  it('a failed tier lookup falls back to approval, never to direct', async () => {
    vi.spyOn(actionsApi, 'available').mockRejectedValue(apiError(500, 'server_error'))
    vi.spyOn(staffQuoteApi, 'renew').mockResolvedValue(ok(LQ) as never)
    const apply = vi.spyOn(staffQuoteApi, 'apply').mockResolvedValue(ok({}) as never)
    const request = vi.spyOn(actionsApi, 'submitRequest').mockResolvedValue(ok({}) as never)
    dialog()
    await priced()
    fireEvent.click(await screen.findByRole('button', { name: 'Send for approval' }))
    await waitFor(() => expect(request).toHaveBeenCalled())
    expect(apply).not.toHaveBeenCalled()
  })

  it('waits for the lookup: no button is live while the tier is unknown', async () => {
    vi.spyOn(actionsApi, 'available').mockReturnValue(new Promise(() => {}) as never)
    vi.spyOn(staffQuoteApi, 'renew').mockResolvedValue(ok(LQ) as never)
    dialog()
    await priced()
    expect(screen.getByRole('button', { name: 'Send for approval' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Apply renewal' })).not.toBeInTheDocument()
  })

  it('a direct apply refused for permission is sent for approval instead', async () => {
    vi.spyOn(actionsApi, 'available').mockResolvedValue(tiers('DIRECT', 'DIRECT'))
    vi.spyOn(staffQuoteApi, 'renew').mockResolvedValue(ok(LQ) as never)
    vi.spyOn(staffQuoteApi, 'apply').mockRejectedValue(apiError(403, 'permission_denied'))
    const request = vi.spyOn(actionsApi, 'submitRequest').mockResolvedValue(ok({}) as never)
    dialog()
    await priced()
    fireEvent.click(await screen.findByRole('button', { name: 'Apply renewal' }))
    await waitFor(() => expect(request).toHaveBeenCalled())
  })

  it('tier OFF shows the price but offers nothing to apply', async () => {
    vi.spyOn(actionsApi, 'available').mockResolvedValue(tiers('OFF', 'OFF'))
    vi.spyOn(staffQuoteApi, 'renew').mockResolvedValue(ok(LQ) as never)
    dialog()
    await priced()
    await waitFor(() => expect(screen.getByText(/not allowed to apply/i)).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: /apply|send for approval/i })).not.toBeInTheDocument()
  })

  it('a stale quote is priced again and staff are told to check the new amount', async () => {
    vi.spyOn(actionsApi, 'available').mockResolvedValue(tiers('DIRECT', 'DIRECT'))
    const renew = vi.spyOn(staffQuoteApi, 'renew').mockResolvedValue(ok(LQ) as never)
    vi.spyOn(staffQuoteApi, 'apply').mockRejectedValue(apiError(409, 'stale_quote'))
    dialog()
    await priced()
    fireEvent.click(await screen.findByRole('button', { name: 'Apply renewal' }))
    expect(await screen.findByTestId('lifecycle-apply-error')).toHaveTextContent(/calculated again/i)
    await waitFor(() => expect(renew).toHaveBeenCalledTimes(2))
  })

  it('a quote without an option cannot be applied or sent', async () => {
    vi.spyOn(actionsApi, 'available').mockResolvedValue(tiers('DIRECT', 'DIRECT'))
    vi.spyOn(staffQuoteApi, 'upgrade').mockResolvedValue(ok({ ...LQ, quoteId: undefined, pricingOptionId: undefined }) as never)
    dialog('upgrade')
    await priced()
    expect(screen.queryByRole('button', { name: /apply|send for approval/i })).not.toBeInTheDocument()
  })

  it('an out-of-scope subscription (404) is a normal not-found message', async () => {
    vi.spyOn(actionsApi, 'available').mockResolvedValue(tiers('DIRECT', 'DIRECT'))
    vi.spyOn(staffQuoteApi, 'upgrade').mockRejectedValue(apiError(404, 'not_found'))
    dialog('upgrade')
    fireEvent.click(screen.getByRole('button', { name: 'Get price' }))
    expect(await screen.findByTestId('lifecycle-error')).toHaveTextContent(/not found/i)
  })
})

describe('NEW-432: joining-fee waiver on a quoted purchase', () => {
  it('is offered only to a holder, needs a reason of 10 characters, and is sent with the quote', async () => {
    const quote = vi.spyOn(staffQuoteApi, 'firstPayment').mockResolvedValue(ok(QUOTE) as never)
    const onChange = vi.fn()
    wrap(<StaffQuotePanel planId="p1" branchId="b1" options={OPTIONS} memberId="u1" mayConcede={false} mayWaive onChange={onChange} />)
    await screen.findByTestId('charge-breakdown')
    fireEvent.click(screen.getByTestId('waive-button'))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText(/reason/i), { target: { value: 'too short' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Waive the fee' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent(/at least 10/)
    expect(quote).toHaveBeenCalledTimes(1)
    quote.mockResolvedValue(ok({ ...QUOTE, quoteId: 'q-2', joiningFeeWaived: true }) as never)
    fireEvent.change(within(dialog).getByLabelText(/reason/i), { target: { value: 'Returning member, fee waived' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Waive the fee' }))
    await waitFor(() => expect(quote).toHaveBeenCalledTimes(2))
    expect(quote.mock.calls[1][0]).toMatchObject({ waiveJoiningFee: true, reason: 'Returning member, fee waived' })
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith({ pricingOptionId: 'o1', membershipType: 'INDIVIDUAL', quoteId: 'q-2', waiverReason: 'Returning member, fee waived', reason: 'Returning member, fee waived', waiver: true }))
  })

  it('is not offered without the permission', async () => {
    vi.spyOn(staffQuoteApi, 'firstPayment').mockResolvedValue(ok(QUOTE) as never)
    wrap(<StaffQuotePanel planId="p1" branchId="b1" options={OPTIONS} memberId="u1" mayConcede={false} onChange={vi.fn()} />)
    await screen.findByTestId('charge-breakdown')
    expect(screen.queryByTestId('waive-button')).not.toBeInTheDocument()
  })

  it('a plan with a single option still shows the picker with it preselected', async () => {
    const quote = vi.spyOn(staffQuoteApi, 'firstPayment').mockResolvedValue(ok(QUOTE) as never)
    wrap(<StaffQuotePanel planId="p1" branchId="b1" options={[OPTIONS[0]]} memberId="u1" mayConcede={false} onChange={vi.fn()} />)
    expect(screen.getByRole('combobox', { name: 'Duration and price' })).toHaveTextContent('1 month')
    await waitFor(() => expect(quote).toHaveBeenCalled())
    expect(quote.mock.calls[0][0]).toMatchObject({ pricingOptionId: 'o1' })
  })
})

describe('NEW-432: collection shows the frozen quote', () => {
  it('reads quotedTotal and quotedLines, and nothing else', () => {
    expect(quotedFrom({ quotedTotal: '9650.00', quotedLines: [{ type: 'MEMBERSHIP', description: 'x', amount: '9650.00' }] })).toMatchObject({ total: '9650.00' })
    expect(quotedFrom({ amount: '9650.00' })).toBeNull()
    expect(quotedFrom(null, { quotedTotal: '1.00', quotedLines: [] })).toBeNull()
  })

  it('the breakdown shows the quoted lines and total, asks the server for no new amount and offers no waiver', () => {
    const preview = vi.spyOn(subscriptionsApi, 'previewSubscription')
    // No server gate (mayWaive absent): no waiver is offered.
    wrap(<ChargeBreakdown planId="p1" branchId="b1" userId="u1" currency="PKR" onWaiveChange={vi.fn()}
      quoted={{ total: '9650.00', lines: [{ type: 'MEMBERSHIP', description: '3 months', amount: '12000.00' }, { type: 'DISCOUNT', description: 'Concession', amount: '-2350.00' }] }} />)
    const box = screen.getByTestId('charge-breakdown')
    expect(box).toHaveTextContent('-Rs 2,350')
    expect(box).toHaveTextContent('Rs 9,650')
    expect(preview).not.toHaveBeenCalled()
    expect(screen.queryByText(/waive joining fee/i)).not.toBeInTheDocument()
  })
})

describe('NEW-432: membership revenue report', () => {
  it('groups by option by default, sends only the chosen filters and shows the server rows', async () => {
    const rev = vi.spyOn(revenueApi, 'membershipRevenue').mockResolvedValue(ok({ rows: [
      { groupKey: 'o3', optionId: 'o3', durationUnit: 'MONTH', durationValue: 3, durationLabel: '3 months', membershipType: 'INDIVIDUAL', audience: 'WOMEN', amount: '30600.00', currency: 'PKR', paymentCount: 3 },
      { groupKey: 'legacy', optionId: null, durationUnit: 'LEGACY', durationValue: null, membershipType: null, audience: 'EVERYONE', amount: '8000.00', currency: 'PKR', paymentCount: 2 },
    ] }) as never)
    wrap(<MembershipRevenueSection branchId="b1" enabled />)
    const row = await screen.findByTestId('revenue-row-o3')
    expect(row).toHaveTextContent('3 months · Individual')
    expect(row).toHaveTextContent('Rs 30,600')
    expect(screen.getByTestId('revenue-row-legacy')).toHaveTextContent('Before pricing options')
    expect(rev).toHaveBeenCalledWith({ groupBy: 'option', branchId: 'b1' })
    fireEvent.click(screen.getByRole('combobox', { name: 'Audience' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Women only' }))
    await waitFor(() => expect(rev).toHaveBeenLastCalledWith({ groupBy: 'option', branchId: 'b1', audience: 'WOMEN' }))
  })

  it('does not ask for a malformed duration length', async () => {
    const rev = vi.spyOn(revenueApi, 'membershipRevenue').mockResolvedValue(ok({ rows: [] }) as never)
    wrap(<MembershipRevenueSection enabled />)
    await waitFor(() => expect(rev).toHaveBeenCalledTimes(1))
    fireEvent.change(screen.getByLabelText('Duration length'), { target: { value: '1.5' } })
    expect(await screen.findByRole('alert')).toHaveTextContent(/whole number/i)
    expect(rev).toHaveBeenCalledTimes(1)
  })
})
