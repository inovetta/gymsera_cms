import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import MembersPage from '@/app/(dashboard)/gym/members/page'
import { organizationsApi } from '@/lib/api/organizations'
import { plansApi } from '@/lib/api/plans'
import { meApi, type MyContext } from '@/lib/api/me'
import { ok } from '../fixtures/team'
import { frontDeskContext, ownerContext, withPermissions } from '../fixtures/context'

/** NEW-434: the Members page offers "Sell family plan" to anyone holding members.create (the sidebar item needs family.view). */
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn() }) }))
vi.mock('@/components/layout/header', () => ({ Header: () => <div /> }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/use-auth', () => ({ useAuth: () => ({ user: { id: 'me', role: 'MEMBER' }, isPlatformAdmin: false, isGymHost: false }) }))
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver

beforeEach(() => {
  vi.spyOn(organizationsApi, 'getMembers').mockResolvedValue({ ...ok({ members: [] }), pagination: { total: 0, totalPages: 1 } } as never)
  vi.spyOn(organizationsApi, 'getMemberGenderSummary').mockResolvedValue(null as never)
  vi.spyOn(organizationsApi, 'getBranches').mockResolvedValue(ok({ branches: [{ id: 'branch-1', branchName: 'Uptown', timezone: 'Asia/Karachi' }] }) as never)
  vi.spyOn(organizationsApi, 'getMine').mockResolvedValue(ok({ organization: { status: 'ACTIVE' } }) as never)
  vi.spyOn(plansApi, 'getHostPlans').mockResolvedValue(ok({ plans: [] }) as never)
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

const mount = (ctx: MyContext) => {
  vi.spyOn(meApi, 'getContext').mockResolvedValue(ok(ctx) as never)
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MembersPage /></QueryClientProvider>)
}

describe('NEW-434: Sell family plan on the Members page', () => {
  it('a user with members.create sees the button, linking to the sale page', async () => {
    mount(withPermissions(frontDeskContext, ['members.view', 'members.create']))
    const link = await screen.findByTestId('sell-family-plan')
    expect(link).toHaveAttribute('href', '/gym/family/sell')
    expect(link).toHaveTextContent('Sell family plan')
  })

  it('the owner sees it too', async () => {
    mount(ownerContext)
    expect(await screen.findByTestId('sell-family-plan')).toBeInTheDocument()
  })

  it('without members.create there is no button', async () => {
    mount(withPermissions(frontDeskContext, ['members.view']))
    await screen.findByText('Members', { selector: 'h1, h2' })
    expect(screen.queryByTestId('sell-family-plan')).toBeNull()
  })
})
