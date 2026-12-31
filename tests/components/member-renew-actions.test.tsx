import React, { createContext, useContext } from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import MemberDetailPage from '@/app/(dashboard)/gym/members/[id]/page'
import { organizationsApi } from '@/lib/api/organizations'
import { plansApi } from '@/lib/api/plans'
import { subscriptionsApi } from '@/lib/api/subscriptions'
import { paymentsApi } from '@/lib/api/payments'
import { usersApi } from '@/lib/api/users'
import { attendanceApi } from '@/lib/api/attendance'
import { ledgerApi } from '@/lib/api/ledger'
import { staffQuoteApi } from '@/lib/api/pricing'
import { actionsApi } from '@/lib/pricing/approval-tier'
import { meApi, MyContext } from '@/lib/api/me'
import { ok } from '../fixtures/team'
import { frontDeskContext, ownerContext } from '../fixtures/context'

/**
 * Renew, change plan and upgrade from the member profile, for every member (a member with no email and no phone
 * included). The price is the server's quote; applying creates a pending payment that is collected with the
 * existing Record collection / Collect and verify dialog.
 */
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
  const SelectTrigger = ({ children, ...rest }: { children?: React.ReactNode }) => <span {...rest}>{children}</span>
  const SelectValue = () => null
  const SelectContent = ({ children }: { children: React.ReactNode }) => {
    const { value, onValueChange } = useContext(Ctx)
    return <select aria-label="choices" value={value ?? ''} onChange={(e) => onValueChange?.(e.target.value)}>{children}</select>
  }
  const SelectItem = ({ value, children }: { value: string; children: React.ReactNode }) => <option value={value}>{children}</option>
  return { Select, SelectTrigger, SelectValue, SelectContent, SelectItem }
})
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver

const yes = { allowed: true }
const no = (reason = 'invalid_state') => ({ allowed: false, reason })
/** What the staff detail really sends: no renew / changePlan / upgrade keys. */
const NO_LIFECYCLE_KEYS = { recordCollection: no(), collectAndVerify: no(), verify: no(), reject: no(), cancel: yes, activateWithoutPayment: no(), waiveJoiningFee: no(), setStartDate: no() }

const user = (over: Record<string, unknown> = {}) => ({ id: 'u1', fullName: 'Bashir Khan', email: null, phone: null, noContact: true, status: 'ACTIVE', memberSince: '2026-01-01', ...over })
const sub = (over: Record<string, unknown> = {}) => ({
  id: 's1', userId: 'u1', branchId: 'branch-1', membershipPlanId: 'p-month', status: 'EXPIRED', startDate: '2026-11-01', endDate: '2026-12-01',
  plan: { name: 'Monthly' }, branch: { branchName: 'Uptown' }, latestPayment: { id: 'old', status: 'COMPLETED', amount: 5000, method: 'CASH' }, ...over,
})
const quote = (over: Record<string, unknown> = {}) => ({
  quoteId: 'q1', pricingOptionId: 'o1', membershipType: 'INDIVIDUAL', total: 5500, currency: 'PKR',
  lines: [{ type: 'PLAN', description: 'Monthly', amount: 5000 }, { type: 'SECURITY_DEPOSIT', description: 'Deposit', amount: 500 }],
  period: { startDate: '2027-01-08', endDate: '2027-02-08' }, ...over,
})
const PLANS = [
  { id: 'p-month', name: 'Monthly', status: 'ACTIVE', currency: 'PKR', audience: 'EVERYONE', pricingOptions: [] },
  { id: 'p-women', name: 'Ladies gold', status: 'ACTIVE', currency: 'PKR', audience: 'WOMEN', pricingOptions: [] },
  { id: 'p-men', name: 'Mens gold', status: 'ACTIVE', currency: 'PKR', audience: 'MEN', pricingOptions: [] },
]
const apiError = (status: number, code: string) => ({ response: { status, data: { success: false, message: 'server text', code } } })

let subs: unknown[]
let detailActions: Record<string, unknown>
let detailPayments: unknown[]
let member: Record<string, unknown>
let tier: 'DIRECT' | 'REQUEST' | 'OFF'
let memberRow: Record<string, unknown> | null
const renewQuote = vi.spyOn(staffQuoteApi, 'renew')
const changeQuote = vi.spyOn(staffQuoteApi, 'changePlan')
const apply = vi.spyOn(staffQuoteApi, 'apply')

beforeEach(() => {
  subs = [sub()]
  detailActions = NO_LIFECYCLE_KEYS
  detailPayments = []
  member = user()
  tier = 'DIRECT'
  memberRow = null
  vi.spyOn(usersApi, 'getUser').mockImplementation((async () => ok({ user: member })) as never)
  vi.spyOn(subscriptionsApi, 'getStaffSubscriptions').mockImplementation((async () => ok({ subscriptions: subs })) as never)
  vi.spyOn(subscriptionsApi, 'getStaffSubscription').mockImplementation((async (id: string) => {
    const row = (subs as { id: string }[]).find((s) => s.id === id) ?? subs[0]
    return ok({ subscription: row, payments: detailPayments, invoice: null, allowedActions: detailActions })
  }) as never)
  vi.spyOn(subscriptionsApi, 'collectionPreview').mockResolvedValue(ok({ planAmount: 5000, joiningFee: 0, securityFee: 500, waivedAmount: 0, total: 5500, currency: 'PKR', startDate: '2027-01-08', endDate: '2027-02-08' }) as never)
  vi.spyOn(paymentsApi, 'getPayments').mockResolvedValue(ok({ payments: [] }) as never)
  vi.spyOn(attendanceApi, 'getAttendance').mockResolvedValue(ok({ logs: [] }) as never)
  vi.spyOn(organizationsApi, 'getMembers').mockImplementation((async () => ok({ members: memberRow ? [memberRow] : [] })) as never)
  vi.spyOn(organizationsApi, 'getMine').mockResolvedValue(ok({ organization: { status: 'ACTIVE' } }) as never)
  vi.spyOn(organizationsApi, 'getBranches').mockResolvedValue(ok({ branches: [{ id: 'branch-1', branchName: 'Uptown', timezone: 'Asia/Karachi' }] }) as never)
  vi.spyOn(plansApi, 'getHostPlans').mockResolvedValue(ok({ plans: PLANS }) as never)
  vi.spyOn(ledgerApi, 'today').mockResolvedValue(ok({ businessDate: '2027-01-08', ledgerDay: { status: 'OPEN' } }) as never)
  vi.spyOn(actionsApi, 'available').mockImplementation((async () => ok({ actions: [{ actionKey: 'subscriptions.create', tier }, { actionKey: 'subscriptions.plan.change', tier }] })) as never)
  renewQuote.mockResolvedValue(ok(quote()) as never)
  changeQuote.mockResolvedValue(ok(quote()) as never)
  apply.mockResolvedValue(ok({ payment: { id: 'pay-new' } }) as never)
})
afterEach(() => { cleanup(); vi.clearAllMocks(); toast.mockClear() })

const mount = (context: MyContext = ownerContext) => {
  vi.spyOn(meApi, 'getContext').mockResolvedValue(ok(context) as never)
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <MemberDetailPage />
    </QueryClientProvider>,
  )
}
const button = (name: string) => screen.findByRole('button', { name })
const without = (context: MyContext, ...keys: string[]): MyContext => ({
  ...context,
  organizations: context.organizations.map((o) => ({ ...o, branches: o.branches.map((b) => ({ ...b, permissions: b.permissions.filter((k) => !keys.includes(k)) })) })),
})

describe('Renew, change plan and upgrade on the member profile', () => {
  it('a manual member (no email, no phone) whose plan expired can be renewed', async () => {
    mount()
    expect(await button('Renew')).toBeInTheDocument()
    // The plan is over, so there is nothing to change or upgrade yet.
    expect(screen.queryByRole('button', { name: 'Change plan' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Upgrade' })).not.toBeInTheDocument()
  })

  it('a live membership offers Renew, Change plan and Upgrade', async () => {
    subs = [sub({ status: 'ACTIVE', endDate: '2027-02-01' })]
    mount()
    for (const name of ['Renew', 'Change plan', 'Upgrade']) expect(await button(name)).toBeInTheDocument()
  })

  it('shows nothing to someone without subscriptions.create or subscriptions.plan.change', async () => {
    subs = [sub({ status: 'ACTIVE', endDate: '2027-02-01' })]
    mount(without(frontDeskContext, 'subscriptions.create'))
    await screen.findByText('Bashir Khan', { selector: 'h2' })
    await waitFor(() => expect(screen.getByText('Monthly')).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: 'Renew' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Change plan' })).not.toBeInTheDocument()
  })

  it('follows the server when it sends the key: a refusal hides the button even for the owner', async () => {
    detailActions = { ...NO_LIFECYCLE_KEYS, renew: no('subscription_status_not_renewable') }
    mount()
    await screen.findByText('Monthly')
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Renew' })).not.toBeInTheDocument())
  })

  it('only the newest live membership of a branch carries the actions, not its history', async () => {
    subs = [sub({ id: 's-new', status: 'ACTIVE', endDate: '2027-02-01' }), sub({ id: 's-old', status: 'EXPIRED', endDate: '2026-01-01' })]
    mount()
    await button('Renew')
    expect(screen.getAllByRole('button', { name: 'Renew' })).toHaveLength(1)
    expect(screen.getByTestId('subscription-actions-s-new')).toBeInTheDocument()
    expect(screen.queryByTestId('subscription-actions-s-old')).not.toBeInTheDocument()
  })

  it('shows the server price and start date; the CMS sends no price, only the quote it was given', async () => {
    mount()
    fireEvent.click(await button('Renew'))
    fireEvent.click(await button('Get price'))
    const card = await screen.findByTestId('lifecycle-quote')
    expect(card).toHaveTextContent('5,500')
    expect(screen.getByTestId('lifecycle-period')).toHaveTextContent('Starts')
    expect(screen.getByTestId('lifecycle-period')).toHaveTextContent('2027')
    expect(renewQuote).toHaveBeenCalledWith('s1', {})
    fireEvent.click(await button('Apply renewal'))
    await waitFor(() => expect(apply).toHaveBeenCalled())
    const body = apply.mock.calls[0][2] as Record<string, unknown>
    expect(apply.mock.calls[0].slice(0, 2)).toEqual(['renew', 's1'])
    expect(body).toMatchObject({ quoteId: 'q1', pricingOptionId: 'o1', membershipType: 'INDIVIDUAL' })
    expect(Object.keys(body)).not.toEqual(expect.arrayContaining(['amount']))
    expect(body).not.toHaveProperty('total')
    expect(body).not.toHaveProperty('price')
  })

  it('after applying, the new pending payment is collected in the existing collection dialog', async () => {
    mount()
    fireEvent.click(await button('Renew'))
    fireEvent.click(await button('Get price'))
    await screen.findByTestId('lifecycle-quote')
    // The server now holds the renewal's pending payment and lets this person collect it.
    detailActions = { ...NO_LIFECYCLE_KEYS, recordCollection: yes, collectAndVerify: no('permission_denied') }
    detailPayments = [{ id: 'pay-new', status: 'PENDING', amount: 5500, currency: 'PKR', method: 'CASH', paymentFor: 'MEMBERSHIP', referenceEntityId: 's1', branchId: 'branch-1' }]
    fireEvent.click(await button('Apply renewal'))
    expect(await screen.findByText(/Confirm the money has been received/)).toBeInTheDocument()
  })

  it('a pending payment on the membership can be collected from the profile (Record collection)', async () => {
    subs = [sub({ status: 'ACTIVE', endDate: '2027-02-01' })]
    detailActions = { ...NO_LIFECYCLE_KEYS, recordCollection: yes, collectAndVerify: yes }
    detailPayments = [{ id: 'pay-new', status: 'PENDING', amount: 5500, currency: 'PKR', method: 'CASH', paymentFor: 'MEMBERSHIP', referenceEntityId: 's1', branchId: 'branch-1' }]
    mount()
    expect(await button('Collect and verify')).toBeInTheDocument()
    fireEvent.click(await button('Record collection'))
    expect(await screen.findByText(/Confirm the money has been received/)).toBeInTheDocument()
  })

  it('a request-tier person sends the renewal for approval instead (nothing is applied)', async () => {
    tier = 'REQUEST'
    const submit = vi.spyOn(actionsApi, 'submitRequest').mockResolvedValue(ok({}) as never)
    mount(frontDeskContext)
    fireEvent.click(await button('Renew'))
    fireEvent.click(await button('Get price'))
    await screen.findByTestId('lifecycle-quote')
    fireEvent.click(await button('Send for approval'))
    await waitFor(() => expect(submit).toHaveBeenCalled())
    expect(apply).not.toHaveBeenCalled()
  })

  it('a refused quote reads in plain words, never the status or code', async () => {
    renewQuote.mockRejectedValue(apiError(409, 'plan_audience_mismatch'))
    mount()
    fireEvent.click(await button('Renew'))
    fireEvent.click(await button('Get price'))
    const text = (await screen.findByTestId('lifecycle-error')).textContent ?? ''
    expect(text).toContain("doesn't match who the plan is for")
    expect(text).not.toMatch(/409|plan_audience|server text/)
  })
})

describe('The server’s currentSubscription on the member row', () => {
  it('puts the actions on the membership the server names, as an id or as an object', async () => {
    for (const current of ['s-b', { id: 's-b' }]) {
      subs = [sub({ id: 's-a', status: 'ACTIVE', endDate: '2027-06-01' }), sub({ id: 's-b', status: 'ACTIVE', endDate: '2027-01-01' })]
      memberRow = { id: 'u1', fullName: 'Bashir Khan', canViewGender: true, canEditGender: false, gymGender: 'FEMALE', currentSubscription: current }
      mount()
      await screen.findByTestId('subscription-actions-s-b')
      expect(screen.queryByTestId('subscription-actions-s-a')).not.toBeInTheDocument()
      cleanup()
    }
  })

  it('without it, the profile’s own subscription list decides (newest live membership)', async () => {
    subs = [sub({ id: 's-a', status: 'ACTIVE', endDate: '2027-06-01' }), sub({ id: 's-b', status: 'ACTIVE', endDate: '2027-01-01' })]
    memberRow = { id: 'u1', fullName: 'Bashir Khan', canViewGender: true, canEditGender: false, gymGender: 'FEMALE' }
    mount()
    await screen.findByTestId('subscription-actions-s-a')
    expect(screen.queryByTestId('subscription-actions-s-b')).not.toBeInTheDocument()
  })
})

describe('Plans offered by the gym’s gender record', () => {
  const openChangePlan = async () => {
    subs = [sub({ status: 'ACTIVE', endDate: '2027-02-01' })]
    mount()
    fireEvent.click(await button('Change plan'))
    const dialog = await screen.findByRole('dialog')
    await waitFor(() => expect(within(dialog).getAllByRole('option').length).toBeGreaterThan(1))
    return dialog
  }
  const names = (dialog: HTMLElement) => within(dialog).getAllByRole('option').map((o) => o.textContent)
  const row = (over: Record<string, unknown>) => ({ id: 'u1', fullName: 'Bashir Khan', canViewGender: true, canEditGender: false, gymGender: 'FEMALE', ...over })

  it('a woman is offered Everyone and Women plans, not Men plans', async () => {
    memberRow = row({ gymGender: 'FEMALE' })
    const dialog = await openChangePlan()
    await waitFor(() => expect(names(dialog)).not.toContain('Mens gold'))
    expect(names(dialog)).toEqual(expect.arrayContaining(['Monthly', 'Ladies gold']))
  })

  it('a man is offered Everyone and Men plans', async () => {
    memberRow = row({ gymGender: 'MALE' })
    const dialog = await openChangePlan()
    await waitFor(() => expect(names(dialog)).not.toContain('Ladies gold'))
    expect(names(dialog)).toContain('Mens gold')
  })

  it('with no gender recorded only Everyone plans are offered', async () => {
    memberRow = row({ gymGender: null })
    const dialog = await openChangePlan()
    await waitFor(() => expect(names(dialog)).not.toContain('Ladies gold'))
    expect(names(dialog)).not.toContain('Mens gold')
  })

  it('a member whose gender the server decides from their app account sees every plan (the server refuses a mismatch)', async () => {
    member = user({ genderManagedByAccount: true })
    memberRow = row({ gymGender: 'FEMALE' })
    const dialog = await openChangePlan()
    expect(names(dialog)).toEqual(expect.arrayContaining(['Monthly', 'Ladies gold', 'Mens gold']))
  })
})
