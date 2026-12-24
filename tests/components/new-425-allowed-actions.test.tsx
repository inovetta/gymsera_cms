import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import SubscriptionsPage from '@/app/(dashboard)/gym/subscriptions/page'
import { RecordCollectionDialog } from '@/components/features/payments/record-collection-dialog'
import { subscriptionsApi } from '@/lib/api/subscriptions'
import { paymentsApi } from '@/lib/api/payments'
import { organizationsApi } from '@/lib/api/organizations'
import { ledgerApi } from '@/lib/api/ledger'
import { meApi, MyContext } from '@/lib/api/me'
import {
  AllowedActions,
  START_DATE_ERROR_COPY,
  actionErrorMessage,
  needsReason,
  rangeError,
  readAllowedActions,
  reasonError,
} from '@/lib/subscriptions/allowed-actions'
import { ok } from '../fixtures/team'
import { frontDeskContext, ownerContext } from '../fixtures/context'

/**
 * NEW-425 against gymsera_be feat/new-425-parity (contract A13): the buttons, the joining fee
 * waiver and the start date follow the server's `allowedActions`; every amount and the end date
 * come from POST /subscriptions/staff/:id/collection-preview. An older server keeps the old screens.
 */
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), useParams: () => ({}) }))
vi.mock('@/components/layout/header', () => ({ Header: () => <div /> }))
const { toast } = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/hooks/use-auth', () => ({
  useAuth: () => ({ user: { id: 'user-1', role: 'MEMBER' }, isPlatformAdmin: false, isGymHost: false }),
}))
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver

const yes = { allowed: true }
const no = (reason = 'permission_denied') => ({ allowed: false, reason })
const RANGE = { minStartDate: '2026-11-08', maxStartDate: '2026-12-08' }

/** What the server sends each role for a pending, uncollected membership payment. */
const OWNER: AllowedActions = {
  recordCollection: yes, collectAndVerify: yes, verify: no('invalid_state'), reject: no('invalid_state'),
  activateWithoutPayment: yes, cancel: yes, waiveJoiningFee: yes, setStartDate: { ...yes, ...RANGE },
}
const FRONT_DESK: AllowedActions = {
  recordCollection: yes, collectAndVerify: no(), verify: no(), reject: no(),
  activateWithoutPayment: no(), cancel: no(), waiveJoiningFee: no(), setStartDate: { ...no(), ...RANGE },
}
/** A manager given payments.verify but neither the waiver nor the start date. */
const MANAGER_NO_EXTRAS: AllowedActions = {
  ...OWNER, waiveJoiningFee: no(), setStartDate: { ...no(), ...RANGE },
}

const sub = {
  id: 's1', userId: 'u1', branchId: 'branch-1', membershipPlanId: 'p1', status: 'PENDING', createdByRole: 'GYM_HOST',
  startDate: '2026-12-08', endDate: '2027-01-08', autoRenew: false, user: { fullName: 'Ali Raza' }, plan: { name: 'Monthly' },
}
const payment = {
  id: 'pay-1', userId: 'u1', branchId: 'branch-1', status: 'PENDING', method: 'CASH', amount: 6500, currency: 'PKR',
  paymentFor: 'MEMBERSHIP', referenceEntityId: 's1', createdAt: '2026-12-08T08:00:00.000Z',
}

/** The server's quote: the joining fee comes off only when waived; the period follows the start. */
const quote = (body: { waiveJoiningFee?: boolean; startDate?: string }) => ({
  planAmount: 5000, joiningFee: 1000, securityFee: 500,
  waivedAmount: body.waiveJoiningFee ? 1000 : 0,
  total: body.waiveJoiningFee ? 5500 : 6500,
  startDate: body.startDate ?? '2026-12-08',
  endDate: body.startDate === '2026-11-20' ? '2026-12-20' : '2027-01-08',
  currency: 'PKR',
})

let detail: ReturnType<typeof vi.spyOn>
let preview: ReturnType<typeof vi.spyOn>
let action: ReturnType<typeof vi.spyOn>
let activate: ReturnType<typeof vi.spyOn>

const withActions = (allowedActions?: AllowedActions) =>
  detail.mockResolvedValue(ok({ subscription: sub, payments: [payment], invoice: null, ...(allowedActions ? { allowedActions } : {}) }) as never)

beforeEach(() => {
  vi.spyOn(subscriptionsApi, 'getStaffSubscriptions').mockResolvedValue(ok({ subscriptions: [sub] }) as never)
  detail = vi.spyOn(subscriptionsApi, 'getStaffSubscription')
  preview = vi.spyOn(subscriptionsApi, 'collectionPreview').mockImplementation(async (_id, body) => ok(quote(body)) as never)
  vi.spyOn(subscriptionsApi, 'previewSubscription').mockResolvedValue(ok({ price: 5000, joiningFee: 1000, securityFee: 500, total: 6500 }) as never)
  action = vi.spyOn(paymentsApi, 'paymentAction').mockResolvedValue(ok({}) as never)
  activate = vi.spyOn(subscriptionsApi, 'activateSubscription').mockResolvedValue(ok({ subscription: sub }) as never)
  vi.spyOn(organizationsApi, 'getMine').mockResolvedValue(ok({ organization: { status: 'ACTIVE' } }) as never)
  vi.spyOn(organizationsApi, 'getBranches').mockResolvedValue(ok({ branches: [{ id: 'branch-1', timezone: 'Asia/Karachi' }] }) as never)
  vi.spyOn(ledgerApi, 'today').mockResolvedValue(ok({ businessDate: '2026-12-08', ledgerDay: { status: 'OPEN' } }) as never)
})
afterEach(() => { vi.restoreAllMocks(); toast.mockClear() })

const mount = (node: React.ReactElement, context: MyContext) => {
  vi.spyOn(meApi, 'getContext').mockResolvedValue(ok(context) as never)
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      {node}
    </QueryClientProvider>
  )
}
const openDialog = (context: MyContext) => mount(<RecordCollectionDialog payment={payment as never} onClose={vi.fn()} />, context)
const total = () => screen.getByTestId('collection-total')
const apiError = (code: string, status = 422) => ({ response: { status, data: { success: false, message: 'server text', code } } })

describe('NEW-425 rules', () => {
  it('reads allowedActions only when the server sends it', () => {
    expect(readAllowedActions({ subscription: {} })).toBeNull()
    expect(readAllowedActions({ allowedActions: OWNER })).toBe(OWNER)
  })

  it('asks for a reason of 10 characters for a waiver or a past start date', () => {
    const range = { min: '2026-11-08', max: '2026-12-08' }
    expect(needsReason({ waive: false, startDate: '' }, range)).toBe(false)
    expect(needsReason({ waive: false, startDate: '2026-12-08' }, range)).toBe(false)
    expect(needsReason({ waive: false, startDate: '2026-12-01' }, range)).toBe(true)
    expect(needsReason({ waive: true, startDate: '' }, range)).toBe(true)
    expect(reasonError('too short')).toBeTruthy()
    expect(reasonError('  long enough  ')).toBeNull()
    expect(rangeError('2026-11-07', range)).toBeTruthy()
    expect(rangeError('2026-12-09', range)).toBeTruthy()
    expect(rangeError('2026-11-08', range)).toBeNull()
  })

  it.each([
    'start_date_too_old', 'start_date_overlaps_previous_period', 'period_already_ended', 'permission_denied', 'reason_required',
    'payment_already_collected', 'subscription_not_collectable',
  ])(
    'words the server code %s in plain language',
    (code) => {
      expect(actionErrorMessage(apiError(code))).toBe(START_DATE_ERROR_COPY[code])
      expect(START_DATE_ERROR_COPY[code]).not.toMatch(/_/)
    }
  )
})

describe('NEW-425 Record collection / Collect and verify dialog', () => {
  it('owner: shows the server amounts, waiver OFF by default, and the total follows the waiver', async () => {
    withActions(OWNER)
    openDialog(ownerContext)
    await waitFor(() => expect(total()).toHaveTextContent('6,500'))
    // With the switch off nothing about a waiver is sent.
    expect(preview).toHaveBeenCalledWith('s1', {})
    const breakdown = screen.getByTestId('collection-breakdown')
    for (const label of ['Plan', 'Joining fee', 'Security fee', 'Total']) expect(within(breakdown).getByText(label)).toBeInTheDocument()

    const waive = screen.getByRole('switch', { name: 'Waive joining fee' })
    expect(waive).toHaveAttribute('aria-checked', 'false')
    expect(screen.getByRole('button', { name: 'Record collection' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Collect and verify' })).toBeEnabled()

    fireEvent.click(waive)
    // A waiver needs a reason of at least 10 characters; the server refuses a preview without it, so none is asked yet.
    expect(screen.getByRole('button', { name: 'Collect and verify' })).toBeDisabled()
    expect(screen.getByTestId('waive-pending')).toBeInTheDocument()
    expect(preview).not.toHaveBeenCalledWith('s1', expect.objectContaining({ waiveJoiningFee: true }))
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: 'short' } })
    expect(screen.getByRole('button', { name: 'Collect and verify' })).toBeDisabled()
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: 'Returning member, fee waived' } })
    expect(screen.getByRole('button', { name: 'Collect and verify' })).toBeEnabled()
    await waitFor(() => expect(total()).toHaveTextContent('5,500'))
    expect(screen.getByTestId('collection-waived')).toHaveTextContent('1,000')
    expect(preview).toHaveBeenLastCalledWith('s1', { waiveJoiningFee: true, reason: 'Returning member, fee waived' })

    fireEvent.click(waive)
    await waitFor(() => expect(total()).toHaveTextContent('6,500'))
    expect(screen.queryByTestId('collection-waived')).not.toBeInTheDocument()
    fireEvent.click(waive)
    await waitFor(() => expect(total()).toHaveTextContent('5,500'))

    fireEvent.click(screen.getByRole('button', { name: 'Collect and verify' }))
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1))
    expect(action).toHaveBeenCalledWith('pay-1', {
      action: 'collectAndVerify', method: 'CASH', waiveJoiningFee: true, reason: 'Returning member, fee waived',
    })
    // The amount is never sent: the server prices it.
    expect(action.mock.calls[0][1]).not.toHaveProperty('amount')
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'Collected and verified' }))
  })

  it('front desk: Record collection only, no waiver, no start date', async () => {
    withActions(FRONT_DESK)
    openDialog(frontDeskContext)
    await waitFor(() => expect(total()).toHaveTextContent('6,500'))
    expect(screen.getByRole('button', { name: 'Record collection' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Collect and verify' })).not.toBeInTheDocument()
    expect(screen.queryByRole('switch', { name: 'Waive joining fee' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/Start date/)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Record collection' }))
    await waitFor(() => expect(action).toHaveBeenCalledWith('pay-1', { action: 'collect', method: 'CASH' }))
  })

  it('manager without the waiver or start-date permission sees neither control', async () => {
    withActions(MANAGER_NO_EXTRAS)
    openDialog(ownerContext)
    await waitFor(() => expect(total()).toHaveTextContent('6,500'))
    expect(screen.getByRole('button', { name: 'Collect and verify' })).toBeInTheDocument()
    expect(screen.queryByRole('switch')).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/Start date/)).not.toBeInTheDocument()
  })

  it('a past start date within the range needs a reason and shows the server end date', async () => {
    withActions(OWNER)
    openDialog(ownerContext)
    const field = await screen.findByLabelText(/Start date/)
    expect(field).toHaveAttribute('min', '2026-11-08')
    expect(field).toHaveAttribute('max', '2026-12-08')

    fireEvent.change(field, { target: { value: '2026-11-01' } })
    expect(screen.getByText('Choose a date from 2026-11-08 to 2026-12-08.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Record collection' })).toBeDisabled()

    fireEvent.change(field, { target: { value: '2026-11-20' } })
    expect(screen.getByRole('button', { name: 'Record collection' })).toBeDisabled()
    expect(screen.getByTestId('collection-period')).toHaveTextContent('Give the reason to see the end date.')
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: 'Started training on the 20th' } })
    await waitFor(() => expect(preview).toHaveBeenLastCalledWith('s1', {
      startDate: '2026-11-20', reason: 'Started training on the 20th',
    }))
    await waitFor(() => expect(screen.getByTestId('collection-period')).toHaveTextContent(/Dec 20, 2026|20 Dec 2026/))

    fireEvent.click(screen.getByRole('button', { name: 'Record collection' }))
    await waitFor(() => expect(action).toHaveBeenCalledWith('pay-1', {
      action: 'collect', method: 'CASH', startDate: '2026-11-20', reason: 'Started training on the 20th',
    }))
  })

  it('shows the server refusal of a start date in plain words', async () => {
    withActions(OWNER)
    preview.mockImplementation(async (_id, body) => {
      if (body.startDate) throw apiError('start_date_overlaps_previous_period')
      return ok(quote(body)) as never
    })
    openDialog(ownerContext)
    const field = await screen.findByLabelText(/Start date/)
    fireEvent.change(field, { target: { value: '2026-11-20' } })
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: 'Started training on the 20th' } })
    expect(await screen.findByTestId('collection-preview-error')).toHaveTextContent(START_DATE_ERROR_COPY.start_date_overlaps_previous_period)
    expect(screen.getByRole('button', { name: 'Record collection' })).toBeDisabled()
  })

  it('shows the server refusal of the collection itself', async () => {
    withActions(OWNER)
    action.mockRejectedValue(apiError('permission_denied', 403))
    openDialog(ownerContext)
    await waitFor(() => expect(total()).toHaveTextContent('6,500'))
    fireEvent.click(screen.getByRole('button', { name: 'Record collection' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(START_DATE_ERROR_COPY.permission_denied)
  })

  it('a refused collection (payment_already_collected) is worded plainly and the buttons follow the reloaded detail', async () => {
    withActions(OWNER)
    action.mockRejectedValue(apiError('payment_already_collected', 409))
    openDialog(ownerContext)
    await waitFor(() => expect(total()).toHaveTextContent('6,500'))
    const reads = detail.mock.calls.length
    // Someone else collected it meanwhile: the server now offers verify / reject only.
    detail.mockResolvedValue(ok({
      subscription: { ...sub, status: 'ACTIVE' }, payments: [{ ...payment, status: 'STAFF_COLLECTED' }], invoice: null,
      allowedActions: { ...OWNER, recordCollection: no('already_collected'), collectAndVerify: no('already_collected'), verify: yes, reject: yes },
    }) as never)
    fireEvent.click(screen.getByRole('button', { name: 'Collect and verify' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(START_DATE_ERROR_COPY.payment_already_collected)
    await waitFor(() => expect(detail.mock.calls.length).toBeGreaterThan(reads))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Collect and verify' })).not.toBeInTheDocument())
    expect(screen.queryByRole('button', { name: 'Record collection' })).not.toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent(START_DATE_ERROR_COPY.payment_already_collected)
    // The refusal explains it; no second line that reads like a permission problem.
    expect(screen.queryByText(/cannot be collected by you/)).not.toBeInTheDocument()
  })

  it('old server (no allowedActions): the dialog as before, without the record-then-verify hint', async () => {
    withActions(undefined)
    openDialog(ownerContext)
    expect(await screen.findByRole('button', { name: 'Collect and verify' })).toBeInTheDocument()
    expect(screen.queryByText(/record the collection first, then verify/)).not.toBeInTheDocument()
    expect(screen.queryByTestId('collection-breakdown')).not.toBeInTheDocument()
    expect(preview).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Collect and verify' }))
    await waitFor(() => expect(action).toHaveBeenCalledTimes(2))
    expect(action.mock.calls.map((c) => c[1].action)).toEqual(['collect', 'verify'])
  })
})

describe('NEW-425 Subscription Detail', () => {
  const openDetail = async (context: MyContext) => {
    mount(<SubscriptionsPage />, context)
    fireEvent.click(await screen.findByText('Ali Raza'))
    await screen.findByText('Subscription Detail')
  }
  const buttons = () => within(screen.getByRole('dialog')).queryAllByRole('button').map((b) => b.textContent?.trim())

  it('owner: every action the server allows, with the app labels', async () => {
    withActions(OWNER)
    await openDetail(ownerContext)
    await screen.findByRole('button', { name: 'Collect and verify' })
    expect(buttons()).toEqual(expect.arrayContaining(['Record collection', 'Collect and verify', 'Activate without payment', 'Cancel subscription']))
    expect(buttons()).not.toContain('Activate (No Payment)')
  })

  it('front desk: only Record collection', async () => {
    withActions(FRONT_DESK)
    await openDetail(frontDeskContext)
    await screen.findByRole('button', { name: 'Record collection' })
    for (const label of ['Collect and verify', 'Activate without payment', 'Cancel subscription', 'Verify Payment']) {
      expect(screen.queryByRole('button', { name: label })).not.toBeInTheDocument()
    }
  })

  it('the server decides, not the permission list: owner refused an action does not see it', async () => {
    withActions({ ...OWNER, cancel: no('invalid_state'), activateWithoutPayment: no() })
    await openDetail(ownerContext)
    await screen.findByRole('button', { name: 'Collect and verify' })
    expect(screen.queryByRole('button', { name: 'Cancel subscription' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Activate without payment' })).not.toBeInTheDocument()
  })

  // Live retest on server 5720345: after a successful action the dialog asked for the preview again,
  // for a membership that was now active (422 start_date_not_allowed). Nothing is asked after success.
  it('asks for no new preview after a successful collection or activation', async () => {
    withActions(OWNER)
    openDialog(ownerContext)
    await waitFor(() => expect(total()).toHaveTextContent('6,500'))
    const before = preview.mock.calls.length
    fireEvent.click(screen.getByRole('button', { name: 'Collect and verify' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'Collected and verified' }))
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(preview).toHaveBeenCalledTimes(before)
    cleanup()

    await openDetail(ownerContext)
    fireEvent.click(await screen.findByRole('button', { name: 'Activate without payment' }))
    const dialog = await screen.findByRole('dialog', { name: 'Activate without payment' })
    fireEvent.change(within(dialog).getByLabelText(/Start date/), { target: { value: '2026-11-20' } })
    fireEvent.change(within(dialog).getByLabelText(/Reason/), { target: { value: 'Started training on the 20th' } })
    await waitFor(() => expect(within(dialog).getByTestId('collection-period')).toHaveTextContent(/2026/))
    const beforeActivate = preview.mock.calls.length
    fireEvent.click(within(dialog).getByRole('button', { name: 'Activate without payment' }))
    await waitFor(() => expect(activate).toHaveBeenCalledTimes(1))
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(preview).toHaveBeenCalledTimes(beforeActivate)
  })

  it('a refused collection keeps the dialog and its message open while the detail behind follows the server', async () => {
    withActions(OWNER)
    action.mockRejectedValue(apiError('payment_already_collected', 409))
    await openDetail(ownerContext)
    fireEvent.click(await screen.findByRole('button', { name: 'Collect and verify' }))
    const dialog = await screen.findByRole('dialog', { name: 'Collect and verify' })
    await waitFor(() => expect(within(dialog).getByTestId('collection-total')).toHaveTextContent('6,500'))
    detail.mockResolvedValue(ok({
      subscription: { ...sub, status: 'ACTIVE' }, payments: [{ ...payment, status: 'STAFF_COLLECTED' }], invoice: null,
      allowedActions: { ...OWNER, recordCollection: no('already_collected'), collectAndVerify: no('already_collected'), verify: yes, reject: yes },
    }) as never)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Collect and verify' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(START_DATE_ERROR_COPY.payment_already_collected)
    await waitFor(() => expect(within(dialog).queryByRole('button', { name: 'Collect and verify' })).not.toBeInTheDocument())
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(screen.getByRole('dialog', { name: 'Collect and verify' })).toBeInTheDocument()
    expect(within(screen.getByRole('dialog', { name: 'Collect and verify' })).getByRole('alert')).toHaveTextContent(START_DATE_ERROR_COPY.payment_already_collected)
  })

  it('Collect and verify opens the dialog in one-step mode', async () => {
    withActions(OWNER)
    await openDetail(ownerContext)
    fireEvent.click(await screen.findByRole('button', { name: 'Collect and verify' }))
    const dialog = await screen.findByRole('dialog', { name: 'Collect and verify' })
    await waitFor(() => expect(within(dialog).getByTestId('collection-total')).toHaveTextContent('6,500'))
    expect(within(dialog).queryByRole('button', { name: 'Record collection' })).not.toBeInTheDocument()
  })

  it('Activate without payment takes a past start date with a reason', async () => {
    withActions(OWNER)
    await openDetail(ownerContext)
    fireEvent.click(await screen.findByRole('button', { name: 'Activate without payment' }))
    const dialog = await screen.findByRole('dialog', { name: 'Activate without payment' })
    expect(within(dialog).queryByTestId('collection-breakdown')).not.toBeInTheDocument()
    expect(within(dialog).queryByRole('switch')).not.toBeInTheDocument()
    fireEvent.change(within(dialog).getByLabelText(/Start date/), { target: { value: '2026-11-20' } })
    const confirm = within(dialog).getByRole('button', { name: 'Activate without payment' })
    expect(confirm).toBeDisabled()
    fireEvent.change(within(dialog).getByLabelText(/Reason/), { target: { value: 'Started training on the 20th' } })
    await waitFor(() => expect(within(dialog).getByTestId('collection-period')).toHaveTextContent(/Dec 20, 2026|20 Dec 2026/))
    fireEvent.click(confirm)
    await waitFor(() => expect(activate).toHaveBeenCalledWith('s1', { startDate: '2026-11-20', reason: 'Started training on the 20th' }))
  })

  it('Activate without payment shows period_already_ended in plain words', async () => {
    withActions(OWNER)
    activate.mockRejectedValue(apiError('period_already_ended'))
    await openDetail(ownerContext)
    fireEvent.click(await screen.findByRole('button', { name: 'Activate without payment' }))
    const dialog = await screen.findByRole('dialog', { name: 'Activate without payment' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Activate without payment' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(START_DATE_ERROR_COPY.period_already_ended)
    expect(activate).toHaveBeenCalledWith('s1', {})
  })

  it('old server (no allowedActions): the buttons as before', async () => {
    withActions(undefined)
    await openDetail(ownerContext)
    await screen.findByRole('button', { name: 'Activate (No Payment)' })
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cancel subscription' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Collect and verify' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Activate (No Payment)' }))
    await waitFor(() => expect(activate).toHaveBeenCalledWith('s1'))
  })
})
