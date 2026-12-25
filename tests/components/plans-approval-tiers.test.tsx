import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import PlansPage from '@/app/(dashboard)/gym/plans/page'
import ManagePricingPage from '@/app/(dashboard)/gym/plans/[id]/pricing/page'
import { PlanFormPage } from '@/components/features/plans/plan-form-page'
import { plansApi } from '@/lib/api/plans'
import { pricingApi } from '@/lib/api/pricing'
import { organizationsApi } from '@/lib/api/organizations'
import { meApi, MyContext } from '@/lib/api/me'
import { planTier } from '@/lib/plans/plan-access'
import { withPriceRules as withPriceRulesFor } from '@/lib/plans/plan-form'
import { ok } from '../fixtures/team'
import { frontDeskContext, ownerContext } from '../fixtures/context'

/**
 * gymsera_be fix/rbac-plans-expenses-family: a plan write is made at once (base key + `.direct`), sent for approval
 * (base key only: 202 `{ status: 'PENDING', requestId, summary }`) or refused (403). Plan prices are Owner and Org
 * Admin only; pricing-option writes are checked at the plan's own branch.
 */
const { toast, push } = vi.hoisted(() => ({ toast: vi.fn(), push: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, replace: vi.fn() }), useParams: () => ({ id: 'p1' }) }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/layout/header', () => ({ Header: () => <div /> }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
const auth = vi.hoisted(() => ({ role: 'MEMBER' as string }))
vi.mock('@/hooks/use-auth', () => ({ useAuth: () => ({ user: { id: 'me', role: auth.role }, isPlatformAdmin: false, isGymHost: auth.role === 'GYM_HOST' }) }))
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver
Element.prototype.scrollIntoView ??= vi.fn()
Element.prototype.hasPointerCapture ??= vi.fn()
Element.prototype.releasePointerCapture ??= vi.fn()
vi.mock('@/components/ui/dropdown-menu', () => ({
  DropdownMenu: ({ children }: any) => <div>{children}</div>,
  DropdownMenuTrigger: ({ children }: any) => <div>{children}</div>,
  DropdownMenuContent: ({ children }: any) => <div>{children}</div>,
  DropdownMenuItem: ({ children, onClick }: any) => <button onClick={onClick}>{children}</button>,
}))

const withDirect = (keys: string[]) => keys.flatMap((k) => [k, `${k}.direct`])
const ADMIN = ['plans.view', ...withDirect(['plans.create', 'plans.update', 'plans.price.update', 'plans.archive']), 'plans.pricing.manage']
const MANAGER = ['plans.view', 'plans.create', 'plans.update', 'plans.archive', 'plans.pricing.manage']
const BRANCH_ADMIN = ['plans.view']

const orgOf = (over: Partial<MyContext['organizations'][number]>): MyContext => ({
  ...ownerContext, organizations: [{ ...ownerContext.organizations[0], isOwner: false, ...over }],
})
const ROLES: Record<string, MyContext> = {
  owner: ownerContext,
  orgAdmin: orgOf({ role: { key: 'ORG_ADMIN', name: 'Org Admin', level: 80 }, scopeType: 'ORG', orgPermissions: ADMIN, branches: [{ id: 'branch-1', name: 'Uptown', permissions: ADMIN }] }),
  manager: orgOf({ role: { key: 'MANAGER', name: 'Branch Manager', level: 60 }, scopeType: 'BRANCH', orgPermissions: [], branches: [{ id: 'branch-1', name: 'Uptown', permissions: MANAGER }] }),
  branchAdmin: orgOf({ role: { key: 'BR_ADMIN', name: 'Branch Admin', level: 40 }, scopeType: 'BRANCH', orgPermissions: [], branches: [{ id: 'branch-1', name: 'Uptown', permissions: BRANCH_ADMIN }] }),
  frontDesk: frontDeskContext,
}

const apiError = (status: number, code: string, message = 'raw server text') => ({ response: { status, data: { success: false, message, code } } })
const PENDING = (summary = 'Edit plan p1') => ok({ status: 'PENDING', requestId: 'r1', summary }) as never
const plan = {
  id: 'p1', businessId: 'g1', branchId: 'branch-1', branch: { branchName: 'Uptown' }, name: 'Monthly', description: '',
  durationType: 'MONTHLY', durationValue: 1, price: '5000.00', joiningFee: '1500.00', securityFee: '0.00', visitLimit: null, freezeLimitDays: 0,
  isTrial: false, status: 'ACTIVE', isDeactivated: false, isPublic: true, currency: 'PKR',
  pricingOptions: [{ id: 'o1', status: 'ACTIVE', durationUnit: 'MONTH', durationValue: 1, durationLabel: '1 month', membershipType: 'INDIVIDUAL', price: '5000.00' }],
  allowedActions: { pricingOptions: { add: { allowed: true }, edit: { allowed: true } } },
}
const other = { ...plan, id: 'p2', name: 'Yearly', isPublic: true }

beforeEach(() => {
  vi.spyOn(plansApi, 'getHostPlans').mockResolvedValue(ok({ plans: [plan, other] }) as never)
  vi.spyOn(organizationsApi, 'getBranches').mockResolvedValue(ok({ branches: [{ id: 'branch-1', branchName: 'Uptown', status: 'ACTIVE', currency: 'PKR' }] }) as never)
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); toast.mockClear(); push.mockClear(); auth.role = 'MEMBER' })

const wrap = (node: React.ReactElement, role: keyof typeof ROLES) => {
  vi.spyOn(meApi, 'getContext').mockResolvedValue(ok(ROLES[role]) as never)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}>{node}</QueryClientProvider>)
  return client
}
const card = (id: string) => within(screen.getByTestId(`plan-card-${id}`))
const mountPlans = async (role: keyof typeof ROLES) => { const c = wrap(<PlansPage />, role); await screen.findByTestId('plan-card-p1'); return c }
const names = (id: string) => within(screen.getByTestId(`plan-card-${id}`)).queryAllByRole('button').map((b) => b.textContent)

describe('the permission tiers', () => {
  it('base key = request, `.direct` twin = direct, nothing = off; a gym-wide plan reads organization grants only', () => {
    const org = (r: keyof typeof ROLES) => ROLES[r].organizations[0]
    expect(planTier(org('owner'), 'plans.update', 'branch-1')).toBe('DIRECT')
    expect(planTier(org('orgAdmin'), 'plans.update', 'branch-1')).toBe('DIRECT')
    expect(planTier(org('manager'), 'plans.update', 'branch-1')).toBe('REQUEST')
    expect(planTier(org('manager'), 'plans.update', 'branch-2')).toBe('OFF')
    expect(planTier(org('manager'), 'plans.update', 'org')).toBe('OFF')
    expect(planTier(org('manager'), 'plans.price.update', 'branch-1')).toBe('OFF')
    expect(planTier(org('manager'), 'plans.pricing.manage', 'branch-1')).toBe('DIRECT')
    expect(planTier(org('branchAdmin'), 'plans.create', 'any')).toBe('OFF')
    expect(planTier(org('frontDesk'), 'plans.archive', 'branch-1')).toBe('OFF')
    // No team context: closed, unless the person is the account owner.
    expect(planTier(null, 'plans.update', 'branch-1')).toBe('OFF')
    expect(planTier(null, 'plans.update', 'branch-1', 'DIRECT')).toBe('DIRECT')
  })
})

describe('Plans page: which controls each role sees', () => {
  it('Owner and Org Admin: Create and every action, none marked as needing approval', async () => {
    for (const role of ['owner', 'orgAdmin'] as const) {
      await mountPlans(role)
      expect(screen.getAllByRole('button', { name: 'Create Plan' }).length).toBeGreaterThan(0)
      expect(names('p1')).toEqual(expect.arrayContaining(['Edit Plan', 'Manage Pricing', 'Hide from Travellers', 'Deactivate', 'Delete Plan']))
      expect(names('p1').join(' ')).not.toMatch(/needs approval/)
      cleanup(); vi.restoreAllMocks(); beforeEachAgain()
    }
  })

  it('Branch Manager: Create and the plan actions, each marked as needing approval; pricing is direct', async () => {
    await mountPlans('manager')
    expect(screen.getAllByRole('button', { name: 'Create Plan' }).length).toBeGreaterThan(0)
    expect(names('p1')).toEqual(expect.arrayContaining(['Edit Plan (needs approval)', 'Manage Pricing', 'Hide from Travellers (needs approval)', 'Deactivate (needs approval)', 'Delete Plan (needs approval)']))
  })

  for (const role of ['branchAdmin', 'frontDesk'] as const) {
    it(`${role}: sees the plans and no Create button and no actions`, async () => {
      await mountPlans(role)
      expect(screen.queryByRole('button', { name: 'Create Plan' })).not.toBeInTheDocument()
      expect(card('p1').queryByRole('button', { name: /Actions for/ })).not.toBeInTheDocument()
      expect(names('p1')).toEqual([])
    })
  }
})

function beforeEachAgain() {
  vi.spyOn(plansApi, 'getHostPlans').mockResolvedValue(ok({ plans: [plan, other] }) as never)
  vi.spyOn(organizationsApi, 'getBranches').mockResolvedValue(ok({ branches: [{ id: 'branch-1', branchName: 'Uptown', status: 'ACTIVE', currency: 'PKR' }] }) as never)
}

describe('Plans page: direct, sent for approval, refused', () => {
  const findToast = (title: string) => toast.mock.calls.find((c) => c[0].title === title)

  it('archive, direct: the plan is deleted and the list is refreshed', async () => {
    const del = vi.spyOn(plansApi, 'deletePlan').mockResolvedValue(ok({ message: 'done' }) as never)
    const client = await mountPlans('owner')
    const refetch = vi.spyOn(client, 'invalidateQueries')
    fireEvent.click(card('p1').getByRole('button', { name: 'Delete Plan' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Plan', hidden: false }).then(() => screen.getAllByRole('button', { name: 'Delete Plan' }).at(-1)!))
    await waitFor(() => expect(del).toHaveBeenCalledWith('p1'))
    await waitFor(() => expect(findToast('Plan deleted')).toBeTruthy())
    expect(refetch).toHaveBeenCalledWith({ queryKey: ['plans'] })
  })

  it('archive, sent for approval: a clear message, not an error, and nothing is shown as deleted', async () => {
    const del = vi.spyOn(plansApi, 'deletePlan').mockResolvedValue(PENDING('Archive plan p1'))
    const client = await mountPlans('manager')
    const refetch = vi.spyOn(client, 'invalidateQueries')
    fireEvent.click(card('p1').getByRole('button', { name: 'Delete Plan (needs approval)' }))
    expect(await screen.findByText(/It is sent for approval and stays as it is until someone approves it/)).toBeInTheDocument()
    fireEvent.click(screen.getAllByRole('button', { name: 'Delete Plan' }).at(-1)!)
    await waitFor(() => expect(del).toHaveBeenCalledWith('p1'))
    await waitFor(() => expect(findToast('Sent for approval')).toBeTruthy())
    expect(findToast('Sent for approval')![0].variant).toBeUndefined()
    expect(findToast('Sent for approval')![0].description).toMatch(/Nothing has changed yet/)
    expect(findToast('Plan deleted')).toBeUndefined()
    expect(refetch).not.toHaveBeenCalled()
    expect(screen.getByTestId('plan-card-p1')).toBeInTheDocument()
  })

  it('status, sent for approval: not shown as applied', async () => {
    vi.spyOn(plansApi, 'togglePlanStatus').mockResolvedValue(PENDING())
    await mountPlans('manager')
    fireEvent.click(card('p1').getByRole('button', { name: /^Deactivate/ }))
    await waitFor(() => expect(findToast('Sent for approval')).toBeTruthy())
    expect(findToast('Plan status updated')).toBeUndefined()
  })

  it('visibility, sent for approval: not shown as applied', async () => {
    vi.spyOn(plansApi, 'togglePlanPublic').mockResolvedValue(PENDING())
    await mountPlans('manager')
    fireEvent.click(card('p1').getByRole('button', { name: /^Hide from Travellers/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Hide Plan' }))
    await waitFor(() => expect(findToast('Sent for approval')).toBeTruthy())
    expect(findToast('Plan hidden from travellers.')).toBeUndefined()
  })

  it('a refusal says so in plain words, never the code', async () => {
    vi.spyOn(plansApi, 'togglePlanStatus').mockRejectedValue(apiError(403, 'permission_denied', 'Permission required'))
    await mountPlans('owner')
    fireEvent.click(card('p1').getByRole('button', { name: /^Deactivate/ }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Error', variant: 'destructive', description: "You don't have permission to do this. Ask the owner or an administrator." })))
  })
})

describe('Plan form', () => {
  const mountForm = async (role: keyof typeof ROLES, planId?: string) => {
    wrap(<PlanFormPage planId={planId} />, role)
    if (planId) await waitFor(() => expect(screen.getByLabelText(/plan name/i)).toHaveValue('Monthly'))
    else await screen.findByLabelText(/plan name/i)
    await screen.findByTestId('plan-form-actions')
  }
  const save = () => fireEvent.click(screen.getByRole('button', { name: /Save Changes|Send for approval|Create Plan/ }))

  it('Owner edit, direct: prices are sent with the edit and it reads Save Changes', async () => {
    const update = vi.spyOn(plansApi, 'updatePlan').mockResolvedValue(ok({ status: 'EXECUTED', plan }) as never)
    await mountForm('owner', 'p1')
    expect(screen.queryByTestId('plan-needs-approval')).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText(/plan name/i), { target: { value: 'Monthly Plus' } })
    save()
    await waitFor(() => expect(update).toHaveBeenCalled())
    expect(update.mock.calls[0][1]).toMatchObject({ name: 'Monthly Plus', price: 5000, joiningFee: 1500, securityFee: 0 })
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Plan updated successfully' })))
  })

  it('Branch Manager edit: says it is sent for approval, the price fields are read-only and are not sent', async () => {
    const update = vi.spyOn(plansApi, 'updatePlan').mockResolvedValue(PENDING())
    await mountForm('manager', 'p1')
    expect(screen.getByTestId('plan-needs-approval')).toHaveTextContent(/sent for approval/)
    expect(screen.getByTestId('price-locked')).toHaveTextContent('Only the owner or an organization admin can change plan prices.')
    expect(screen.getByLabelText(/Price/)).toBeDisabled()
    expect(screen.getByLabelText('Joining Fee')).toBeDisabled()
    expect(screen.getByLabelText('Security Fee')).toBeDisabled()
    fireEvent.change(screen.getByLabelText(/plan name/i), { target: { value: 'Monthly Plus' } })
    save()
    await waitFor(() => expect(update).toHaveBeenCalled())
    const body = update.mock.calls[0][1] as Record<string, unknown>
    expect(body).toMatchObject({ name: 'Monthly Plus' })
    for (const key of ['price', 'joiningFee', 'securityFee']) expect(body).not.toHaveProperty(key)
    // 202: a message, not an error, no "updated", and back to the list without a refresh of the plan.
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Sent for approval' })))
    expect(toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: 'Plan updated successfully' }))
    expect(toast.mock.calls.find((c) => c[0].title === 'Sent for approval')![0].variant).toBeUndefined()
    // The form stays: nothing was saved, so it does not leave as if it had.
    expect(push).not.toHaveBeenCalled()
    expect(await screen.findByTestId('plan-sent-for-approval')).toHaveTextContent('Nothing has changed yet')
    expect(screen.getByLabelText(/plan name/i)).toHaveValue('Monthly Plus')
    expect(screen.getByRole('button', { name: 'Send for approval' })).toBeDisabled()
    // Editing again allows a new request on purpose.
    fireEvent.change(screen.getByLabelText(/plan name/i), { target: { value: 'Monthly Max' } })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send for approval' })).toBeEnabled())
    expect(screen.queryByTestId('plan-sent-for-approval')).not.toBeInTheDocument()
  })

  it('Branch Manager create: sent for approval, no plan id is assumed from the reply', async () => {
    const create = vi.spyOn(plansApi, 'createPlan').mockResolvedValue(PENDING('Create plan'))
    await mountForm('manager')
    fireEvent.change(screen.getByLabelText(/plan name/i), { target: { value: 'New plan' } })
    expect(screen.getByRole('button', { name: 'Send for approval' })).toBeInTheDocument()
    // The price fields stay editable on create: the price is part of the plan being proposed.
    expect(screen.getByLabelText(/Price/)).not.toBeDisabled()
    save()
    await waitFor(() => expect(create).toHaveBeenCalled())
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Sent for approval' })))
    expect(toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: 'Plan created successfully' }))
    expect(push).not.toHaveBeenCalled()
    expect(await screen.findByTestId('plan-sent-for-approval')).toBeInTheDocument()
  })

  it('Owner create, direct: created and back to the list', async () => {
    const create = vi.spyOn(plansApi, 'createPlan').mockResolvedValue(ok({ plan }) as never)
    await mountForm('owner')
    fireEvent.change(screen.getByLabelText(/plan name/i), { target: { value: 'New plan' } })
    save()
    await waitFor(() => expect(create).toHaveBeenCalled())
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Plan created successfully' })))
  })

  for (const role of ['branchAdmin', 'frontDesk'] as const) {
    it(`${role}: the form says no and cannot be saved`, async () => {
      await mountForm(role, 'p1')
      expect(await screen.findByTestId('plan-refused')).toHaveTextContent("You don't have permission to do this. Ask the owner or an administrator.")
      expect(screen.getByRole('button', { name: /Save Changes/ })).toBeDisabled()
    })
  }

  it('an Org Admin edit changes the price directly; a refusal from the server is plain', async () => {
    const update = vi.spyOn(plansApi, 'updatePlan').mockRejectedValue(apiError(403, 'permission_denied'))
    await mountForm('orgAdmin', 'p1')
    fireEvent.change(screen.getByLabelText(/Price/), { target: { value: '6000' } })
    save()
    await waitFor(() => expect(update).toHaveBeenCalled())
    expect(update.mock.calls[0][1]).toMatchObject({ price: 6000 })
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive', description: "You don't have permission to do this. Ask the owner or an administrator." })))
  })

  it('price rules: a price change that would need approval sends only what changed', () => {
    const body = { name: 'A', price: 6000, joiningFee: 1500, securityFee: 0 }
    expect(withPriceRulesFor(body, 'DIRECT', plan)).toEqual(body)
    expect(withPriceRulesFor(body, 'REQUEST', plan)).toEqual({ name: 'A', price: 6000 })
    expect(withPriceRulesFor(body, 'OFF', plan)).toEqual({ name: 'A' })
  })
})

describe('Manage Pricing: checked at the plan\'s branch', () => {
  it('Owner, Org Admin and a Branch Manager at the plan\'s branch can add and edit options', async () => {
    for (const role of ['owner', 'orgAdmin', 'manager'] as const) {
      wrap(<ManagePricingPage />, role)
      await screen.findByTestId('pricing-options')
      expect(screen.getByRole('button', { name: /Add option/ })).toBeInTheDocument()
      expect(screen.queryByTestId('pricing-read-only')).not.toBeInTheDocument()
      cleanup(); vi.restoreAllMocks(); beforeEachAgain()
    }
  })

  it('a Branch Manager of another branch, a Branch Admin and Front Desk see the prices and no controls', async () => {
    const elsewhere = orgOf({ role: { key: 'MANAGER', name: 'Branch Manager', level: 60 }, scopeType: 'BRANCH', orgPermissions: [], branches: [{ id: 'branch-2', name: 'Downtown', permissions: MANAGER }] })
    ROLES.elsewhere = elsewhere
    for (const role of ['elsewhere', 'branchAdmin', 'frontDesk'] as const) {
      wrap(<ManagePricingPage />, role)
      await screen.findByTestId('pricing-options')
      expect(screen.getByTestId('pricing-read-only')).toHaveTextContent("You don't have permission to manage pricing for this plan's branch.")
      expect(screen.queryByRole('button', { name: /Add option/ })).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /Edit/ })).not.toBeInTheDocument()
      cleanup(); vi.restoreAllMocks(); beforeEachAgain()
    }
  })

  it('a 403 on an option write is said in plain words, not the server text', async () => {
    const create = vi.spyOn(pricingApi, 'createOption').mockRejectedValue(apiError(403, '', 'You do not have permission to manage pricing here'))
    wrap(<ManagePricingPage />, 'manager')
    await screen.findByTestId('pricing-options')
    fireEvent.click(screen.getByRole('button', { name: /Add option/ }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText(/name \*/i), { target: { value: '4 months' } })
    fireEvent.click(within(dialog).getByRole('combobox', { name: 'Duration' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Custom' }))
    fireEvent.change(within(dialog).getByLabelText(/length/i), { target: { value: '4' } })
    fireEvent.change(within(dialog).getByLabelText(/price/i), { target: { value: '7000' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add option' }))
    await waitFor(() => expect(create).toHaveBeenCalled())
    expect(await within(dialog).findByText("You don't have permission to manage pricing for this plan's branch.")).toBeInTheDocument()
  })
})

describe('no team context: closed, except for the account owner', () => {
  const noRecord = { ...ownerContext, organizations: [], needsContextSwitcher: false } as MyContext
  const mountNoContext = async (role: 'GYM_HOST' | 'MEMBER', context: 'none' | 'failed' | 'loading', node: React.ReactElement = <PlansPage />) => {
    auth.role = role
    const spy = vi.spyOn(meApi, 'getContext')
    if (context === 'none') spy.mockResolvedValue(ok(noRecord) as never)
    else if (context === 'failed') spy.mockRejectedValue(apiError(500, 'server_error'))
    else spy.mockReturnValue(new Promise(() => {}) as never)
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{node}</QueryClientProvider>)
    await screen.findByTestId('plan-card-p1')
  }
  const settled = () => new Promise((r) => setTimeout(r, 150))

  for (const context of ['none', 'failed'] as const) {
    it(`the account owner (GYM_HOST) with ${context === 'none' ? 'no organization record' : 'a context that could not be loaded'} is not locked out`, async () => {
      await mountNoContext('GYM_HOST', context)
      await waitFor(() => expect(screen.getAllByRole('button', { name: 'Create Plan' }).length).toBeGreaterThan(0))
      expect(names('p1')).toEqual(expect.arrayContaining(['Edit Plan', 'Hide from Travellers', 'Deactivate', 'Delete Plan']))
      expect(names('p1').join(' ')).not.toMatch(/needs approval/)
      expect(screen.queryByTestId('plans-read-only')).not.toBeInTheDocument()
    })
  }

  it('the owner can edit prices on the form with no organization record', async () => {
    auth.role = 'GYM_HOST'
    vi.spyOn(meApi, 'getContext').mockResolvedValue(ok(noRecord) as never)
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><PlanFormPage planId="p1" /></QueryClientProvider>)
    await waitFor(() => expect(screen.getByLabelText(/plan name/i)).toHaveValue('Monthly'))
    expect(screen.getByLabelText(/Price/)).not.toBeDisabled()
    expect(screen.queryByTestId('plan-refused')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save Changes' })).toBeEnabled()
  })

  it('someone who is not the owner and has no team context sees the plans and no controls', async () => {
    await mountNoContext('MEMBER', 'none')
    await settled()
    expect(screen.queryByRole('button', { name: 'Create Plan' })).not.toBeInTheDocument()
    expect(names('p1')).toEqual([])
  })

  it('a context that could not be loaded: no controls, and a plain note', async () => {
    await mountNoContext('MEMBER', 'failed')
    expect(await screen.findByTestId('plans-read-only')).toHaveTextContent("We couldn't load your permissions, so the plan controls are turned off. Reload the page to try again.")
    expect(screen.queryByRole('button', { name: 'Create Plan' })).not.toBeInTheDocument()
    expect(names('p1')).toEqual([])
  })

  it('while the context is still loading nothing is offered (no flash of controls)', async () => {
    await mountNoContext('MEMBER', 'loading')
    await settled()
    expect(screen.queryByRole('button', { name: 'Create Plan' })).not.toBeInTheDocument()
    expect(names('p1')).toEqual([])
  })

  it('the plan form cannot be saved without context, and says why when it failed to load', async () => {
    auth.role = 'MEMBER'
    vi.spyOn(meApi, 'getContext').mockRejectedValue(apiError(500, 'server_error'))
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><PlanFormPage planId="p1" /></QueryClientProvider>)
    await waitFor(() => expect(screen.getByLabelText(/plan name/i)).toHaveValue('Monthly'))
    expect(await screen.findByTestId('plan-refused')).toHaveTextContent("We couldn't load your permissions")
    expect(screen.getByRole('button', { name: 'Save Changes' })).toBeDisabled()
    expect(screen.getByLabelText(/Price/)).toBeDisabled()
  })

  it('Manage Pricing is read-only without context', async () => {
    auth.role = 'MEMBER'
    vi.spyOn(meApi, 'getContext').mockRejectedValue(apiError(500, 'server_error'))
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ManagePricingPage /></QueryClientProvider>)
    await screen.findByTestId('pricing-options')
    expect(await screen.findByTestId('pricing-read-only')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Add option/ })).not.toBeInTheDocument()
  })
})
