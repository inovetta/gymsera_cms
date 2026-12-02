/**
 * NEW-400: saving a plan failed with "Some information you entered is invalid". The edit sent
 * `branchId`, which PATCH /membership-plans/:id does not declare (validate.strict refuses unknown
 * fields), and an empty Visit Limit was sent as 0 while the API requires an integer of at least 1.
 */
import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import PlansPage from '@/app/(dashboard)/gym/plans/page'
import { plansApi } from '@/lib/api/plans'
import { organizationsApi } from '@/lib/api/organizations'
import { ok } from '../fixtures/team'

vi.mock('@/components/layout/header', () => ({ Header: () => <div /> }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver
vi.mock('@/components/ui/dropdown-menu', () => ({
  DropdownMenu: ({ children }: any) => <div>{children}</div>,
  DropdownMenuTrigger: ({ children }: any) => <div>{children}</div>,
  DropdownMenuContent: ({ children }: any) => <div>{children}</div>,
  DropdownMenuItem: ({ children, onClick }: any) => <button onClick={onClick}>{children}</button>,
}))

// gymsera_be src/validators/membership-plans.validator.js: the body fields each route declares.
const UPDATE_FIELDS = ['name', 'description', 'durationType', 'durationValue', 'price', 'joiningFee', 'securityFee',
  'visitLimit', 'freezeLimitDays', 'isTrial', 'isPublic', 'status']
const CREATE_FIELDS = [...UPDATE_FIELDS.filter((f) => f !== 'status'), 'branchId']

const plan = {
  id: 'p1', businessId: 'g1', branchId: 'b1', branch: { branchName: 'Uptown' }, name: 'Monthly', description: '',
  durationType: 'MONTHLY', durationValue: 1, price: '5000.00', joiningFee: '0.00', securityFee: '0.00',
  visitLimit: null, freezeLimitDays: 0, isTrial: false, status: 'ACTIVE', isPublic: true, currency: 'PKR',
}
const other = { ...plan, id: 'p2', name: 'Yearly' }
const branches = [{ id: 'b1', branchName: 'Uptown', status: 'ACTIVE', currency: 'PKR' }]

let createPlan: ReturnType<typeof vi.spyOn>
let updatePlan: ReturnType<typeof vi.spyOn>
let plans: unknown[]

beforeEach(() => {
  plans = [plan, other]
  vi.spyOn(plansApi, 'getHostPlans').mockImplementation(async () => ok({ plans }) as never)
  vi.spyOn(organizationsApi, 'getBranches').mockResolvedValue(ok({ branches }) as never)
  createPlan = vi.spyOn(plansApi, 'createPlan').mockResolvedValue(ok({}) as never)
  updatePlan = vi.spyOn(plansApi, 'updatePlan').mockResolvedValue(ok({}) as never)
})
afterEach(() => vi.restoreAllMocks())

const mount = async () => {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><PlansPage /></QueryClientProvider>)
  await screen.findByTestId('plan-card-p1')
}
const openEdit = async () => {
  fireEvent.click(within(screen.getByTestId('plan-card-p1')).getByRole('button', { name: 'Edit Plan' }))
  return screen.findByRole('dialog')
}
const visitLimit = (dialog: HTMLElement) => within(dialog).getByLabelText(/visit limit/i)
/** The body as it goes on the wire: JSON drops `undefined`. */
const wire = (value: unknown) => JSON.parse(JSON.stringify(value))

describe('NEW-400: the plan form sends only what the route declares', () => {
  it('edits a branch-specific plan with an empty visit limit: no branchId, visit limit null', async () => {
    await mount()
    const dialog = await openEdit()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save Changes' }))
    await waitFor(() => expect(updatePlan).toHaveBeenCalled())
    const [id, payload] = updatePlan.mock.calls[0]
    expect(id).toBe('p1')
    const body = wire(payload)
    expect(body).not.toHaveProperty('branchId')
    expect(body.visitLimit).toBeNull()
    expect(Object.keys(body).filter((k) => !UPDATE_FIELDS.includes(k))).toEqual([])
  })

  it('clearing a visit limit on edit removes it', async () => {
    plans = [{ ...plan, visitLimit: 12 }, other]
    await mount()
    const dialog = await openEdit()
    expect(visitLimit(dialog)).toHaveValue(12)
    fireEvent.change(visitLimit(dialog), { target: { value: '' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save Changes' }))
    await waitFor(() => expect(updatePlan).toHaveBeenCalled())
    expect(wire(updatePlan.mock.calls[0][1]).visitLimit).toBeNull()
  })

  it('does not offer to change the branch of an existing plan', async () => {
    await mount()
    const dialog = await openEdit()
    expect(within(dialog).getByRole('combobox', { name: /branch/i })).toBeDisabled()
  })

  it('creates a plan with an empty visit limit: none is sent', async () => {
    await mount()
    fireEvent.click(screen.getByRole('button', { name: /create plan/i }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText(/plan name/i), { target: { value: 'Day Pass' } })
    fireEvent.change(visitLimit(dialog), { target: { value: '5' } })
    fireEvent.change(visitLimit(dialog), { target: { value: '' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create Plan' }))
    await waitFor(() => expect(createPlan).toHaveBeenCalled())
    const body = wire(createPlan.mock.calls[0][0])
    expect(body.visitLimit ?? null).toBeNull()
    expect(Object.keys(body).filter((k) => !CREATE_FIELDS.includes(k))).toEqual([])
  })

  it('a typed visit limit is sent as a number; 0 is stopped before sending', async () => {
    await mount()
    const dialog = await openEdit()
    fireEvent.change(visitLimit(dialog), { target: { value: '0' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save Changes' }))
    expect(await within(dialog).findByText('At least 1, or leave empty')).toBeInTheDocument()
    expect(updatePlan).not.toHaveBeenCalled()
    fireEvent.change(visitLimit(dialog), { target: { value: '8' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save Changes' }))
    await waitFor(() => expect(updatePlan).toHaveBeenCalled())
    expect(wire(updatePlan.mock.calls[0][1]).visitLimit).toBe(8)
  })
})
