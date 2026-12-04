import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import SubscriptionsPage from '@/app/(dashboard)/gym/subscriptions/page'
import LedgerPage from '@/app/(dashboard)/gym/ledger/page'
import { subscriptionsApi } from '@/lib/api/subscriptions'
import { paymentsApi } from '@/lib/api/payments'
import { ledgerApi } from '@/lib/api/ledger'
import { organizationsApi } from '@/lib/api/organizations'
import { meApi, MyContext } from '@/lib/api/me'
import { ok } from '../fixtures/team'
import { enrollToast } from '@/lib/members/enroll-toast'
import { frontDeskContext, withPermissions } from '../fixtures/context'

/** NEW-420: new member requests, Record collection, the ledger buckets and the close block. */
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }))
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: any) => <a href={href} {...rest}>{children}</a> }))
vi.mock('@/components/layout/header', () => ({ Header: () => <div /> }))
const { toast } = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/hooks/use-auth', () => ({
  useAuth: () => ({ user: { id: 'me', role: 'MEMBER' }, isPlatformAdmin: false, isGymHost: false }),
}))
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver

const mount = (page: React.ReactElement, context: MyContext) => {
  vi.spyOn(meApi, 'getContext').mockResolvedValue(ok(context) as never)
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      {page}
    </QueryClientProvider>
  )
}

beforeEach(() => {
  vi.spyOn(organizationsApi, 'getMine').mockResolvedValue(ok({ organization: { status: 'ACTIVE' } }) as never)
})
afterEach(() => { vi.restoreAllMocks(); toast.mockClear() })

describe('Subscriptions: New Member Requests', () => {
  const sub = (over: Record<string, unknown> = {}) => ({
    id: 's1', userId: 'u1', branchId: 'branch-1', membershipPlanId: 'p1', status: 'PENDING', createdByRole: 'MEMBER',
    newMemberRequest: true, user: { fullName: 'Pia Pending' }, plan: { name: 'Monthly' }, ...over,
  })
  const payment = (status: string) => ({ id: 'pay-1', status, amount: 1000, method: 'CASH', currency: 'PKR' })
  let list: ReturnType<typeof vi.spyOn>
  let action: ReturnType<typeof vi.spyOn>

  const seed = (status = 'PENDING', over: Record<string, unknown> = {}) => {
    const row = { ...sub(over), latestPayment: payment(status) }
    list = vi.spyOn(subscriptionsApi, 'getStaffSubscriptions').mockResolvedValue(
      { ...ok({ subscriptions: [row] }), meta: { pendingNewMemberRequests: 3 } } as never)
    vi.spyOn(subscriptionsApi, 'getStaffSubscription').mockResolvedValue(
      ok({ subscription: row, payments: [payment(status)], invoice: null }) as never)
    vi.spyOn(subscriptionsApi, 'previewSubscription').mockResolvedValue(ok({}) as never)
    action = vi.spyOn(paymentsApi, 'paymentAction').mockResolvedValue(ok({}) as never)
    vi.spyOn(paymentsApi, 'verifyOrRejectPayment').mockResolvedValue(ok({}) as never)
  }
  const openDetail = async () => {
    fireEvent.click(await screen.findByText('Pia Pending'))
    return screen.findByRole('dialog')
  }

  it('asks the server for each view, shows its badge, and sends no status on the requests tab', async () => {
    seed()
    mount(<SubscriptionsPage />, frontDeskContext)
    expect(await screen.findByTestId('pending-requests-badge')).toHaveTextContent('3')
    expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ view: 'regular' }))

    const tab = screen.getByRole('tab', { name: /New Member Requests/ })
    fireEvent.mouseDown(tab)
    fireEvent.click(tab)
    await waitFor(() => expect(list).toHaveBeenLastCalledWith(
      expect.objectContaining({ view: 'new_member_requests', status: undefined })))
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
  })

  it('Record collection collects the existing payment, with payments.record', async () => {
    seed()
    mount(<SubscriptionsPage />, withPermissions(frontDeskContext, ['payments.record']))
    const detail = await openDetail()
    fireEvent.click(await within(detail).findByRole('button', { name: 'Record collection' }))
    // Not offered beside an open payment: it would enter the money a second time.
    expect(within(detail).queryByRole('button', { name: /record cash payment/i, hidden: true })).not.toBeInTheDocument()
    const dialogs = await screen.findAllByRole('dialog', { hidden: true })
    fireEvent.click(within(dialogs[dialogs.length - 1]).getByRole('button', { name: 'Record collection' }))
    await waitFor(() => expect(action).toHaveBeenCalledWith('pay-1', { action: 'collect' }))
  })

  it.each([
    ['without payments.record', 'PENDING', {}, []],
    ['once collected', 'STAFF_COLLECTED', {}, ['payments.record']],
    ['on a staff-created row', 'PENDING', { newMemberRequest: false }, ['payments.record']],
  ])('no Record collection %s', async (_name, status, over, keys) => {
    seed(status, over)
    // The desk holds payments.record already; the first case takes it away.
    const without: MyContext = {
      ...frontDeskContext,
      organizations: frontDeskContext.organizations.map((o) => ({
        ...o,
        branches: o.branches.map((b) => ({ ...b, permissions: b.permissions.filter((k) => k !== 'payments.record') })),
      })),
    }
    mount(<SubscriptionsPage />, keys.length ? withPermissions(frontDeskContext, keys) : without)
    const detail = await openDetail()
    await within(detail).findByRole('button', { name: /verify payment/i })
    await waitFor(() => expect(meApi.getContext).toHaveBeenCalled())
    expect(within(detail).queryByRole('button', { name: 'Record collection' })).not.toBeInTheDocument()
  })

  it('a rejection sends the reason', async () => {
    seed('STAFF_COLLECTED')
    mount(<SubscriptionsPage />, frontDeskContext)
    const detail = await openDetail()
    fireEvent.click(await within(detail).findByRole('button', { name: /reject payment/i }))
    const reason = await screen.findByLabelText('Reason *')
    fireEvent.change(reason, { target: { value: 'Money not received' } })
    const dialogs = screen.getAllByRole('dialog', { hidden: true })
    fireEvent.click(within(dialogs[dialogs.length - 1]).getByRole('button', { name: 'Reject payment' }))
    await waitFor(() => expect(paymentsApi.verifyOrRejectPayment).toHaveBeenCalledWith(
      'pay-1', { action: 'reject', rejectedReason: 'Money not received' }))
  })
})

describe('Ledger', () => {
  const entry = (id: string, status: string, over: Record<string, unknown> = {}) => ({
    id, userId: 'u1', amount: 1000, method: 'CASH', status, collectedAt: '2026-12-04T08:00:00Z',
    collectedByName: 'Dana Desk', verifiedByName: null, source: 'STAFF', ...over,
  })
  const day = {
    ledgerDay: { id: 'day-1', branchId: 'branch-1', businessDate: '2026-12-04', status: 'OPEN' },
    businessDate: '2026-12-04',
    isMissed: false,
    // The second row is an old record: no collector, date or source.
    payments: [
      entry('pay-await', 'COLLECTED_AWAITING_VERIFICATION'),
      { id: 'pay-old', userId: 'u2', amount: 500, method: 'CASH', status: 'VERIFIED' },
    ],
    totals: {
      expected: 1500, collected: 1500, verified: 500, pending: 1000, variance: 777,
      awaitingVerification: { count: 1, amount: 1000 }, verifiedBucket: { count: 1, amount: 500 }, total: 1500,
    },
    byMethod: {}, byCollector: [], adjustments: [],
  }
  const keys = ['ledger.today.view', 'ledger.close', 'ledger.close.direct']

  beforeEach(() => {
    vi.spyOn(ledgerApi, 'today').mockResolvedValue(ok(day) as never)
    vi.spyOn(ledgerApi, 'openDays').mockResolvedValue(ok({ days: [] }) as never)
  })

  it('shows the two buckets and the total, never "Variance", and old records as dashes', async () => {
    mount(<LedgerPage />, withPermissions(frontDeskContext, keys))
    const cards = await screen.findByTestId('ledger-totals')
    expect(cards).toHaveTextContent(/Awaiting verification.*1,000.*1 payment/)
    expect(cards).toHaveTextContent(/Verified.*500.*1 payment/)
    expect(cards).toHaveTextContent(/Total.*1,500/)
    expect(document.body.textContent).not.toMatch(/variance|777/i)
    expect(screen.getAllByTestId('ledger-entry')[1]).toHaveTextContent('—')
    expect(screen.queryByRole('button', { name: 'Verify' })).not.toBeInTheDocument()
  })

  it('Verify, with payments.verify, only on the entry awaiting it', async () => {
    vi.spyOn(paymentsApi, 'getPayment').mockResolvedValue(ok({ payment: { id: 'pay-await', paymentFor: 'OTHER' } }) as never)
    const action = vi.spyOn(paymentsApi, 'paymentAction').mockResolvedValue(ok({}) as never)
    mount(<LedgerPage />, withPermissions(frontDeskContext, [...keys, 'payments.verify']))
    fireEvent.click(await screen.findByRole('button', { name: 'Verify' }))
    await waitFor(() => expect(action).toHaveBeenCalledWith('pay-await', { action: 'verify' }))
  })

  it('409 on close: lists the unverified payments and does not close', async () => {
    vi.spyOn(ledgerApi, 'closeDay').mockRejectedValue({
      response: { status: 409, data: { code: 'unverified_payments_block_close', message: 'Unverified payments block closing this day', data: { count: 1, totalAmount: 1000, paymentIds: ['pay-await'] } } },
    })
    mount(<LedgerPage />, withPermissions(frontDeskContext, keys))
    fireEvent.click(await screen.findByRole('button', { name: 'Close day' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Close day' }))

    expect(await screen.findByText('This day cannot be closed yet')).toBeInTheDocument()
    expect(screen.getByRole('dialog')).toHaveTextContent(/1 collected payment \(.*1,000\) is awaiting verification/)
    expect(screen.getByTestId('unverified-payments')).toHaveTextContent('Dana Desk')
    expect(toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: 'Day closed' }))
  })
})

describe('Add Member', () => {
  it('never says "enrolled" for a request that only went for approval', () => {
    expect(enrollToast({ status: 'PENDING' }).title).toBe('Sent for approval')
    expect(enrollToast({ userCreated: true }).title).toBe('Member enrolled successfully')
  })
})
