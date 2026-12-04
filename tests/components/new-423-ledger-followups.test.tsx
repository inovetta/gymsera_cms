import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import SubscriptionsPage from '@/app/(dashboard)/gym/subscriptions/page'
import LedgerPage from '@/app/(dashboard)/gym/ledger/page'
import { subscriptionsApi } from '@/lib/api/subscriptions'
import { paymentsApi } from '@/lib/api/payments'
import { ledgerApi } from '@/lib/api/ledger'
import { refundsApi } from '@/lib/api/refunds'
import { organizationsApi } from '@/lib/api/organizations'
import { meApi, MyContext } from '@/lib/api/me'
import { paymentActions } from '@/lib/payments/status'
import { ok } from '../fixtures/team'
import { frontDeskContext, withPermissions } from '../fixtures/context'

/** NEW-423 (contract A12.1): capability flags, the collection dialog, ledger entries, receipt, paging. */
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
const both = ['payments.record', 'payments.verify']
const lastDialog = () => {
  const all = screen.getAllByRole('dialog', { hidden: true })
  return all[all.length - 1]
}

beforeEach(() => {
  vi.spyOn(organizationsApi, 'getMine').mockResolvedValue(ok({ organization: { status: 'ACTIVE' } }) as never)
})
afterEach(() => { vi.restoreAllMocks(); toast.mockClear() })

describe('paymentActions: the server flags, narrowed', () => {
  const flags = (canRecordCollection: boolean, canVerify: boolean, canReject: boolean) => ({ canRecordCollection, canVerify, canReject })

  it('no collection once collected, even though the flag stays true', () => {
    expect(paymentActions({ status: 'STAFF_COLLECTED', ...flags(true, true, true) }, 'PENDING'))
      .toEqual({ record: false, verify: true, reject: true })
  })
  it('nothing on a cancelled, rejected or failed request with no money held', () => {
    expect(paymentActions({ status: 'PENDING', ...flags(false, false, true) }, 'CANCELLED'))
      .toEqual({ record: false, verify: false, reject: false })
    expect(paymentActions({ status: 'FAILED', ...flags(false, false, false) }, 'PENDING'))
      .toEqual({ record: false, verify: false, reject: false })
  })
  it('money already collected on a cancelled membership can still be rejected', () => {
    expect(paymentActions({ status: 'STAFF_COLLECTED', ...flags(false, false, true) }, 'CANCELLED'))
      .toEqual({ record: false, verify: false, reject: true })
  })
  it('a false flag hides the action whatever the state', () => {
    expect(paymentActions({ status: 'PENDING', ...flags(false, false, false) }, 'PENDING'))
      .toEqual({ record: false, verify: false, reject: false })
  })
})

describe('Subscriptions detail', () => {
  const seed = (status: string, flags: Record<string, boolean> = {}, subStatus = 'PENDING') => {
    const payment = { id: 'pay-1', status, amount: 1000, method: 'BANK_TRANSFER', currency: 'PKR', ...flags }
    const row = {
      id: 's1', userId: 'u1', branchId: 'branch-1', membershipPlanId: 'p1', status: subStatus, newMemberRequest: true,
      user: { fullName: 'Pia Pending' }, plan: { name: 'Monthly' }, latestPayment: payment,
    }
    vi.spyOn(subscriptionsApi, 'getStaffSubscriptions').mockResolvedValue(ok({ subscriptions: [row] }) as never)
    vi.spyOn(subscriptionsApi, 'getStaffSubscription').mockResolvedValue(ok({ subscription: row, payments: [payment], invoice: null }) as never)
    vi.spyOn(subscriptionsApi, 'previewSubscription').mockResolvedValue(ok({}) as never)
    vi.spyOn(refundsApi, 'quote').mockResolvedValue(ok({}) as never)
    vi.spyOn(ledgerApi, 'today').mockResolvedValue(ok({ businessDate: '2026-12-04', ledgerDay: { status: 'OPEN' } }) as never)
  }
  const openDetail = async () => {
    fireEvent.click(await screen.findByText('Pia Pending'))
    return screen.findByRole('dialog')
  }
  const names = ['Record collection', 'Verify Payment', 'Reject Payment']

  it('offers nothing on a cancelled request', async () => {
    seed('CANCELLED', { canRecordCollection: false, canVerify: false, canReject: false }, 'CANCELLED')
    mount(<SubscriptionsPage />, withPermissions(frontDeskContext, both))
    const detail = await openDetail()
    expect((await within(detail).findAllByText('Cancelled')).length).toBeGreaterThan(0)
    for (const name of names) expect(within(detail).queryByRole('button', { name })).not.toBeInTheDocument()
  })

  it('hides Verify without payments.verify', async () => {
    seed('PENDING', { canRecordCollection: true, canVerify: true, canReject: true })
    mount(<SubscriptionsPage />, frontDeskContext)
    const detail = await openDetail()
    expect(await within(detail).findByRole('button', { name: 'Record collection' })).toBeInTheDocument()
    expect(within(detail).queryByRole('button', { name: 'Verify Payment' })).not.toBeInTheDocument()
    expect(within(detail).getByRole('button', { name: 'Reject Payment' })).toBeInTheDocument()
  })

  it('Record collection preselects the requested method, names the business day and sends the chosen one', async () => {
    seed('PENDING')
    const action = vi.spyOn(paymentsApi, 'paymentAction').mockRejectedValue({
      response: { status: 409, data: { code: 'ledger_day_closed', message: 'Ledger day 2026-12-04 for this branch is closed.' } },
    })
    mount(<SubscriptionsPage />, withPermissions(frontDeskContext, ['ledger.today.view']))
    const detail = await openDetail()
    fireEvent.click(await within(detail).findByRole('button', { name: 'Record collection' }))
    const method = await screen.findByLabelText('Method received')
    expect(method).toHaveValue('BANK_TRANSFER')
    await waitFor(() => expect(screen.getByTestId('collection-day')).toHaveTextContent('business day 2026-12-04 (today)'))
    fireEvent.change(method, { target: { value: 'CASH' } })
    fireEvent.click(within(lastDialog()).getByRole('button', { name: 'Record collection' }))
    await waitFor(() => expect(action).toHaveBeenCalledWith('pay-1', { action: 'collect', method: 'CASH' }))
    expect(await screen.findByRole('alert', { hidden: true })).toHaveTextContent('Ledger day 2026-12-04 for this branch is closed.')
  })

  it('cancelling after collection asks why and sends it', async () => {
    seed('STAFF_COLLECTED')
    const cancel = vi.spyOn(subscriptionsApi, 'cancelSubscription').mockResolvedValue(ok({ status: 'EXECUTED' }) as never)
    mount(<SubscriptionsPage />, withPermissions(frontDeskContext, both))
    const detail = await openDetail()
    fireEvent.click(await within(detail).findByRole('button', { name: 'Cancel' }))
    const confirm = await screen.findByRole('button', { name: 'Cancel subscription' })
    expect(confirm).toBeDisabled()
    fireEvent.change(screen.getByLabelText(/being voided/), { target: { value: 'Returned in cash' } })
    fireEvent.click(confirm)
    await waitFor(() => expect(cancel).toHaveBeenCalledWith('s1', undefined, 'Returned in cash'))
  })
})

describe('Ledger', () => {
  const entry = {
    id: 'pay-await', userId: 'u1', amount: 1000, method: 'CASH', status: 'COLLECTED_AWAITING_VERIFICATION',
    memberName: 'Mina Mixed', email: 'qa+mina@example.test', collectedByName: 'Dana Desk', source: 'STAFF', branchId: 'branch-1',
  }
  const totals = {
    awaitingVerification: { count: 1, amount: 1000 }, verifiedBucket: { count: 2, amount: 300 }, total: { count: 3, amount: 1300 },
  }
  const day = {
    ledgerDay: { id: 'day-1', branchId: 'branch-1', businessDate: '2026-12-04', status: 'OPEN' },
    businessDate: '2026-12-04', isMissed: false, payments: [entry], totals, byMethod: {}, byCollector: [], adjustments: [],
  }
  const keys = ['ledger.today.view', 'ledger.weekly.view', 'ledger.monthly.view', 'payments.verify']

  beforeEach(() => {
    vi.spyOn(ledgerApi, 'today').mockResolvedValue(ok(day) as never)
    vi.spyOn(ledgerApi, 'openDays').mockResolvedValue(ok({ days: [] }) as never)
  })

  it('reads the total bucket and names the member with the contact the server sent', async () => {
    mount(<LedgerPage />, withPermissions(frontDeskContext, keys))
    expect(await screen.findByTestId('ledger-totals')).toHaveTextContent(/Total.*1,300.*3 payments/)
    expect(screen.getByTestId('ledger-entry')).toHaveTextContent('Mina Mixed')
    expect(screen.getByTestId('ledger-entry')).toHaveTextContent('qa+mina@example.test')
  })

  it('shows the receipt after Verify', async () => {
    vi.spyOn(paymentsApi, 'getPayment').mockResolvedValue(ok({ payment: {
      id: 'pay-await', paymentFor: 'OTHER', status: 'COMPLETED', amount: 1000, method: 'CASH', currency: 'PKR',
      businessDate: '2026-12-04', user: { fullName: 'Mina Mixed' }, verifiedByName: 'Olive Owner', collector: { fullName: 'Dana Desk' },
    } }) as never)
    vi.spyOn(paymentsApi, 'paymentAction').mockResolvedValue(ok({}) as never)
    mount(<LedgerPage />, withPermissions(frontDeskContext, keys))
    fireEvent.click(await screen.findByRole('button', { name: 'Verify' }))
    const receipt = await screen.findByTestId('payment-receipt')
    expect(receipt).toHaveTextContent('Mina Mixed')
    expect(receipt).toHaveTextContent('Olive Owner')
    expect(receipt).toHaveTextContent('Dana Desk')
  })

  it('This month pages the entries from the server, reading the other row shape', async () => {
    vi.spyOn(ledgerApi, 'monthly').mockResolvedValue(ok({ fromDate: '2026-12-01', toDate: '2026-12-31', totals, byMethod: {}, byCollector: [] }) as never)
    const entries = vi.spyOn(ledgerApi, 'entries').mockImplementation(async (q) => ok({
      entries: [{ id: `e${q.page}`, userId: 'u', amount: 10, method: 'CASH', status: 'VERIFIED',
        user: { fullName: `Page ${q.page}` }, collector: { fullName: 'Dana Desk' }, verifiedByName: 'Olive Owner' }],
      pagination: { total: 21, page: q.page, limit: 20, totalPages: 2 },
    }) as never)
    mount(<LedgerPage />, withPermissions(frontDeskContext, keys))
    const tab = await screen.findByRole('tab', { name: 'This month' })
    fireEvent.mouseDown(tab)
    fireEvent.click(tab)
    expect(await screen.findByText('Page 1')).toBeInTheDocument()
    expect(screen.getByTestId('ledger-entry')).toHaveTextContent('Dana Desk')
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(await screen.findByText('Page 2')).toBeInTheDocument()
    expect(entries).toHaveBeenLastCalledWith({ branchId: 'branch-1', from: '2026-12-01', to: '2026-12-31', page: 2, limit: 20 })
  })

  it('a close request refused for unverified payments opens the same dialog', async () => {
    vi.spyOn(ledgerApi, 'closeDay').mockRejectedValue({
      response: { status: 409, data: { code: 'unverified_payments_block_close', data: { count: 1, totalAmount: 1000, paymentIds: ['pay-await'] } } },
    })
    mount(<LedgerPage />, withPermissions(frontDeskContext, ['ledger.today.view', 'ledger.close']))
    fireEvent.click(await screen.findByRole('button', { name: 'Request close' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Send request' }))
    expect(await screen.findByText('This day cannot be closed yet')).toBeInTheDocument()
    expect(screen.getByTestId('unverified-payments')).toHaveTextContent('Dana Desk')
  })
})
