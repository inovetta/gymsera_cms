/**
 * NEW-434 (gymsera_be docs/changes/NEW-434.md): family plan pages and the error copy. Nothing ran against a server:
 * every call answers with the contract's shapes. The CMS prices nothing; it turns typed text into the body.
 */
import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within, cleanup, configure } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import FamilyPlansPage from '@/app/(dashboard)/gym/family/plans/page'
import FamilyPlanDetailPage from '@/app/(dashboard)/gym/family/plans/[id]/page'
import NewFamilyPlanPage from '@/app/(dashboard)/gym/family/plans/new/page'
import EditFamilyPlanPage from '@/app/(dashboard)/gym/family/plans/[id]/edit/page'
import { familyApi, type FamilyPlan } from '@/lib/api/family'
import { plansApi } from '@/lib/api/plans'
import { organizationsApi } from '@/lib/api/organizations'
import { meApi, type MyContext } from '@/lib/api/me'
import { FAMILY_ERROR_COPY, familyErrorMessage, fieldErrors, isFamilyRequote, FAMILY_FORBIDDEN } from '@/lib/family/errors'
import { resolveNotificationPath } from '@/lib/notifications/links'
import { ok } from '../fixtures/team'
import { frontDeskContext, withPermissions } from '../fixtures/context'

configure({ asyncUtilTimeout: 4000 })
const toast = vi.hoisted(() => vi.fn())
const push = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({ useParams: () => ({ id: 'fp1' }), usePathname: () => '/gym/family/plans', useRouter: () => ({ push }) }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/layout/header', () => ({ Header: () => <div /> }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/hooks/use-auth', () => ({ useAuth: () => ({ user: { id: 'me', role: 'MEMBER' }, isPlatformAdmin: false, isGymHost: false }) }))

const apiError = (status: number, code: string, extra: Record<string, unknown> = {}) => ({ response: { status, data: { code, message: 'raw server text', ...extra } } })
const av = <T,>(data: T) => ({ available: true as const, data: ok(data) })
const PLAN: FamilyPlan = {
  id: 'fp1', branchId: 'branch-1', name: 'Family of 4', pricingOptionId: 'po1', pricingMethod: 'PERCENT_BY_SIZE',
  pricingRules: [{ minMembers: 2, maxMembers: 4, percent: 80 }], capacity: 4, minMembers: 2, maxMembers: 4, allowUnderfilledActivation: true, status: 'ACTIVE',
}
const VIEWER = withPermissions(frontDeskContext, ['family.view'])
const MANAGER = withPermissions(frontDeskContext, ['family.view', 'family.manage'])

const mount = (node: React.ReactElement, context: MyContext = MANAGER) => {
  vi.spyOn(meApi, 'getContext').mockResolvedValue(ok(context) as never)
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>{node}</QueryClientProvider>)
}

beforeEach(() => {
  vi.spyOn(organizationsApi, 'getMine').mockResolvedValue(ok({ organization: { status: 'ACTIVE' } }) as never)
  vi.spyOn(plansApi, 'getHostPlans').mockResolvedValue(ok({ plans: [{ id: 'p1', name: 'Gold', pricingOptions: [
    { id: 'po1', membershipType: 'FAMILY', status: 'ACTIVE', displayName: 'Family 1 month', durationLabel: '1 month' },
    { id: 'po2', membershipType: 'INDIVIDUAL', status: 'ACTIVE', displayName: 'Single' },
    { id: 'po3', membershipType: 'FAMILY', status: 'INACTIVE', displayName: 'Old family' },
  ] }] }) as never)
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); toast.mockClear(); push.mockClear() })

describe('NEW-434: error copy', () => {
  it('has plain words for every code of the contract table', () => {
    const codes = ['family_not_found', 'family_member_not_found', 'verified_email_not_found', 'family_plan_not_found', 'family_capacity_reached', 'family_minimum_not_met',
      'family_payment_unverified', 'family_members_not_ready', 'family_slot_occupied', 'member_subscription_exists', 'family_member_identity_incomplete', 'family_already_active',
      'stale_quote', 'quote_amount_mismatch', 'invitation_expired', 'invitation_already_used', 'family_invitation_not_found', 'qr_member_inactive', 'consent_required',
      'desk_consent_note_required', 'contactless_identity_incomplete', 'family_price_size_missing', 'invitation_request_invalid']
    for (const code of codes) {
      expect(FAMILY_ERROR_COPY[code], code).toBeTruthy()
      expect(familyErrorMessage(apiError(409, code), 'fallback')).toBe(FAMILY_ERROR_COPY[code])
    }
  })
  it('falls back for 403 and unknown codes, and reads a quote refusal as a re-quote', () => {
    expect(familyErrorMessage(apiError(403, 'permission_denied'), 'x')).toBe(FAMILY_FORBIDDEN)
    expect(isFamilyRequote(apiError(409, 'stale_quote'))).toBe(true)
    expect(isFamilyRequote(apiError(409, 'quote_amount_mismatch'))).toBe(true)
    expect(isFamilyRequote(apiError(409, 'family_capacity_reached'))).toBe(false)
  })
  it('reads per-field validation errors from either details shape', () => {
    const list = apiError(422, 'validation_failed', { details: [{ field: 'capacity', message: 'Too big' }, { field: 'pricingRules[0].percent', message: 'Between 0 and 100' }] })
    expect(fieldErrors(list)).toEqual({ capacity: 'Too big', 'pricingRules[0].percent': 'Between 0 and 100' })
    const nested = { response: { status: 400, data: { error: { code: 'validation_failed', details: { errors: [{ field: 'name', message: 'Required' }] } } } } }
    expect(fieldErrors(nested)).toEqual({ name: 'Required' })
    expect(fieldErrors(apiError(409, 'stale_quote'))).toEqual({})
  })
  it('opens no CMS page for the traveller-only deep links and leaks no metadata', () => {
    expect(resolveNotificationPath('/traveler/family-invitations/i1', { qrToken: 'SECRET' })).toBeNull()
    expect(resolveNotificationPath('/traveler/families/f1')).toBeNull()
  })
  it('opens the family for the staff notification link', () => {
    expect(resolveNotificationPath('/host/families/f1', { qrToken: 'SECRET' })).toBe('/gym/family/f1')
  })
})

describe('NEW-434: family plan list and detail', () => {
  it('lists plans with a New button only for family.manage', async () => {
    vi.spyOn(familyApi, 'listPlans').mockResolvedValue(av({ plans: [PLAN] }) as never)
    mount(<FamilyPlansPage />)
    expect(await screen.findByTestId('family-plan-fp1')).toHaveTextContent('Family of 4')
    expect(screen.getByRole('link', { name: /New family plan/ })).toBeInTheDocument()
    cleanup()
    mount(<FamilyPlansPage />, VIEWER)
    expect(await screen.findByTestId('family-plan-fp1')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /New family plan/ })).not.toBeInTheDocument()
  })
  it('without family.view there is no list call at all', async () => {
    const list = vi.spyOn(familyApi, 'listPlans')
    mount(<FamilyPlansPage />, frontDeskContext)
    await waitFor(() => expect(screen.getByText(/View family memberships/i)).toBeInTheDocument())
    expect(list).not.toHaveBeenCalled()
  })
  it('a route the server does not have yet is a calm empty state', async () => {
    vi.spyOn(familyApi, 'listPlans').mockResolvedValue({ available: false })
    mount(<FamilyPlansPage />)
    expect(await screen.findByText('Family plans are not available yet')).toBeInTheDocument()
  })
  it('shows the rules as the server sent them', async () => {
    vi.spyOn(familyApi, 'getPlan').mockResolvedValue(av({ plan: PLAN, branch: { id: 'branch-1', name: 'Uptown' }, pricingOptions: [{ id: 'po1', displayName: 'Family 1 month' }] }) as never)
    mount(<FamilyPlanDetailPage />)
    expect(await screen.findByTestId('plan-rules')).toHaveTextContent('2–4 members: 80% of the option price')
    expect(screen.getByRole('link', { name: /Edit/ })).toHaveAttribute('href', '/gym/family/plans/fp1/edit')
  })
})

describe('NEW-434: family plan form (a full page)', () => {
  async function fillBasics() {
    fireEvent.change(await screen.findByLabelText('Name *'), { target: { value: 'Family of 4' } })
    await waitFor(() => expect(within(screen.getByLabelText('Pricing option *')).getByText(/Family 1 month/)).toBeInTheDocument())
    fireEvent.change(screen.getByLabelText('Pricing option *'), { target: { value: 'po1' } })
    fireEvent.change(screen.getByLabelText('Capacity *'), { target: { value: '4' } })
  }

  it('offers only active FAMILY pricing options', async () => {
    mount(<NewFamilyPlanPage />)
    const select = await screen.findByLabelText('Pricing option *')
    await waitFor(() => expect(within(select).getByText(/Family 1 month/)).toBeInTheDocument())
    expect(within(select).queryByText(/Single/)).not.toBeInTheDocument()
    expect(within(select).queryByText(/Old family/)).not.toBeInTheDocument()
  })

  it('creates a percent plan: text becomes numbers and optional sizes are left out when empty', async () => {
    const create = vi.spyOn(familyApi, 'createPlan').mockResolvedValue(ok({ plan: PLAN }) as never)
    mount(<NewFamilyPlanPage />)
    await fillBasics()
    fireEvent.change(screen.getByLabelText(/^From members/), { target: { value: '2' } })
    fireEvent.change(screen.getByLabelText(/^To members/), { target: { value: '4' } })
    fireEvent.change(screen.getByLabelText(/^Percent of the option price/), { target: { value: '80' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create family plan' }))
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1))
    expect(create.mock.calls[0][0]).toEqual({
      branchId: 'branch-1', name: 'Family of 4', pricingOptionId: 'po1', pricingMethod: 'PERCENT_BY_SIZE',
      pricingRules: [{ minMembers: 2, maxMembers: 4, percent: 80 }], capacity: 4, allowUnderfilledActivation: false, status: 'DRAFT',
    })
    await waitFor(() => expect(push).toHaveBeenCalledWith('/gym/family/plans/fp1'))
  })

  it('switching the method starts that method\'s rule rows, and the fixed package body carries unit strings', async () => {
    const create = vi.spyOn(familyApi, 'createPlan').mockResolvedValue(ok({ plan: PLAN }) as never)
    mount(<NewFamilyPlanPage />)
    await fillBasics()
    fireEvent.change(screen.getByLabelText('Pricing method *'), { target: { value: 'FIXED_PACKAGE_BY_SIZE_AND_DURATION' } })
    fireEvent.change(screen.getByLabelText(/^Members/), { target: { value: '3' } })
    fireEvent.change(screen.getByLabelText(/^Duration/), { target: { value: '1' } })
    fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '9000' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add a rule' }))
    expect(screen.getByTestId('rule-row-1')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Remove rule 2' }))
    fireEvent.click(screen.getByRole('button', { name: 'Create family plan' }))
    await waitFor(() => expect(create).toHaveBeenCalled())
    expect(create.mock.calls[0][0].pricingRules).toEqual([{ memberCount: 3, durationValue: 1, durationUnit: 'MONTH', amount: 9000 }])
  })

  it('primary plus additional: both amounts are sent as typed', async () => {
    const create = vi.spyOn(familyApi, 'createPlan').mockResolvedValue(ok({ plan: PLAN }) as never)
    mount(<NewFamilyPlanPage />)
    await fillBasics()
    fireEvent.change(screen.getByLabelText('Pricing method *'), { target: { value: 'PRIMARY_PLUS_PER_ADDITIONAL' } })
    fireEvent.change(screen.getByLabelText(/^Duration/), { target: { value: '3' } })
    fireEvent.change(screen.getByLabelText(/^Unit/), { target: { value: 'MONTH' } })
    fireEvent.change(screen.getByLabelText(/^Payer amount/), { target: { value: '5000' } })
    fireEvent.change(screen.getByLabelText(/^Each additional member/), { target: { value: '2500.5' } })
    fireEvent.change(screen.getByLabelText('Minimum members'), { target: { value: '2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create family plan' }))
    await waitFor(() => expect(create).toHaveBeenCalled())
    expect(create.mock.calls[0][0]).toMatchObject({ pricingMethod: 'PRIMARY_PLUS_PER_ADDITIONAL', minMembers: 2, pricingRules: [{ durationValue: 3, durationUnit: 'MONTH', primaryAmount: 5000, perAdditionalAmount: 2500.5 }] })
  })

  it('shows each server validation message under its own field and rule row', async () => {
    vi.spyOn(familyApi, 'createPlan').mockRejectedValue(apiError(422, 'validation_failed', { details: [
      { field: 'capacity', message: 'Capacity must be 200 or less' },
      { field: 'pricingRules[0].percent', message: 'Percent must be between 0 and 100' },
      { field: 'minMembers', message: 'Minimum is larger than capacity' },
    ] }))
    mount(<NewFamilyPlanPage />)
    await fillBasics()
    fireEvent.change(screen.getByLabelText(/^From members/), { target: { value: '2' } })
    fireEvent.change(screen.getByLabelText(/^To members/), { target: { value: '4' } })
    fireEvent.change(screen.getByLabelText(/^Percent of the option price/), { target: { value: '180' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create family plan' }))
    expect(await screen.findByTestId('error-capacity')).toHaveTextContent('Capacity must be 200 or less')
    expect(screen.getByTestId('rule-error-0-percent')).toHaveTextContent('Percent must be between 0 and 100')
    expect(screen.getByTestId('error-minMembers')).toHaveTextContent('Minimum is larger than capacity')
    expect(screen.getByTestId('save-error')).toBeInTheDocument()
  })

  it('shows a refused option as words, not a code', async () => {
    vi.spyOn(familyApi, 'createPlan').mockRejectedValue(apiError(409, 'family_price_size_missing'))
    mount(<NewFamilyPlanPage />)
    await fillBasics()
    fireEvent.change(screen.getByLabelText(/^From members/), { target: { value: '2' } })
    fireEvent.change(screen.getByLabelText(/^To members/), { target: { value: '4' } })
    fireEvent.change(screen.getByLabelText(/^Percent of the option price/), { target: { value: '80' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create family plan' }))
    expect(await screen.findByTestId('save-error')).toHaveTextContent(FAMILY_ERROR_COPY.family_price_size_missing)
  })

  it('cannot be sent until the rules are filled', async () => {
    mount(<NewFamilyPlanPage />)
    await fillBasics()
    expect(screen.getByRole('button', { name: 'Create family plan' })).toBeDisabled()
  })

  it('without family.manage the form is closed', async () => {
    const create = vi.spyOn(familyApi, 'createPlan')
    mount(<NewFamilyPlanPage />, VIEWER)
    expect(await screen.findByText(/permission to manage family plans/)).toBeInTheDocument()
    expect(create).not.toHaveBeenCalled()
  })

  it('edit loads the plan, sends no branchId and keeps blank sizes out', async () => {
    vi.spyOn(familyApi, 'getPlan').mockResolvedValue(av({ plan: { ...PLAN, minMembers: null, maxMembers: null } }) as never)
    const update = vi.spyOn(familyApi, 'updatePlan').mockResolvedValue(ok({ plan: PLAN }) as never)
    mount(<EditFamilyPlanPage />)
    expect(await screen.findByDisplayValue('Family of 4')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Name *'), { target: { value: 'Family of four' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(update).toHaveBeenCalled())
    const [id, body] = update.mock.calls[0]
    expect(id).toBe('fp1')
    expect(body).not.toHaveProperty('branchId')
    expect(body).not.toHaveProperty('minMembers')
    expect(body).toMatchObject({ name: 'Family of four', pricingRules: [{ minMembers: 2, maxMembers: 4, percent: 80 }], capacity: 4 })
  })
})
