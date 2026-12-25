import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import PlansPage from '@/app/(dashboard)/gym/plans/page'
import { plansApi } from '@/lib/api/plans'
import { organizationsApi } from '@/lib/api/organizations'
import { ok } from '../fixtures/team'

/**
 * NEW-405: "Edit Plan" was offered on an inactive (deleted) plan and the API answered "Plan not
 * found" (membership-plan.service.js#updatePlan looks for status ACTIVE). A deactivated plan
 * (status ACTIVE, isDeactivated) was labelled "Deactivate", so there was no "Activate" to press.
 */
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }))
vi.mock('@/components/layout/header', () => ({ Header: () => <div /> }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/use-auth', () => ({ useAuth: () => ({ user: { id: 'me', role: 'GYM_HOST' }, isPlatformAdmin: false, isGymHost: true }) })) // the account owner: with no team context the plan controls stay on for the owner only
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver
vi.mock('@/components/ui/dropdown-menu', () => ({
  DropdownMenu: ({ children }: any) => <div>{children}</div>,
  DropdownMenuTrigger: ({ children }: any) => <div>{children}</div>,
  DropdownMenuContent: ({ children }: any) => <div>{children}</div>,
  DropdownMenuItem: ({ children, onClick }: any) => <button onClick={onClick}>{children}</button>,
}))

const plan = (over: Record<string, unknown>) => ({
  businessId: 'g1', branchId: 'b1', durationType: 'MONTHLY', durationValue: 1, price: 5000, joiningFee: 0,
  securityFee: 0, freezeLimitDays: 0, isTrial: false, status: 'ACTIVE', isDeactivated: false, isPublic: true,
  currency: 'PKR', ...over,
})
const live = plan({ id: 'live', name: 'Monthly' })
const off = plan({ id: 'off', name: 'Paused', isDeactivated: true, isPublic: false })
const gone = plan({ id: 'gone', name: 'Old', status: 'INACTIVE', isPublic: false })

let toggle: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  vi.spyOn(plansApi, 'getHostPlans').mockResolvedValue(ok({ plans: [live, off, gone] }) as never)
  vi.spyOn(organizationsApi, 'getBranches').mockResolvedValue(ok({ branches: [{ id: 'b1', branchName: 'Uptown', status: 'ACTIVE' }] }) as never)
  toggle = vi.spyOn(plansApi, 'togglePlanStatus').mockResolvedValue(ok({}) as never)
})
afterEach(() => vi.restoreAllMocks())

const mount = async () => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PlansPage />
    </QueryClientProvider>
  )
  await screen.findByTestId('plan-card-live')
}
const card = (id: string) => within(screen.getByTestId(`plan-card-${id}`))

describe('NEW-405: actions on inactive plans', () => {
  it('a deleted plan offers no edit, status or delete action and reads Inactive', async () => {
    await mount()
    for (const name of ['Edit Plan', 'Activate', 'Deactivate', 'Delete Plan']) {
      expect(card('gone').queryByRole('button', { name })).not.toBeInTheDocument()
    }
    expect(card('gone').getByText(/inactive/i)).toBeInTheDocument()
  })

  it('a deactivated plan offers Activate, which calls the status route, and can still be edited', async () => {
    await mount()
    expect(card('off').queryByRole('button', { name: 'Deactivate' })).not.toBeInTheDocument()
    expect(card('off').getByRole('button', { name: 'Edit Plan' })).toBeInTheDocument()
    expect(card('off').getByText(/inactive/i)).toBeInTheDocument()
    fireEvent.click(card('off').getByRole('button', { name: 'Activate' }))
    await waitFor(() => expect(toggle).toHaveBeenCalledWith('off'))
  })

  it('an active plan keeps Edit and Deactivate', async () => {
    await mount()
    expect(card('live').getByRole('button', { name: 'Edit Plan' })).toBeInTheDocument()
    expect(card('live').getByRole('button', { name: 'Deactivate' })).toBeInTheDocument()
  })
})
