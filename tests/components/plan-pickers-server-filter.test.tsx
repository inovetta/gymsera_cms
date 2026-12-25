import React, { createContext, useContext } from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { cleanup, render, renderHook, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import PlansPage from '@/app/(dashboard)/gym/plans/page'
import ManagePricingPage from '@/app/(dashboard)/gym/plans/[id]/pricing/page'
import ProgrammePage from '@/app/(dashboard)/gym/referrals/programme/page'
import MembersPage from '@/app/(dashboard)/gym/members/page'
import { PlanFormPage } from '@/components/features/plans/plan-form-page'
import { LifecycleQuoteDialog } from '@/components/features/pricing/lifecycle-quote-dialog'
import { MembershipRevenueSection } from '@/components/features/pricing/membership-revenue'
import { useFamilyOptions } from '@/hooks/use-family-options'
import { plansApi } from '@/lib/api/plans'
import apiClient from '@/lib/api/client'
import { organizationsApi } from '@/lib/api/organizations'
import { referralsApi } from '@/lib/api/referrals'
import { revenueApi, staffQuoteApi } from '@/lib/api/pricing'
import { ledgerApi } from '@/lib/api/ledger'
import { actionsApi } from '@/lib/pricing/approval-tier'
import { meApi } from '@/lib/api/me'
import { knownPricingError, pricingErrorMessage } from '@/lib/pricing/errors'
import { familyErrorMessage } from '@/lib/family/errors'
import { PLAN_NOT_AVAILABLE_COPY, createAppQueryClient, isPlanUnavailable } from '@/lib/plans/plan-unavailable'
import { planChoiceLabel } from '@/lib/plans/plan-choice'
import { ok } from '../fixtures/team'
import { ownerContext } from '../fixtures/context'

/**
 * The server lists only SELLABLE plans unless `includeInactive=true` is sent. Screens that manage or show plans send it
 * (or the owner could never see or reactivate an Inactive plan); pickers for a sale, renewal or plan change send nothing.
 */
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }), useParams: () => ({ id: 'a' }), usePathname: () => '/gym/plans' }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/layout/header', () => ({ Header: () => <div /> }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/use-auth', () => ({ useAuth: () => ({ user: { id: 'me', role: 'GYM_HOST' }, isPlatformAdmin: false, isGymHost: true }) }))
vi.mock('@/components/ui/select', () => {
  const Ctx = createContext<{ value?: string; onValueChange?: (v: string) => void }>({})
  const Select = ({ value, onValueChange, children }: { value?: string; onValueChange?: (v: string) => void; children: React.ReactNode }) => (
    <Ctx.Provider value={{ value, onValueChange }}>{children}</Ctx.Provider>
  )
  const SelectTrigger = ({ children }: { children?: React.ReactNode }) => <span>{children}</span>
  const SelectValue = () => null
  const SelectContent = ({ children }: { children: React.ReactNode }) => {
    const { value, onValueChange } = useContext(Ctx)
    return <select value={value ?? ''} onChange={(e) => onValueChange?.(e.target.value)}><option value="" />{children}</select>
  }
  const SelectItem = ({ value, children }: { value: string; children: React.ReactNode }) => <option value={value}>{children}</option>
  return { Select, SelectTrigger, SelectValue, SelectContent, SelectItem }
})
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver
Element.prototype.scrollIntoView ??= vi.fn()
Element.prototype.hasPointerCapture ??= vi.fn()
Element.prototype.releasePointerCapture ??= vi.fn()

const OPT = (id: string, over: Record<string, unknown> = {}) => ({ id, status: 'ACTIVE', membershipType: 'INDIVIDUAL', durationUnit: 'MONTH', durationValue: 1, durationLabel: '1 month', displayName: 'Monthly', price: '2500.00', ...over })
// The host list sends `branchId` and no `branch` object.
const plan = (id: string, name: string, over: Record<string, unknown> = {}) => ({ id, name, status: 'ACTIVE', currency: 'PKR', audience: 'EVERYONE', branchId: 'branch-1', durationType: 'MONTHLY', durationValue: 1, price: 2500, joiningFee: 0, securityFee: 0, pricingOptions: [OPT(`${id}-o`)], ...over })
const BRANCHES = [{ id: 'branch-1', branchName: 'Uptown', status: 'ACTIVE' }, { id: 'branch-2', branchName: 'Downtown', status: 'ACTIVE' }]
const wrap = (node: React.ReactElement, client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })) =>
  render(<QueryClientProvider client={client}>{node}</QueryClientProvider>)

let host: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  host = vi.spyOn(plansApi, 'getHostPlans').mockResolvedValue(ok({ plans: [plan('a', 'Essential')] }) as never)
  vi.spyOn(organizationsApi, 'getBranches').mockResolvedValue(ok({ branches: BRANCHES }) as never)
  vi.spyOn(organizationsApi, 'getMine').mockResolvedValue(ok({ organization: { status: 'ACTIVE' } }) as never)
  vi.spyOn(meApi, 'getContext').mockResolvedValue(ok(ownerContext) as never)
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

const lastArgs = () => host.mock.calls.at(-1)
const INCLUDE = { includeInactive: true }

describe('1. what is sent', () => {
  it('the API client sends includeInactive=true only when asked', async () => {
    const get = vi.spyOn(apiClient, 'get').mockResolvedValue({ data: { data: { plans: [] } } } as never)
    host.mockRestore()
    await plansApi.getHostPlans()
    expect(get).toHaveBeenLastCalledWith('/membership-plans/host', { params: undefined })
    await plansApi.getHostPlans('b1', 'MEN')
    expect(get).toHaveBeenLastCalledWith('/membership-plans/host', { params: { branchId: 'b1', audience: 'MEN' } })
    await plansApi.getHostPlans(undefined, undefined, INCLUDE)
    expect(get).toHaveBeenLastCalledWith('/membership-plans/host', { params: { includeInactive: true } })
    await plansApi.getHostPlans('b1', undefined, INCLUDE)
    expect(get).toHaveBeenLastCalledWith('/membership-plans/host', { params: { branchId: 'b1', includeInactive: true } })
  })

  it('the Plans page asks for inactive plans too (so they can be reactivated)', async () => {
    wrap(<PlansPage />)
    await screen.findByText('Essential')
    expect(lastArgs()).toEqual([undefined, undefined, INCLUDE])
  })

  it('the pricing page asks for inactive plans too', async () => {
    wrap(<ManagePricingPage />)
    await waitFor(() => expect(host).toHaveBeenCalled())
    expect(lastArgs()).toEqual([undefined, undefined, INCLUDE])
  })

  it('the plan form asks for inactive plans too', async () => {
    wrap(<PlanFormPage planId="a" />)
    await waitFor(() => expect(host).toHaveBeenCalled())
    expect(lastArgs()).toEqual([undefined, undefined, INCLUDE])
  })

  it('the revenue report filter asks for inactive plans too (old sales stay findable)', async () => {
    vi.spyOn(revenueApi, 'membershipRevenue').mockResolvedValue(ok({ rows: [] }) as never)
    wrap(<MembershipRevenueSection enabled />)
    await waitFor(() => expect(host).toHaveBeenCalled())
    expect(lastArgs()).toEqual([undefined, undefined, INCLUDE])
  })

  it('the referral programme asks for inactive plans (to keep a ticked one visible)', async () => {
    vi.spyOn(referralsApi, 'getProgramme').mockResolvedValue(ok({ programme: null, effectiveSource: 'BUSINESS' }) as never)
    wrap(<ProgrammePage />)
    await waitFor(() => expect(host).toHaveBeenCalled())
    expect(lastArgs()).toEqual([undefined, undefined, INCLUDE])
  })

  it('Add Member, change plan and family options send NO parameter', async () => {
    vi.spyOn(organizationsApi, 'getMembers').mockResolvedValue({ ...ok({ members: [{ id: 'u1', fullName: 'Ali Raza', email: 'a@example.com', status: 'ACTIVE', membershipStatus: 'ACTIVE' }] }), pagination: { total: 1, totalPages: 1 } } as never)
    vi.spyOn(organizationsApi, 'getMemberGenderSummary').mockResolvedValue(null as never)
    vi.spyOn(ledgerApi, 'today').mockResolvedValue(ok({ businessDate: '2026-12-23', ledgerDay: { status: 'OPEN' } }) as never)
    wrap(<MembersPage />)
    await screen.findByText('Ali Raza')
    fireEvent.click(screen.getByRole('button', { name: /Add Member/ }))
    await waitFor(() => expect(host).toHaveBeenCalled())
    expect(lastArgs()).toEqual([])
    cleanup(); host.mockClear()

    vi.spyOn(actionsApi, 'available').mockResolvedValue(ok({ branchId: 'b1', actions: [] }) as never)
    wrap(<LifecycleQuoteDialog open onOpenChange={() => {}} kind="changePlan" subscriptionId="s1" branchId="b1" memberUserId="u1" currentPlanId="a" currency="PKR" />)
    await waitFor(() => expect(host).toHaveBeenCalled())
    expect(lastArgs()).toEqual([])
    cleanup(); host.mockClear()

    renderHook(() => useFamilyOptions('branch-1'), { wrapper: ({ children }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider> })
    await waitFor(() => expect(host).toHaveBeenCalled())
    expect(lastArgs()).toEqual(['branch-1'])
  })
})

describe('3. plan_not_available', () => {
  const refused = { response: { status: 422, data: { code: 'plan_not_available', message: 'raw server text' } } }
  it('says it in plain words in every pricing and family reader, never the code', () => {
    expect(knownPricingError(refused)).toBe(PLAN_NOT_AVAILABLE_COPY)
    expect(pricingErrorMessage(refused, 'fallback')).toBe(PLAN_NOT_AVAILABLE_COPY)
    expect(familyErrorMessage(refused, 'fallback')).toBe(PLAN_NOT_AVAILABLE_COPY)
    expect(PLAN_NOT_AVAILABLE_COPY).toBe('This plan is no longer available. Please choose another plan.')
    // A 404 with the same code (as the contract table lists it) reads the same.
    expect(pricingErrorMessage({ response: { status: 404, data: { code: 'plan_not_available' } } }, 'fallback')).toBe(PLAN_NOT_AVAILABLE_COPY)
    expect(isPlanUnavailable(refused)).toBe(true)
    expect(isPlanUnavailable({ response: { status: 422, data: { code: 'other' } } })).toBe(false)
  })

  it('a refused quote in the change-plan dialog shows the sentence', async () => {
    vi.spyOn(actionsApi, 'available').mockResolvedValue(ok({ branchId: 'b1', actions: [] }) as never)
    vi.spyOn(staffQuoteApi, 'changePlan').mockRejectedValue(refused)
    wrap(<LifecycleQuoteDialog open onOpenChange={() => {}} kind="changePlan" subscriptionId="s1" branchId="b1" memberUserId="u1" currentPlanId="a" currency="PKR" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Get price' }))
    expect(await screen.findByTestId('lifecycle-error')).toHaveTextContent(PLAN_NOT_AVAILABLE_COPY)
    expect(screen.queryByText(/plan_not_available/)).not.toBeInTheDocument()
  })

  it('the app query client refreshes every plan list when any call answers plan_not_available', async () => {
    const client = createAppQueryClient()
    for (const key of [['host-plans'], ['plans'], ['family-plan-options', 'b1'], ['family-sale-plans', 'b1']]) client.setQueryData(key, { plans: [] })
    await client.getMutationCache().build(client, { mutationFn: async () => { throw refused } }).execute(undefined).catch(() => {})
    for (const key of [['host-plans'], ['plans'], ['family-plan-options', 'b1'], ['family-sale-plans', 'b1']]) expect(client.getQueryState(key)?.isInvalidated).toBe(true)
    // Another refusal does not touch them.
    const other = createAppQueryClient()
    other.setQueryData(['host-plans'], { plans: [] })
    await other.getMutationCache().build(other, { mutationFn: async () => { throw { response: { status: 422, data: { code: 'stale_quote' } } } } }).execute(undefined).catch(() => {})
    expect(other.getQueryState(['host-plans'])?.isInvalidated).toBe(false)
  })
})

describe('4. referral programme keeps a ticked inactive option', () => {
  const programme = (ids: string[]) => ({ id: 'pr1', businessId: 'g1', branchId: null, enabled: true, defaultDiscount: { type: 'PERCENT', value: 10, maxDiscountAmount: 500 }, totalLimit: 20, yearlyLimit: 5, invitationValidityDays: 14, eligiblePricingOptionIds: ids })
  beforeEach(() => {
    host.mockResolvedValue(ok({ plans: [
      plan('a', 'Essential'),
      plan('old', 'Old Gold', { status: 'INACTIVE' }),
      plan('oldb', 'Retired Pass', { status: 'INACTIVE' }),
      plan('c', 'Classic', { pricingOptions: [OPT('c-on'), OPT('c-off', { status: 'INACTIVE', displayName: 'Winter' })] }),
    ] }) as never)
  })
  it('shows it "(inactive)", lets the owner untick it, and never offers an unticked inactive one to add', async () => {
    vi.spyOn(referralsApi, 'getProgramme').mockResolvedValue(ok({ programme: programme(['old-o', 'c-off']), effectiveSource: 'BUSINESS' }) as never)
    const put = vi.spyOn(referralsApi, 'putProgramme').mockResolvedValue(ok({ programme: programme([]), effectiveSource: 'BUSINESS' }) as never)
    wrap(<ProgrammePage />)
    const old = await screen.findByLabelText('Old Gold · Monthly (inactive)')
    const off = screen.getByLabelText('Classic · Winter (inactive)')
    expect(old).toBeChecked(); expect(off).toBeChecked()
    expect(old).toBeEnabled(); expect(off).toBeEnabled()
    // Active options are listed normally; an inactive one that was never ticked is not listed at all.
    expect(screen.getByLabelText('Essential · Monthly')).not.toBeChecked()
    expect(screen.getByLabelText('Classic · Monthly')).toBeEnabled()
    expect(screen.queryByLabelText(/Retired Pass/)).not.toBeInTheDocument()
    // Taking it off leaves it on screen, unticked and not tickable again.
    fireEvent.click(old)
    expect(old).not.toBeChecked()
    expect(old).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Save programme' }))
    await waitFor(() => expect(put).toHaveBeenCalled())
    expect(put.mock.calls[0][0]).toMatchObject({ eligiblePricingOptionIds: ['c-off'] })
  })
})

describe('5. branch label', () => {
  it('uses the branch list when the plan carries only branchId', () => {
    const p = plan('x', 'Premium'), q = plan('y', 'Premium', { branchId: 'branch-2', audience: 'WOMEN' })
    expect(planChoiceLabel(p as never, [p, q] as never[])).toBe('Premium · Everyone · One branch')
    expect(planChoiceLabel(p as never, [p, q] as never[], { branchNames: { 'branch-1': 'Uptown', 'branch-2': 'Downtown' } })).toBe('Premium · Everyone · Uptown')
    expect(planChoiceLabel(q as never, [p, q] as never[], { branchNames: { 'branch-1': 'Uptown', 'branch-2': 'Downtown' } })).toBe('Premium · Women only · Downtown')
    // An embedded branch object still wins when the server sends one.
    expect(planChoiceLabel({ ...p, branch: { branchName: 'Embedded' } } as never, [p, q] as never[], { branchNames: { 'branch-1': 'Uptown' } })).toBe('Premium · Everyone · Embedded')
  })

  it('Add Member shows the real branch names for same-named plans', async () => {
    host.mockResolvedValue(ok({ plans: [plan('pm', 'Premium', { audience: 'MEN' }), plan('pw', 'Premium', { audience: 'WOMEN', branchId: 'branch-2' })] }) as never)
    vi.spyOn(organizationsApi, 'getMembers').mockResolvedValue({ ...ok({ members: [{ id: 'u1', fullName: 'Ali Raza', email: 'a@example.com', status: 'ACTIVE', membershipStatus: 'ACTIVE' }] }), pagination: { total: 1, totalPages: 1 } } as never)
    vi.spyOn(organizationsApi, 'getMemberGenderSummary').mockResolvedValue(null as never)
    vi.spyOn(organizationsApi, 'searchMember').mockResolvedValue(ok({ user: null }) as never)
    vi.spyOn(ledgerApi, 'today').mockResolvedValue(ok({ businessDate: '2026-12-23', ledgerDay: { status: 'OPEN' } }) as never)
    wrap(<MembersPage />)
    await screen.findByText('Ali Raza')
    fireEvent.click(screen.getByRole('button', { name: /Add Member/ }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByPlaceholderText('member@example.com'), { target: { value: 'new.person@example.com' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lookup' }))
    await within(dialog).findByText(/a new one will be created/)
    await waitFor(() => expect(within(dialog).getByRole('option', { name: 'Premium · Men only · Uptown' })).toBeInTheDocument())
    expect(within(dialog).getByRole('option', { name: 'Premium · Women only · Downtown' })).toBeInTheDocument()
  })

  it('the Plans page card shows the branch name from the branch list', async () => {
    host.mockResolvedValue(ok({ plans: [plan('a', 'Essential', { branchId: 'branch-2' })] }) as never)
    wrap(<PlansPage />)
    expect(await screen.findByText('Downtown')).toBeInTheDocument()
    expect(screen.queryByText('Branch-specific')).not.toBeInTheDocument()
  })
})
