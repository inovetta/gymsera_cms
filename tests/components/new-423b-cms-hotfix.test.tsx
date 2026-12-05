import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import MemberDetailPage from '@/app/(dashboard)/gym/members/[id]/page'
import { RecordCollectionDialog } from '@/components/features/payments/record-collection-dialog'
import { RequestCollectedDialog } from '@/components/features/payments/request-collected-dialog'
import { usersApi } from '@/lib/api/users'
import { subscriptionsApi } from '@/lib/api/subscriptions'
import { paymentsApi } from '@/lib/api/payments'
import { approvalsApi } from '@/lib/api/approvals'
import { attendanceApi } from '@/lib/api/attendance'
import { organizationsApi } from '@/lib/api/organizations'
import { ledgerApi } from '@/lib/api/ledger'
import { meApi, MyContext } from '@/lib/api/me'
import { formatDate } from '@/lib/utils'
import MembersPage from '@/app/(dashboard)/gym/members/page'
import { enrollCollectionFields } from '@/lib/members/enroll-collection'
import { ok } from '../fixtures/team'
import { frontDeskContext, ownerContext, withPermissions } from '../fixtures/context'

/**
 * NEW-423b against gymsera_be f3383ed: one-step "Collect and verify", cash noted on a request sent
 * for approval, and the member's Payments tab for people who are not the owner.
 */
vi.mock('next/navigation', () => ({ useParams: () => ({ id: 'u1' }), useRouter: () => ({ push: vi.fn(), back: vi.fn() }) }))
vi.mock('@/components/layout/header', () => ({ Header: () => <div /> }))
const { toast } = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/hooks/use-auth', () => ({
  useAuth: () => ({ user: { id: 'me', role: 'MEMBER' }, isPlatformAdmin: false, isGymHost: false }),
}))

const mount = (node: React.ReactElement, context: MyContext) => {
  vi.spyOn(meApi, 'getContext').mockResolvedValue(ok(context) as never)
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      {node}
    </QueryClientProvider>
  )
}

beforeEach(() => {
  vi.spyOn(organizationsApi, 'getMine').mockResolvedValue(ok({ organization: { status: 'ACTIVE' } }) as never)
  vi.spyOn(ledgerApi, 'today').mockResolvedValue(ok({ businessDate: '2026-12-05', ledgerDay: { status: 'OPEN' } }) as never)
})
afterEach(() => { vi.restoreAllMocks(); toast.mockClear() })

describe('Collect and verify', () => {
  const payment = { id: 'pay-1', amount: 1000, method: 'BANK_TRANSFER', currency: 'PKR', branchId: 'branch-1' } as never
  const open = (context: MyContext) => mount(<RecordCollectionDialog payment={payment} onClose={vi.fn()} />, context)

  it('collects and then verifies in one click for someone with payments.verify', async () => {
    const action = vi.spyOn(paymentsApi, 'paymentAction').mockResolvedValue(ok({}) as never)
    open(withPermissions(frontDeskContext, ['payments.record', 'payments.verify']))
    fireEvent.click(await screen.findByRole('button', { name: 'Collect and verify' }))
    await waitFor(() => expect(action).toHaveBeenCalledTimes(2))
    expect(action.mock.calls).toEqual([
      ['pay-1', { action: 'collect', method: 'BANK_TRANSFER' }],
      ['pay-1', { action: 'verify' }],
    ])
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'Collected and verified' }))
  })

  it('offers no verify action to someone who may only record', async () => {
    open(frontDeskContext)
    expect(await screen.findByRole('button', { name: 'Record collection' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /verify/i })).not.toBeInTheDocument()
  })

  it('says the money is awaiting verification when only the verify is refused', async () => {
    vi.spyOn(paymentsApi, 'paymentAction')
      .mockResolvedValueOnce(ok({}) as never)
      .mockRejectedValueOnce({ response: { status: 409, data: { message: 'No.' } } })
    open(withPermissions(frontDeskContext, ['payments.record', 'payments.verify']))
    fireEvent.click(await screen.findByRole('button', { name: 'Collect and verify' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Collected, but not verified' })))
  })
})

describe('Cash already taken for a request sent for approval', () => {
  it('marks the request collected with the method received', async () => {
    const collect = vi.spyOn(approvalsApi, 'collect').mockResolvedValue(ok({}) as never)
    mount(<RequestCollectedDialog request={{ requestId: 'req-1', name: 'Ali Raza' }} onClose={vi.fn()} />, frontDeskContext)
    fireEvent.click(await screen.findByRole('button', { name: 'Yes, mark as collected' }))
    await waitFor(() => expect(collect).toHaveBeenCalledWith('req-1', 'CASH'))
  })
})

describe('Member detail', () => {
  let list: ReturnType<typeof vi.spyOn>
  const row = (id: string, createdAt: string) => ({ id, paymentFor: 'MEMBERSHIP', amount: 1000, method: 'CASH', status: 'COMPLETED', createdAt })
  beforeEach(() => {
    vi.spyOn(usersApi, 'getUser').mockResolvedValue(ok({ user: { id: 'u1', fullName: 'Ali Raza', status: 'ACTIVE' } }) as never)
    vi.spyOn(subscriptionsApi, 'getStaffSubscriptions').mockResolvedValue(ok({ subscriptions: [] }) as never)
    vi.spyOn(attendanceApi, 'getAttendance').mockResolvedValue(ok({ logs: [] }) as never)
    list = vi.spyOn(paymentsApi, 'getPayments').mockResolvedValue(ok({ payments: [row('p1', '2026-12-01T10:00:00.000Z')] }) as never)
  })
  const openPayments = async () => {
    const tab = await screen.findByRole('tab', { name: 'Payments' })
    fireEvent.mouseDown(tab, { button: 0 })
  }

  it('a team member asks for the payments of their own branch', async () => {
    mount(<MemberDetailPage />, withPermissions(frontDeskContext, ['payments.view']))
    await openPayments()
    expect(await screen.findByText('MEMBERSHIP')).toBeInTheDocument()
    expect(list).toHaveBeenCalledWith({ userId: 'u1', branchId: 'branch-1', limit: 10 })
    expect(list).not.toHaveBeenCalledWith({ userId: 'u1', limit: 10 })
  })

  it('the owner asks once for every branch', async () => {
    mount(<MemberDetailPage />, ownerContext)
    await openPayments()
    await waitFor(() => expect(list).toHaveBeenCalledWith({ userId: 'u1', limit: 10 }))
    expect(list).toHaveBeenCalledTimes(1)
  })

  it('shows no contact icon row when the server sends no email', async () => {
    mount(<MemberDetailPage />, ownerContext)
    await screen.findByRole('tab', { name: 'Payments' })
    expect(document.querySelector('.lucide-mail')).toBeNull()
  })
})

describe('formatDate', () => {
  it('shows a date without a time as that calendar day', () => {
    expect(formatDate('2026-12-05')).toBe('Dec 05, 2026')
    expect(formatDate('2026-01-01')).toBe('Jan 01, 2026')
  })
})

describe('Add Member by someone who may add directly but not verify (server ffb2df8)', () => {
  const org = (extra: string[]) => withPermissions(frontDeskContext, extra).organizations[0]

  it('says the money is collected, with the method received, so it is not recorded as Verified', () => {
    expect(enrollCollectionFields(org(['members.create.direct']), 'branch-1', 'BANK_TRANSFER'))
      .toEqual({ paymentMethod: 'BANK_TRANSFER', paymentCollected: true })
  })

  it('adds nothing for someone who may verify, or whose Add Member is only a request', () => {
    expect(enrollCollectionFields(org(['members.create.direct', 'payments.verify']), 'branch-1', 'CASH')).toEqual({})
    expect(enrollCollectionFields(ownerContext.organizations[0], 'branch-1', 'CASH')).toEqual({})
    expect(enrollCollectionFields(org([]), 'branch-1', 'CASH')).toEqual({})
  })
})

describe('Members list', () => {
  const list = () => vi.spyOn(organizationsApi, 'getMembers').mockResolvedValue(ok({ members: [] }) as never)

  it('names the branch of someone who works at one, so the server sends contacts', async () => {
    const get = list()
    mount(<MembersPage />, withPermissions(frontDeskContext, ['members.view']))
    await waitFor(() => expect(get).toHaveBeenCalledWith(expect.objectContaining({ branchId: 'branch-1' })))
  })

  it('names no branch for the owner', async () => {
    const get = list()
    vi.spyOn(organizationsApi, 'getBranches').mockResolvedValue(ok({ branches: [] }) as never)
    mount(<MembersPage />, ownerContext)
    await waitFor(() => expect(get).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 50))
    expect(get.mock.calls.every(([p]) => !p?.branchId)).toBe(true)
  })
})
