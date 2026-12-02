/**
 * NEW-402 / NEW-404: the Members list and the member detail must show the same Verified value and
 * join date. GET /organizations/me/members sends `isVerified` and `createdAt`; GET /users/:id sends
 * `isVerified` and `memberSince` (no `createdAt`), so the detail header read "Joined –".
 */
import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import MembersPage from '@/app/(dashboard)/gym/members/page'
import MemberDetailPage from '@/app/(dashboard)/gym/members/[id]/page'
import { organizationsApi } from '@/lib/api/organizations'
import { usersApi } from '@/lib/api/users'
import { subscriptionsApi } from '@/lib/api/subscriptions'
import { paymentsApi } from '@/lib/api/payments'
import { attendanceApi } from '@/lib/api/attendance'
import { formatDate } from '@/lib/utils'
import { ok } from '../fixtures/team'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn() }), useParams: () => ({ id: 'u1' }) }))
vi.mock('@/components/layout/header', () => ({ Header: () => <div /> }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/use-gym-access', () => ({ useGymAccess: () => ({ organization: null }) }))

const JOINED = '2026-12-02T09:00:00.000Z'
const account = { id: 'u1', fullName: 'Ayesha Khan', email: 'ayesha@example.test', phone: null, status: 'ACTIVE', isVerified: true }
const row = { ...account, createdAt: JOINED, membershipStatus: 'ACTIVE', subscriptionStatus: 'ACTIVE', planName: 'Monthly', endDate: '2027-01-01', branchName: 'Main' }
const detail = { ...account, role: 'MEMBER', memberSince: JOINED }

const wrap = (ui: React.ReactElement) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>)

beforeEach(() => {
  vi.spyOn(organizationsApi, 'getMembers').mockResolvedValue(ok({ members: [row] }) as never)
  vi.spyOn(organizationsApi, 'getBranches').mockResolvedValue(ok({ branches: [] }) as never)
  vi.spyOn(usersApi, 'getUser').mockResolvedValue(ok({ user: detail }) as never)
  vi.spyOn(subscriptionsApi, 'getStaffSubscriptions').mockResolvedValue(ok({ subscriptions: [] }) as never)
  vi.spyOn(paymentsApi, 'getPayments').mockResolvedValue(ok({ payments: [] }) as never)
  vi.spyOn(attendanceApi, 'getAttendance').mockResolvedValue(ok({ logs: [] }) as never)
})
afterEach(() => vi.restoreAllMocks())

describe('NEW-402: the two member screens agree', () => {
  it('the list shows Verified Yes and the join date', async () => {
    wrap(<MembersPage />)
    expect(await screen.findByText('Yes')).toBeInTheDocument()
    expect(screen.getByText(formatDate(JOINED))).toBeInTheDocument()
  })

  it('the detail header shows the Verified badge and the same join date', async () => {
    wrap(<MemberDetailPage />)
    expect(await screen.findByText(`Joined ${formatDate(JOINED)}`)).toBeInTheDocument()
    expect(screen.getByText('Verified')).toBeInTheDocument()
  })

  it('a list without the field shows a dash, never "No" (API not yet updated)', async () => {
    const { isVerified: _omitted, ...old } = row
    vi.spyOn(organizationsApi, 'getMembers').mockResolvedValue(ok({ members: [old] }) as never)
    wrap(<MembersPage />)
    expect(await screen.findByTestId('member-verified')).toHaveTextContent('—')
  })
})
