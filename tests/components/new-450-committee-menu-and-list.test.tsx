import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, within, fireEvent, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Sidebar } from '@/components/layout/sidebar'
import MyCommitteePage from '@/app/(dashboard)/gym/committee/page'
import { committeesApi } from '@/lib/api/committees'
import apiClient from '@/lib/api/client'
import { meApi, MyContext } from '@/lib/api/me'
import { approvalsApi } from '@/lib/api/approvals'
import { organizationsApi } from '@/lib/api/organizations'
import { apiError, ok } from '../fixtures/team'
import { branchManagerContext, orgAdminContext, ownerContext, plainMemberContext, withPermissions } from '../fixtures/context'
import { archivedCommittee, committee } from '../fixtures/committee'

const push = vi.fn()
vi.mock('next/navigation', () => ({ usePathname: () => '/dashboard', useRouter: () => ({ push, replace: vi.fn() }) }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/layout/header', () => ({ Header: () => <div data-testid="header" /> }))

let accountRole = 'MEMBER'
vi.mock('@/hooks/use-auth', () => ({
  useAuth: () => ({
    user: { id: 'user-1', fullName: 'Test Person', role: accountRole },
    logout: vi.fn(),
    isPlatformAdmin: accountRole === 'PLATFORM_ADMIN',
    isGymHost: accountRole === 'GYM_HOST',
    isBranchManager: false,
  }),
}))

let list: ReturnType<typeof vi.spyOn>
let create: ReturnType<typeof vi.spyOn>

const show = (ui: React.ReactElement, context: MyContext) => {
  vi.spyOn(meApi, 'getContext').mockResolvedValue(ok(context) as never)
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>)
}

const asOwner = () => {
  accountRole = 'GYM_HOST'
  vi.spyOn(organizationsApi, 'getMine').mockResolvedValue(ok({ organization: { status: 'ACTIVE' }, subscription: null }) as never)
}

const type = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const valueOf = (label: RegExp) => (screen.getByLabelText(label) as HTMLInputElement).value

beforeEach(() => {
  accountRole = 'MEMBER'
  push.mockClear()
  vi.spyOn(organizationsApi, 'getMine').mockRejectedValue(apiError(403, 'Forbidden'))
  vi.spyOn(approvalsApi, 'list').mockResolvedValue(ok([]) as never)
  list = vi.spyOn(committeesApi, 'list').mockResolvedValue(ok({ committees: [committee] }) as never)
  create = vi.spyOn(committeesApi, 'create').mockResolvedValue(ok({ committee }) as never)
})
afterEach(() => vi.restoreAllMocks())

describe('NEW-450: the My Committee menu entry follows committee.manage', () => {
  const links = async () => {
    await screen.findByRole('link', { name: 'Dashboard' })
    await new Promise((r) => setTimeout(r, 50))
    return within(screen.getAllByRole('navigation')[0]).getAllByRole('link').map((a) => a.getAttribute('href'))
  }

  it('the owner sees it', async () => {
    asOwner()
    show(<Sidebar />, ownerContext)
    expect(await links()).toContain('/gym/committee')
  })

  it.each([
    ['an org admin', orgAdminContext],
    ['a branch manager', branchManagerContext],
    ['a plain member', plainMemberContext],
    // The permission is organization-wide: a grant at one branch opens nothing.
    ['someone granted it at one branch only', withPermissions(branchManagerContext, ['committee.manage'])],
  ])('%s does not see it', async (_who, context) => {
    show(<Sidebar />, context)
    expect(await links()).not.toContain('/gym/committee')
  })

  it('a role granted it across the organization sees it', async () => {
    const granted: MyContext = {
      ...orgAdminContext,
      organizations: [{ ...orgAdminContext.organizations[0], orgPermissions: ['committee.manage'] }],
    }
    show(<Sidebar />, granted)
    expect(await links()).toContain('/gym/committee')
  })

  it('a platform admin does not see it', async () => {
    accountRole = 'PLATFORM_ADMIN'
    show(<Sidebar />, ownerContext)
    expect(await links()).not.toContain('/gym/committee')
  })
})

describe('NEW-450: the committee list', () => {
  it.each([
    ['an org admin', 'MEMBER', orgAdminContext],
    ['a platform admin', 'PLATFORM_ADMIN', ownerContext],
  ])('%s opening the URL gets "no access" and no committee call is made', async (_who, role, context) => {
    accountRole = role
    show(<MyCommitteePage />, context)
    expect(await screen.findByTestId('no-access')).toBeInTheDocument()
    expect(list).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: /add committee/i })).not.toBeInTheDocument()
  })

  it('shows progress, next due, net position and overdue in Rs; archived ones only when asked', async () => {
    asOwner()
    show(<MyCommitteePage />, ownerContext)
    const card = await screen.findByTestId('committee-com-1')
    expect(card).toHaveTextContent('1 of 5 rounds paid')
    expect(card).toHaveTextContent(/Rs\s?5,999\.50 on 3 Nov 2026/)
    expect(card).toHaveTextContent(/Rs\s?17,000\.50 more paid than received/)
    expect(card).toHaveTextContent('1 overdue')
    expect(within(card).getByRole('link', { name: 'Market committee' })).toHaveAttribute('href', '/gym/committee/com-1')
    expect(screen.queryByText('Old committee')).not.toBeInTheDocument()
    expect(list).toHaveBeenLastCalledWith(false)

    list.mockResolvedValue(ok({ committees: [committee, archivedCommittee] }) as never)
    fireEvent.click(screen.getByLabelText(/show archived/i))
    expect(await screen.findByText('Old committee')).toBeInTheDocument()
    expect(list).toHaveBeenLastCalledWith(true)
  })

  it('an empty list explains the page in one line', async () => {
    asOwner()
    list.mockResolvedValue(ok({ committees: [] }) as never)
    show(<MyCommitteePage />, ownerContext)
    expect(await screen.findByText('No committees yet')).toBeInTheDocument()
    expect(screen.getAllByText(/BC or kisht/).length).toBeGreaterThan(0)
  })

  it('a failed load shows the error with Retry, not an empty list', async () => {
    asOwner()
    list.mockRejectedValue(apiError(500, 'Server error'))
    show(<MyCommitteePage />, ownerContext)
    expect(await screen.findByTestId('error-state')).toBeInTheDocument()
    expect(screen.queryByText('No committees yet')).not.toBeInTheDocument()
  })
})

describe('NEW-450: adding a committee', () => {
  const openForm = async () => {
    asOwner()
    list.mockResolvedValue(ok({ committees: [] }) as never)
    show(<MyCommitteePage />, ownerContext)
    await screen.findByText('No committees yet')
    fireEvent.click(screen.getAllByRole('button', { name: /add committee/i })[0])
    await screen.findByRole('dialog')
  }
  const submit = () => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^add committee$/i }))

  const fill = () => {
    type(/^name/i, '  Market committee ')
    type(/i pay each round/i, '2,500.50')
    type(/participants/i, '10')
    type(/start date/i, '2026-12-15')
    type(/my payout round/i, '4')
  }

  it('fills the expected payout (amount x participants) and the due day, then sends every field', async () => {
    await openForm()
    fill()
    expect(valueOf(/expected payout/i)).toBe('25005')
    expect(valueOf(/due day of the month/i)).toBe('15')
    submit()
    await waitFor(() => expect(create).toHaveBeenCalled())
    expect(create.mock.calls[0][0]).toEqual({
      name: 'Market committee',
      roundAmount: '2500.50',
      participants: 10,
      frequency: 'monthly',
      startDate: '2026-12-15',
      dueDay: 15,
      payoutTurn: 4,
      expectedPayoutAmount: '25005.00',
      notes: '',
    })
    await waitFor(() => expect(push).toHaveBeenCalledWith('/gym/committee/com-1'))
  })

  it('a typed expected payout is kept when the amount changes', async () => {
    await openForm()
    fill()
    type(/expected payout/i, '24000')
    type(/i pay each round/i, '3000')
    expect(valueOf(/expected payout/i)).toBe('24000')
  })

  it('weekly asks for a weekday, filled from the start date (Monday = 1)', async () => {
    await openForm()
    fill()
    type(/how often/i, 'weekly')
    expect(valueOf(/due every/i)).toBe('2') // 2026-12-15 is a Tuesday
    submit()
    await waitFor(() => expect(create).toHaveBeenCalled())
    expect(create.mock.calls[0][0]).toMatchObject({ frequency: 'weekly', dueDay: 2 })
  })

  it('refuses missing and impossible values without calling the server', async () => {
    await openForm()
    type(/i pay each round/i, '0')
    type(/participants/i, '5')
    type(/my payout round/i, '6')
    type(/due day of the month/i, '32')
    submit()
    const alerts = (await screen.findAllByRole('alert')).map((a) => a.textContent)
    expect(alerts).toEqual(
      expect.arrayContaining(['Enter a name', 'Enter a round from 1 to 5', 'Enter a day from 1 to 31'])
    )
    expect(alerts.filter((a) => a?.startsWith('Enter an amount above zero'))).toHaveLength(2)
    expect(create).not.toHaveBeenCalled()
  })

  it("shows the server's refusal in the dialog and keeps what was typed", async () => {
    create.mockRejectedValue(apiError(422, 'Start date is too far in the past'))
    await openForm()
    fill()
    submit()
    expect(await screen.findByText('Start date is too far in the past')).toBeInTheDocument()
    expect(valueOf(/^name/i)).toBe('  Market committee ')
  })
})

describe('NEW-450: the API client', () => {
  it('uses the A11 routes under /host/committees', async () => {
    vi.restoreAllMocks()
    const answer = { data: ok({}) } as never
    const get = vi.spyOn(apiClient, 'get').mockResolvedValue(answer)
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue(answer)
    const patch = vi.spyOn(apiClient, 'patch').mockResolvedValue(answer)
    const del = vi.spyOn(apiClient, 'delete').mockResolvedValue(answer)

    await committeesApi.list()
    await committeesApi.list(true)
    await committeesApi.get('com-1')
    await committeesApi.create({} as never)
    await committeesApi.update('com-1', { name: 'x' })
    await committeesApi.archive('com-1')
    await committeesApi.recordPayment('com-1', 'r-2', { amount: '1.00', paidDate: '2026-12-02' })
    await committeesApi.updatePayment('com-1', 'p-2', { amount: '2.00' })
    await committeesApi.removePayment('com-1', 'p-2')
    await committeesApi.recordPayout('com-1', { amount: '1.00', receivedDate: '2026-12-02' })

    expect(get.mock.calls).toEqual([
      ['/host/committees', undefined],
      ['/host/committees', { params: { status: 'all' } }],
      ['/host/committees/com-1'],
    ])
    expect(post.mock.calls).toEqual([
      ['/host/committees', {}],
      ['/host/committees/com-1/rounds/r-2/payments', { amount: '1.00', paidDate: '2026-12-02' }],
      ['/host/committees/com-1/payout', { amount: '1.00', receivedDate: '2026-12-02' }],
    ])
    expect(patch.mock.calls).toEqual([
      ['/host/committees/com-1', { name: 'x' }],
      ['/host/committees/com-1/payments/p-2', { amount: '2.00' }],
    ])
    expect(del.mock.calls).toEqual([['/host/committees/com-1'], ['/host/committees/com-1/payments/p-2']])
  })
})
