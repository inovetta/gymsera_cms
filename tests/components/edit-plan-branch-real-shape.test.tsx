/**
 * Edit Plan, real API shape. GET /membership-plans/host returns bare plan rows
 * ({ id, branchId | null, ... }, NO nested `branch`), and GET branches may answer after the plans.
 * The disabled Branch field must read the plan's branch name (or Gym-wide), never the placeholder.
 */
import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, waitFor, act } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { PlanFormPage } from '@/components/features/plans/plan-form-page'
import { plansApi } from '@/lib/api/plans'
import { organizationsApi } from '@/lib/api/organizations'
import { ok } from '../fixtures/team'

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useParams: () => ({ id: 'p1' }) }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/layout/header', () => ({ Header: () => <div /> }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))

const BRANCH = '4c1f0a52-1111-4a8e-9c1d-aaaaaaaaaaaa'
// The server's plan row: branchId is a plain column, there is no `branch` object.
const row = (branchId: string | null) => ({
  id: 'p1', businessId: 'g1', branchId, name: 'Plus', durationType: 'MONTHLY', durationValue: 1, price: '4000.00',
  joiningFee: '0.00', securityFee: '0.00', freezeLimitDays: 0, isTrial: false, status: 'ACTIVE', isPublic: true, currency: 'PKR',
})
const wrap = () =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><PlanFormPage planId="p1" /></QueryClientProvider>)
const branchField = () => screen.getByLabelText(/^\s*branch/i)
afterEach(() => vi.restoreAllMocks())

describe('Edit Plan: branch field with the real response shape', () => {
  let releaseBranches: () => void
  beforeEach(() => {
    vi.spyOn(organizationsApi, 'getBranches').mockImplementation(
      () => new Promise((res) => { releaseBranches = () => res(ok({ branches: [{ id: BRANCH, branchName: 'Uptown', status: 'ACTIVE', currency: 'PKR' }] }) as never) }),
    )
  })

  it('branch plan, branches answer AFTER the plans: shows the branch name, never the placeholder', async () => {
    vi.spyOn(plansApi, 'getHostPlans').mockResolvedValue(ok({ plans: [row(BRANCH)] }) as never)
    wrap()
    await waitFor(() => expect(branchField()).toBeDisabled())
    await act(async () => { await new Promise((r) => setTimeout(r, 20)) })
    expect((branchField() as HTMLInputElement).value).not.toMatch(/gym-wide/i)
    await act(async () => { releaseBranches() })
    await waitFor(() => expect(branchField()).toHaveValue('Uptown'))
    expect((branchField() as HTMLInputElement).value).not.toMatch(/loading branch/i)
    expect((branchField() as HTMLInputElement).value).not.toMatch(/gym-wide/i)
  })

  it('gym-wide plan (branchId null) shows Gym-wide', async () => {
    vi.spyOn(plansApi, 'getHostPlans').mockResolvedValue(ok({ plans: [row(null)] }) as never)
    wrap()
    await act(async () => { releaseBranches() })
    await waitFor(() => expect((branchField() as HTMLInputElement).value).toMatch(/gym-wide/i))
  })
})
