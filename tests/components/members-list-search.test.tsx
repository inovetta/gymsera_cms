import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import MembersPage from '@/app/(dashboard)/gym/members/page'
import { organizationsApi } from '@/lib/api/organizations'
import { plansApi } from '@/lib/api/plans'
import { meApi } from '@/lib/api/me'
import { ok } from '../fixtures/team'
import { ownerContext } from '../fixtures/context'

/**
 * Members list: one search box finds people by name, phone or email (the server's `q`), no-contact members
 * included; a member number shows only when the server sends one.
 */
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn() }), useParams: () => ({}) }))
vi.mock('@/components/layout/header', () => ({ Header: () => <div /> }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/use-auth', () => ({ useAuth: () => ({ user: { id: 'me', role: 'MEMBER' }, isPlatformAdmin: false, isGymHost: false }) }))
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver

const base = { status: 'ACTIVE', membershipStatus: 'ACTIVE', planName: 'Monthly', endDate: '2027-01-08', branchName: 'Uptown', createdAt: '2026-01-01' }
let rows: Record<string, unknown>[]
let list: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  rows = [
    { id: 'u1', fullName: 'Ali Raza', email: 'ali@example.com', phone: '+923001112233', ...base },
    { id: 'u2', fullName: 'Bashir Khan', email: null, noContact: true, phone: null, ...base },
  ]
  list = vi.spyOn(organizationsApi, 'getMembers').mockImplementation((async () => ({ ...ok({ members: rows }), pagination: { total: rows.length, totalPages: 1 } })) as never)
  vi.spyOn(organizationsApi, 'getMemberGenderSummary').mockResolvedValue(null)
  vi.spyOn(organizationsApi, 'getBranches').mockResolvedValue(ok({ branches: [{ id: 'branch-1', branchName: 'Uptown', timezone: 'Asia/Karachi' }] }) as never)
  vi.spyOn(organizationsApi, 'getMine').mockResolvedValue(ok({ organization: { status: 'ACTIVE' } }) as never)
  vi.spyOn(plansApi, 'getHostPlans').mockResolvedValue(ok({ plans: [] }) as never)
  vi.spyOn(meApi, 'getContext').mockResolvedValue(ok(ownerContext) as never)
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

const mount = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
    <MembersPage />
  </QueryClientProvider>,
)
const search = () => screen.getByRole('textbox', { name: /search/i }) as HTMLInputElement
const lastQuery = () => (list.mock.calls.at(-1)?.[0] ?? {}) as { q?: string; page?: number }

describe('Members search', () => {
  it('says what it finds: name, phone or email', async () => {
    mount()
    await screen.findByText('Ali Raza')
    expect(search().placeholder).toMatch(/name.*phone.*email/i)
  })

  for (const [what, text] of [['a name', 'Bashir'], ['a phone number', '+92300111'], ['an email', 'ali@example.com']] as const) {
    it(`sends ${what} to the server exactly as typed (the server matches it), from page 1`, async () => {
      mount()
      await screen.findByText('Ali Raza')
      fireEvent.change(search(), { target: { value: text } })
      await waitFor(() => expect(lastQuery().q).toBe(text))
      expect(lastQuery().page).toBe(1)
    })
  }

  it('a member with no contact is found by name and shows as no contact', async () => {
    rows = [rows[1]]
    mount()
    fireEvent.change(await screen.findByRole('textbox', { name: /search/i }), { target: { value: 'Bashir' } })
    expect(await screen.findByText('Bashir Khan')).toBeInTheDocument()
    expect(screen.getAllByTestId('no-contact-badge')).toHaveLength(1)
  })

  it('the empty result names what was searched for', async () => {
    mount()
    await screen.findByText('Ali Raza')
    rows = []
    fireEvent.change(search(), { target: { value: 'Nobody' } })
    expect(await screen.findByText(/No members matching "Nobody"/)).toBeInTheDocument()
  })
})

describe('Member number', () => {
  it('shows a Member no. column only when the server sends one', async () => {
    rows = rows.map((r, i) => ({ ...r, memberNumber: `M-00${i + 1}` }))
    mount()
    await screen.findByText('Ali Raza')
    expect(screen.getByRole('columnheader', { name: 'Member no.' })).toBeInTheDocument()
    expect(screen.getByText('M-001')).toBeInTheDocument()
    expect(screen.getByText('M-002')).toBeInTheDocument()
  })

  it('shows nothing, and invents nothing, when the server sends none', async () => {
    mount()
    await screen.findByText('Ali Raza')
    expect(screen.queryByRole('columnheader', { name: 'Member no.' })).not.toBeInTheDocument()
  })
})
