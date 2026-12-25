/**
 * Edit Plan: the disabled Branch field shows the plan's real branch, Gym-wide only for a
 * gym-wide plan, and saving never sends a branch.
 */
import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { PlanFormPage } from '@/components/features/plans/plan-form-page'
import { plansApi } from '@/lib/api/plans'
import { organizationsApi } from '@/lib/api/organizations'
import { ok } from '../fixtures/team'

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver
const push = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, replace: vi.fn() }), useParams: () => ({ id: 'p1' }) }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/layout/header', () => ({ Header: () => <div /> }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/use-auth', () => ({ useAuth: () => ({ user: { id: 'me', role: 'GYM_HOST' }, isPlatformAdmin: false, isGymHost: true }) })) // the account owner: with no team context the plan controls stay on for the owner only

const base = {
  id: 'p1', businessId: 'g1', name: 'Premium', durationType: 'MONTHLY', durationValue: 1, price: '4000.00',
  joiningFee: '0.00', securityFee: '0.00', freezeLimitDays: 0, isTrial: false, status: 'ACTIVE', isPublic: true, currency: 'PKR',
}
let plans: unknown[]
let branches: unknown[]
beforeEach(() => {
  push.mockClear()
  branches = [{ id: 'b1', branchName: 'Uptown', status: 'ACTIVE', currency: 'PKR' }]
  vi.spyOn(plansApi, 'getHostPlans').mockImplementation(async () => ok({ plans: [...plans, { ...base, id: 'other', branchId: null }] }) as never)
  vi.spyOn(organizationsApi, 'getBranches').mockImplementation(async () => ok({ branches }) as never)
})
afterEach(() => vi.restoreAllMocks())

const wrap = (ui: React.ReactElement) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>{ui}</QueryClientProvider>)
const branchField = () => screen.getByLabelText(/^\s*branch/i)

describe('Edit Plan: branch display', () => {
  it('a branch plan shows its branch name, disabled', async () => {
    plans = [{ ...base, branchId: 'b1' }]
    wrap(<PlanFormPage planId="p1" />)
    await waitFor(() => expect(branchField()).toHaveValue('Uptown'))
    expect((branchField() as HTMLInputElement).value).not.toMatch(/gym-wide/i)
    expect(branchField()).toBeDisabled()
  })

  it('a branch plan whose branch is not in the branch list still does not read Gym-wide', async () => {
    branches = []
    plans = [{ ...base, branchId: 'b9', branch: { id: 'b9', branchName: 'Old Town' } }]
    wrap(<PlanFormPage planId="p1" />)
    await waitFor(() => expect(branchField()).toHaveValue('Old Town'))
    expect((branchField() as HTMLInputElement).value).not.toMatch(/gym-wide/i)
  })

  it('a gym-wide plan shows Gym-wide', async () => {
    plans = [{ ...base, branchId: null }]
    wrap(<PlanFormPage planId="p1" />)
    await waitFor(() => expect((branchField() as HTMLInputElement).value).toMatch(/gym-wide/i))
  })

  it('saving a branch plan never sends branchId', async () => {
    plans = [{ ...base, branchId: 'b1' }]
    const update = vi.spyOn(plansApi, 'updatePlan').mockResolvedValue(ok({ plan: base }) as never)
    wrap(<PlanFormPage planId="p1" />)
    await waitFor(() => expect(branchField()).toHaveValue('Uptown'))
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }))
    await waitFor(() => expect(update).toHaveBeenCalled())
    expect(update.mock.calls[0][1]).not.toHaveProperty('branchId')
  })
})
