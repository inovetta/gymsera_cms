import React, { createContext, useContext } from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook } from '@testing-library/react'
import MembersPage from '@/app/(dashboard)/gym/members/page'
import ProgrammePage from '@/app/(dashboard)/gym/referrals/programme/page'
import { LifecycleQuoteDialog } from '@/components/features/pricing/lifecycle-quote-dialog'
import { MembershipRevenueSection } from '@/components/features/pricing/membership-revenue'
import { FamilySalePanel } from '@/components/features/family/family-sale-panel'
import { useFamilyOptions } from '@/hooks/use-family-options'
import { isSellablePlan, planChoiceLabel } from '@/lib/plans/plan-choice'
import { organizationsApi } from '@/lib/api/organizations'
import { plansApi } from '@/lib/api/plans'
import { actionsApi, } from '@/lib/pricing/approval-tier'
import { familyApi } from '@/lib/api/family'
import { referralsApi } from '@/lib/api/referrals'
import { revenueApi } from '@/lib/api/pricing'
import { ledgerApi } from '@/lib/api/ledger'
import { meApi, MyContext } from '@/lib/api/me'
import { ok } from '../fixtures/team'
import { frontDeskContext, ownerContext, withPermissions } from '../fixtures/context'

/**
 * An Inactive (or deactivated) plan is never offered for a new sale or a renewal. The Plans page itself still lists it.
 * Report filters may keep old plans, labelled "(inactive)". Plans that share a name show who they are for and where.
 * The API's host list has no status filter, so the CMS filters.
 */
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn() }), useParams: () => ({}), usePathname: () => '/gym/members' }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/layout/header', () => ({ Header: () => <div /> }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/use-auth', () => ({ useAuth: () => ({ user: { id: 'me', role: 'MEMBER' }, isPlatformAdmin: false, isGymHost: false }) }))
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

const OPT = (id: string, type = 'INDIVIDUAL', name = 'Monthly') => ({ id, status: 'ACTIVE', membershipType: type, durationUnit: 'MONTH', durationValue: 1, durationLabel: '1 month', displayName: name, price: '2500.00' })
const plan = (id: string, name: string, over: Record<string, unknown> = {}) => ({
  id, name, status: 'ACTIVE', currency: 'PKR', audience: 'EVERYONE', branchId: 'branch-1', branch: { branchName: 'Uptown' }, pricingOptions: [OPT(`${id}-o`), OPT(`${id}-f`, 'FAMILY', 'Family')], ...over,
})
const PLANS = [
  plan('a', 'Essential'),
  plan('old', 'Old Gold', { status: 'INACTIVE' }),
  plan('off', 'Switched Off', { isDeactivated: true }),
  plan('pm', 'Premium', { audience: 'MEN' }),
  plan('pw', 'Premium', { audience: 'WOMEN', branch: { branchName: 'Downtown' }, branchId: 'branch-2' }),
  plan('pe', 'Premium', { audience: 'EVERYONE', branchId: undefined, branch: undefined }),
]

const wrap = (node: React.ReactElement) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>{node}</QueryClientProvider>)
const mount = (node: React.ReactElement, context: MyContext = ownerContext) => {
  vi.spyOn(meApi, 'getContext').mockResolvedValue(ok(context) as never)
  wrap(node)
}
const optionTexts = (select: HTMLElement) => within(select).getAllByRole('option', { hidden: true }).map((o) => o.textContent).filter(Boolean)

beforeEach(() => {
  vi.spyOn(plansApi, 'getHostPlans').mockResolvedValue(ok({ plans: PLANS }) as never)
  vi.spyOn(organizationsApi, 'getMine').mockResolvedValue(ok({ organization: { status: 'ACTIVE' } }) as never)
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('the helper', () => {
  it('sells only Active, not deactivated plans', () => {
    expect(PLANS.filter(isSellablePlan).map((p) => p.id)).toEqual(['a', 'pm', 'pw', 'pe'])
    expect(isSellablePlan({ status: 'active' })).toBe(true)
    expect(isSellablePlan({ status: 'ARCHIVED' })).toBe(false)
  })
  it('adds audience and branch only to plans that share a name', () => {
    expect(planChoiceLabel(PLANS[0], PLANS)).toBe('Essential')
    expect(planChoiceLabel(PLANS[3], PLANS)).toBe('Premium · Men only · Uptown')
    expect(planChoiceLabel(PLANS[4], PLANS)).toBe('Premium · Women only · Downtown')
    expect(planChoiceLabel(PLANS[5], PLANS)).toBe('Premium · Everyone · All branches')
  })
  it('marks an inactive plan only when asked (reports)', () => {
    expect(planChoiceLabel(PLANS[1], PLANS)).toBe('Old Gold')
    expect(planChoiceLabel(PLANS[1], PLANS, { markInactive: true })).toBe('Old Gold (inactive)')
    expect(planChoiceLabel(PLANS[0], PLANS, { markInactive: true })).toBe('Essential')
  })
})

describe('Add Member', () => {
  it('offers Active plans only, and tells the three Premium plans apart', async () => {
    vi.spyOn(organizationsApi, 'getMembers').mockResolvedValue({ ...ok({ members: [{ id: 'u1', fullName: 'Ali Raza', email: 'a@example.com', status: 'ACTIVE', membershipStatus: 'ACTIVE' }] }), pagination: { total: 1, totalPages: 1 } } as never)
    vi.spyOn(organizationsApi, 'getMemberGenderSummary').mockResolvedValue(null as never)
    vi.spyOn(organizationsApi, 'getBranches').mockResolvedValue(ok({ branches: [{ id: 'branch-1', branchName: 'Uptown' }] }) as never)
    vi.spyOn(ledgerApi, 'today').mockResolvedValue(ok({ businessDate: '2026-12-23', ledgerDay: { status: 'OPEN' } }) as never)
    mount(<MembersPage />)
    await screen.findByText('Ali Raza')
    fireEvent.click(screen.getByRole('button', { name: /Add Member/ }))
    const dialog = await screen.findByRole('dialog')
    vi.spyOn(organizationsApi, 'searchMember').mockResolvedValue(ok({ user: null }) as never)
    fireEvent.change(within(dialog).getByPlaceholderText('member@example.com'), { target: { value: 'new.person@example.com' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lookup' }))
    await within(dialog).findByText(/a new one will be created/)
    await waitFor(() => expect(within(dialog).getByRole('option', { name: 'Essential' })).toBeInTheDocument())
    const select = within(dialog).getByRole('option', { name: 'Essential' }).closest('select') as HTMLSelectElement
    expect(optionTexts(select)).toEqual(['Essential', 'Premium · Men only · Uptown', 'Premium · Women only · Downtown', 'Premium · Everyone · All branches'])
  })
})

describe('Change plan (renew has no plan picker)', () => {
  it('offers Active plans only, with the same labels', async () => {
    vi.spyOn(actionsApi, 'available').mockResolvedValue(ok({ branchId: 'b1', actions: [] }) as never)
    wrap(<LifecycleQuoteDialog open onOpenChange={() => {}} kind="changePlan" subscriptionId="s1" branchId="b1" memberUserId="u1" currentPlanId="a" currency="PKR" />)
    const select = (await screen.findByRole('option', { name: 'Essential', hidden: true })).closest('select') as HTMLSelectElement
    expect(optionTexts(select)).toEqual(['Choose the plan for me', 'Essential', 'Premium · Men only · Uptown', 'Premium · Women only · Downtown', 'Premium · Everyone · All branches'])
  })
})

describe('Family options (Prepare a family plan, replace a member)', () => {
  it('lists FAMILY options of Active plans only', async () => {
    const { result } = renderHook(() => useFamilyOptions('branch-1'), {
      wrapper: ({ children }) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>,
    })
    await waitFor(() => expect(result.current.options.length).toBeGreaterThan(0))
    expect(result.current.options.map((o) => o.label)).toEqual([
      'Essential · Family · 1 month', 'Premium · Men only · Uptown · Family · 1 month',
      'Premium · Women only · Downtown · Family · 1 month', 'Premium · Everyone · All branches · Family · 1 month',
    ])
  })
})

describe('Family sale', () => {
  it('drops a family plan that is not Active even if the server sent it', async () => {
    vi.spyOn(actionsApi, 'available').mockResolvedValue(ok({ branchId: 'branch-1', actions: [] }) as never)
    vi.spyOn(familyApi, 'listPlans').mockResolvedValue(ok({ plans: [
      { id: 'f1', branchId: 'branch-1', name: 'Duo', pricingOptionId: 'x', pricingMethod: 'FIXED', pricingRules: [], capacity: 2, status: 'ACTIVE' },
      { id: 'f2', branchId: 'branch-1', name: 'Old Trio', pricingOptionId: 'y', pricingMethod: 'FIXED', pricingRules: [], capacity: 3, status: 'INACTIVE' },
    ] }) as never)
    mount(<FamilySalePanel />, withPermissions(frontDeskContext, ['family.view', 'family.manage', 'members.pii.view', 'subscriptions.create', 'members.create']))
    const branch = await screen.findByLabelText(/Branch/)
    await waitFor(() => expect(within(branch).getAllByRole('option').length).toBeGreaterThan(0))
    fireEvent.change(branch, { target: { value: (within(branch).getAllByRole('option')[0] as HTMLOptionElement).value } })
    const select = await screen.findByLabelText('Family plan *')
    await waitFor(() => expect(within(select).getByText(/Duo/)).toBeInTheDocument())
    expect(within(select).queryByText(/Old Trio/)).not.toBeInTheDocument()
  })
})

describe('Referral programme', () => {
  it('lists the options of Active individual plans only, with disambiguated names', async () => {
    vi.spyOn(referralsApi, 'getProgramme').mockResolvedValue(ok({ programme: { id: 'pr1', businessId: 'g1', branchId: null, enabled: true, defaultDiscount: { type: 'PERCENT', value: 10, maxDiscountAmount: 500 }, totalLimit: 20, yearlyLimit: 5, invitationValidityDays: 14, eligiblePricingOptionIds: [] }, effectiveSource: 'BUSINESS' }) as never)
    mount(<ProgrammePage />)
    expect(await screen.findByLabelText('Essential · Monthly')).toBeInTheDocument()
    expect(screen.getByLabelText('Premium · Men only · Uptown · Monthly')).toBeInTheDocument()
    expect(screen.getByLabelText('Premium · Women only · Downtown · Monthly')).toBeInTheDocument()
    expect(screen.queryByLabelText(/Old Gold/)).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/Switched Off/)).not.toBeInTheDocument()
  })
})

describe('Revenue report filter', () => {
  it('may still list an inactive plan so old sales can be found, labelled (inactive)', async () => {
    vi.spyOn(revenueApi, 'membershipRevenue').mockResolvedValue(ok({ rows: [] }) as never)
    wrap(<MembershipRevenueSection enabled />)
    await waitFor(() => expect(screen.getAllByRole('option', { name: /Old Gold \(inactive\)/ }).length).toBeGreaterThan(0))
    expect(screen.getAllByRole('option', { name: /Essential · / }).length).toBeGreaterThan(0)
    expect(screen.getAllByRole('option', { name: /Premium · Men only · Uptown · / }).length).toBeGreaterThan(0)
    expect(screen.queryByRole('option', { name: /^Essential.*\(inactive\)/ })).not.toBeInTheDocument()
  })
})
