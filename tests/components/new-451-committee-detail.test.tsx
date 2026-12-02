import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, within, fireEvent, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import CommitteeDetailPage from '@/app/(dashboard)/gym/committee/[id]/page'
import { committeesApi, CommitteeDetail } from '@/lib/api/committees'
import { formatDay, roundState, todayIn } from '@/lib/committee/view'
import { resolveNotificationPath } from '@/lib/notifications/links'
import { meApi, MyContext } from '@/lib/api/me'
import { organizationsApi } from '@/lib/api/organizations'
import { apiError, ok } from '../fixtures/team'
import { orgAdminContext, ownerContext } from '../fixtures/context'
import { committee, unpaidCommittee } from '../fixtures/committee'

const push = vi.fn()
vi.mock('next/navigation', () => ({ useParams: () => ({ id: 'com-1' }), useRouter: () => ({ push, replace: vi.fn() }) }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/layout/header', () => ({ Header: () => <div data-testid="header" /> }))

let accountRole = 'GYM_HOST'
vi.mock('@/hooks/use-auth', () => ({
  useAuth: () => ({
    user: { id: 'user-1', fullName: 'Test Person', role: accountRole },
    logout: vi.fn(),
    isPlatformAdmin: false,
    isGymHost: accountRole === 'GYM_HOST',
    isBranchManager: false,
  }),
}))

let get: ReturnType<typeof vi.spyOn>
let update: ReturnType<typeof vi.spyOn>
let archive: ReturnType<typeof vi.spyOn>
let pay: ReturnType<typeof vi.spyOn>
let payout: ReturnType<typeof vi.spyOn>

const show = (record: CommitteeDetail = committee, context: MyContext = ownerContext) => {
  vi.spyOn(meApi, 'getContext').mockResolvedValue(ok(context) as never)
  get.mockResolvedValue(ok({ committee: record }) as never)
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <CommitteeDetailPage />
    </QueryClientProvider>
  )
}

const row = (n: number) => screen.getByTestId(`round-${n}`)
const type = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const valueOf = (label: RegExp) => (screen.getByLabelText(label) as HTMLInputElement).value
const dialogButton = (name: RegExp) => within(screen.getByRole('dialog')).getByRole('button', { name })

beforeEach(() => {
  accountRole = 'GYM_HOST'
  push.mockClear()
  // Only the date is faked: 2 December 2026, midday in the committee's timezone.
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-02T07:00:00Z'))
  vi.spyOn(organizationsApi, 'getMine').mockResolvedValue(ok({ organization: { status: 'ACTIVE' }, subscription: null }) as never)
  get = vi.spyOn(committeesApi, 'get')
  update = vi.spyOn(committeesApi, 'update').mockResolvedValue(ok({ committee }) as never)
  archive = vi.spyOn(committeesApi, 'archive').mockResolvedValue(ok(null) as never)
  pay = vi.spyOn(committeesApi, 'recordPayment').mockResolvedValue(ok({ committee }) as never)
  payout = vi.spyOn(committeesApi, 'recordPayout').mockResolvedValue(ok({ committee }) as never)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('NEW-451: the schedule and the summary', () => {
  it('shows the server summary in Rs and one row per round with its status', async () => {
    show()
    const summary = await screen.findByTestId('committee-summary')
    expect(summary).toHaveTextContent(/Paid so far.*Rs\s?17,000\.50/)
    expect(summary).toHaveTextContent(/Still to pay.*Rs\s?32,999\.50/)
    expect(summary).toHaveTextContent(/Payout received.*Not yet/)
    expect(summary).toHaveTextContent(/Expected Rs\s?50,000 in round 3/)
    expect(summary).toHaveTextContent(/more paid than received/)
    expect(summary).toHaveTextContent(/on 3 Nov 2026.*1 round overdue \(Rs\s?5,999\.50\)/)

    expect(row(1)).toHaveTextContent('Paid')
    expect(row(2)).toHaveTextContent('Overdue')
    expect(row(2)).toHaveTextContent('rest next week')
    expect(row(3)).toHaveTextContent('Due soon')
    expect(row(3)).toHaveTextContent('Your payout')
    expect(row(4)).toHaveTextContent('Not due yet')
    expect(row(5)).toHaveTextContent('Partly paid')
    // A fully paid round has nothing to record (its payment can still be edited or removed).
    expect(within(row(1)).queryByRole('button', { name: /record payment/i })).not.toBeInTheDocument()
    expect(screen.getByText('1 of 5 rounds paid')).toBeInTheDocument()
  })

  it('round status: paid and overdue are the server\'s; "due soon" is today or tomorrow', () => {
    const due = { ...committee.rounds[2], dueDate: '2026-12-02' }
    expect(roundState(due, '2026-12-02')).toBe('DUE_SOON')
    expect(roundState({ ...due, dueDate: '2026-12-03' }, '2026-12-02')).toBe('DUE_SOON')
    expect(roundState({ ...due, dueDate: '2026-12-04' }, '2026-12-02')).toBe('UPCOMING')
    expect(roundState({ ...due, isOverdue: true }, '2026-12-02')).toBe('OVERDUE')
    expect(roundState({ ...due, status: 'paid' }, '2026-12-02')).toBe('PAID')
    // 20:00 UTC is already the next day in Karachi.
    expect(todayIn('Asia/Karachi', new Date('2026-12-02T20:00:00Z'))).toBe('2026-12-03')
    expect(formatDay('2026-12-04')).toBe('4 Dec 2026')
  })

  it('without committee.manage nothing is read', async () => {
    accountRole = 'MEMBER'
    show(committee, orgAdminContext)
    expect(await screen.findByTestId('no-access')).toBeInTheDocument()
    expect(get).not.toHaveBeenCalled()
  })

  it('a committee that cannot be read shows an error, not an empty schedule', async () => {
    show()
    get.mockRejectedValue(apiError(404, 'Committee not found'))
    expect(await screen.findByText('Committee not found')).toBeInTheDocument()
    expect(screen.queryByTestId('committee-summary')).not.toBeInTheDocument()
  })
})

describe('NEW-451: record a payment', () => {
  const openFor = async (n: number) => {
    show()
    await screen.findByTestId('committee-summary')
    fireEvent.click(screen.getByRole('button', { name: `Record payment for round ${n}` }))
    await screen.findByRole('dialog')
  }

  it('offers what is left, dated today, and accepts a part of it', async () => {
    await openFor(2)
    expect(valueOf(/amount paid/i)).toBe('5999.5')
    expect(valueOf(/date paid/i)).toBe('2026-12-02')
    type(/amount paid/i, '1,000')
    type(/note/i, 'cash')
    fireEvent.click(dialogButton(/^record payment$/i))
    await waitFor(() => expect(pay).toHaveBeenCalled())
    expect(pay.mock.calls[0]).toEqual(['com-1', 'r-2', { amount: '1000.00', paidDate: '2026-12-02', note: 'cash' }])
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(get).toHaveBeenCalledTimes(2)
  })

  it('refuses a zero amount and a future date', async () => {
    await openFor(3)
    type(/amount paid/i, '0')
    type(/date paid/i, '2026-12-03')
    fireEvent.click(dialogButton(/^record payment$/i))
    expect(await screen.findByText(/amount above zero/)).toBeInTheDocument()
    expect(screen.getByText('The date cannot be in the future')).toBeInTheDocument()
    expect(pay).not.toHaveBeenCalled()
  })
})

describe('NEW-451: the payout, edit and archive', () => {
  it('records what was received, which may differ from the expected sum', async () => {
    show()
    fireEvent.click(await screen.findByRole('button', { name: /record payout received/i }))
    await screen.findByRole('dialog')
    expect(valueOf(/amount received/i)).toBe('50000')
    type(/amount received/i, '48000')
    type(/date received/i, '2026-12-01')
    fireEvent.click(dialogButton(/save payout/i))
    await waitFor(() => expect(payout).toHaveBeenCalledWith('com-1', { amount: '48000.00', receivedDate: '2026-12-01' }))
  })

  it('shows a recorded payout and lets it be changed', async () => {
    show({
      ...committee,
      payoutReceivedDate: '2026-11-30',
      payoutReceivedAmount: '48000.00',
      summary: { ...committee.summary, payoutReceived: '48000.00', payoutReceivedDate: '2026-11-30' },
    })
    expect(await screen.findByText('On 30 Nov 2026')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /change payout/i }))
    await screen.findByRole('dialog')
    expect(valueOf(/amount received/i)).toBe('48000')
    expect(valueOf(/date received/i)).toBe('2026-11-30')
  })

  it('edit sends only what changed, so the schedule is not regenerated', async () => {
    show()
    fireEvent.click(await screen.findByRole('button', { name: /^edit$/i }))
    await screen.findByRole('dialog')
    type(/^name/i, 'Street committee')
    type(/status/i, 'completed')
    fireEvent.click(dialogButton(/save changes/i))
    await waitFor(() => expect(update).toHaveBeenCalledWith('com-1', { name: 'Street committee', status: 'completed' }))
  })

  it("shows the server's refusal of an edit", async () => {
    update.mockRejectedValue(apiError(409, 'Payments are already recorded; the schedule cannot change'))
    show(unpaidCommittee)
    fireEvent.click(await screen.findByRole('button', { name: /^edit$/i }))
    await screen.findByRole('dialog')
    type(/participants/i, '6')
    fireEvent.click(dialogButton(/save changes/i))
    expect(await screen.findByText('Payments are already recorded; the schedule cannot change')).toBeInTheDocument()
    // The saved expected payout was amount x participants, so it follows the new count.
    expect(update).toHaveBeenCalledWith('com-1', { participants: 6, expectedPayoutAmount: '60000.00' })
  })

  it('archives after a confirmation, and offers no delete', async () => {
    show()
    fireEvent.click(await screen.findByRole('button', { name: /^archive$/i }))
    expect(archive).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: /delete/i })).not.toBeInTheDocument()
    const confirm = await screen.findByRole('alertdialog')
    expect(confirm).toHaveTextContent('Nothing is deleted')
    fireEvent.click(within(confirm).getByRole('button', { name: /^archive$/i }))
    await waitFor(() => expect(archive).toHaveBeenCalledWith('com-1'))
    await waitFor(() => expect(push).toHaveBeenCalledWith('/gym/committee'))
  })

  it('an archived committee is read-only', async () => {
    show({ ...committee, status: 'archived' })
    await screen.findByTestId('committee-summary')
    expect(screen.queryByRole('button', { name: /record|edit|archive|remove/i })).not.toBeInTheDocument()
    expect(screen.getByText('Archived')).toBeInTheDocument()
  })

  it('a reminder notification opens the committee page', () => {
    expect(resolveNotificationPath('/host/committees/com-1')).toBe('/gym/committee/com-1')
    expect(resolveNotificationPath('/host/committees')).toBe('/gym/committee')
  })
})
