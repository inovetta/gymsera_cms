import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RecordCollectionDialog } from '@/components/features/payments/record-collection-dialog'
import { EMPTY_CHOICE, readChoice } from '@/components/features/payments/collection-choices'
import { subscriptionsApi } from '@/lib/api/subscriptions'
import { paymentsApi } from '@/lib/api/payments'
import apiClient from '@/lib/api/client'
import { organizationsApi } from '@/lib/api/organizations'
import { ledgerApi } from '@/lib/api/ledger'
import { meApi, MyContext } from '@/lib/api/me'
import { AllowedActions, START_DATE_ERROR_COPY, actionErrorMessage } from '@/lib/subscriptions/allowed-actions'
import { ok } from '../fixtures/team'
import { ownerContext } from '../fixtures/context'

/**
 * Joining-fee waiver on a payment that already has a frozen quote and an issued invoice
 * (gymsera_be fix/waive-joining-fee-on-quoted-request): the switch is back, a reason of 10 to 500
 * characters is required, and the amounts shown are the server's own preview.
 */
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), useParams: () => ({}) }))
const { toast } = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver

const yes = { allowed: true }
const no = (reason = 'permission_denied') => ({ allowed: false, reason })
const ACTIONS = (waive: { allowed: boolean; reason?: string }): AllowedActions => ({
  recordCollection: yes, collectAndVerify: yes, verify: no('invalid_state'), reject: no('invalid_state'),
  activateWithoutPayment: yes, cancel: yes, waiveJoiningFee: waive,
})

const sub = { id: 's1', userId: 'u1', branchId: 'branch-1', membershipPlanId: 'p1', status: 'PENDING', startDate: '2026-12-08', endDate: '2027-01-08', user: { fullName: 'Ali Raza' } }
const LINES = [
  { type: 'MEMBERSHIP', description: 'Essential', amount: 2500 },
  { type: 'JOINING_FEE', description: 'Joining fee', amount: 1500 },
]
const payment = {
  id: 'pay-1', userId: 'u1', branchId: 'branch-1', status: 'PENDING', method: 'CASH', amount: 4000, currency: 'PKR',
  paymentFor: 'MEMBERSHIP', referenceEntityId: 's1', createdAt: '2026-12-08T08:00:00.000Z', quotedTotal: 4000, quotedLines: LINES,
}

/** The server's preview. The total is deliberately not the sum of the lines: the CMS must show `total`. */
const SERVER_TOTAL = 2501
const preview = (body: { waiveJoiningFee?: boolean }) => body.waiveJoiningFee
  ? {
      quotedTotal: SERVER_TOTAL, total: SERVER_TOTAL, currency: 'PKR', waivedAmount: 1500, joiningFeeWaived: true,
      planAmount: 2500, joiningFee: 0, securityFee: 0, startDate: '2026-12-08', endDate: '2027-01-08',
      quotedLines: [LINES[0], { type: 'JOINING_FEE', description: 'Joining fee (waived)', amount: 0, waived: true, originalAmount: 1500 }],
    }
  : { quotedTotal: 4000, total: 4000, currency: 'PKR', waivedAmount: 0, planAmount: 2500, joiningFee: 1500, securityFee: 0, startDate: '2026-12-08', endDate: '2027-01-08', quotedLines: LINES }

let detail: ReturnType<typeof vi.spyOn>
let previewSpy: ReturnType<typeof vi.spyOn>
let action: ReturnType<typeof vi.spyOn>

const withActions = (a: AllowedActions, lines = LINES) =>
  detail.mockResolvedValue(ok({ subscription: { ...sub, quotedTotal: 4000, quotedLines: lines }, payments: [{ ...payment, quotedLines: lines }], invoice: null, allowedActions: a }) as never)

const beforeEachSetup = () => {
  detail = vi.spyOn(subscriptionsApi, 'getStaffSubscription')
  previewSpy = vi.spyOn(subscriptionsApi, 'collectionPreview').mockImplementation(async (_id, body) => ok(preview(body)) as never)
  action = vi.spyOn(paymentsApi, 'paymentAction').mockResolvedValue(ok({}) as never)
  vi.spyOn(organizationsApi, 'getMine').mockResolvedValue(ok({ organization: { status: 'ACTIVE' } }) as never)
  vi.spyOn(organizationsApi, 'getBranches').mockResolvedValue(ok({ branches: [{ id: 'branch-1', timezone: 'Asia/Karachi' }] }) as never)
  vi.spyOn(ledgerApi, 'today').mockResolvedValue(ok({ businessDate: '2026-12-08', ledgerDay: { status: 'OPEN' } }) as never)
}
beforeEach(beforeEachSetup)
afterEach(() => { cleanup(); vi.restoreAllMocks(); toast.mockClear() })

const open = (context: MyContext = ownerContext) => {
  vi.spyOn(meApi, 'getContext').mockResolvedValue(ok(context) as never)
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <RecordCollectionDialog payment={payment as never} onClose={vi.fn()} />
    </QueryClientProvider>
  )
}
const waiveSwitch = () => screen.getByRole('switch', { name: 'Waive joining fee' })
const apiError = (code: string, status = 422) => ({ response: { status, data: { success: false, message: 'server text', code } } })
const REASON = 'Returning member, fee waived'

describe('waiver on a quoted payment: when the switch shows', () => {
  it('shows it when the server allows it and a joining fee is owed', async () => {
    withActions(ACTIONS(yes)); open()
    expect(await screen.findByRole('switch', { name: 'Waive joining fee' })).toHaveAttribute('aria-checked', 'false')
  })
  it('hides it without the permission', async () => {
    withActions(ACTIONS(no())); open()
    await screen.findByTestId('collection-line-JOINING_FEE')
    expect(screen.queryByRole('switch', { name: 'Waive joining fee' })).not.toBeInTheDocument()
  })
  it('hides it for a family payment (the server refuses with family_quote_required)', async () => {
    withActions(ACTIONS(no('family_quote_required'))); open()
    await screen.findByTestId('collection-line-JOINING_FEE')
    expect(screen.queryByRole('switch', { name: 'Waive joining fee' })).not.toBeInTheDocument()
  })
  it('shows it when the server allows it, even if the local lines show no joining fee (the lines are display only)', async () => {
    const noFee = [LINES[0], { type: 'JOINING_FEE', description: 'Joining fee', amount: 0 }]
    withActions(ACTIONS(yes), noFee)
    previewSpy.mockResolvedValue(ok({ ...preview({}), quotedLines: noFee, joiningFee: 0 }) as never)
    open()
    await screen.findByTestId('collection-line-JOINING_FEE')
    expect(screen.getByRole('switch', { name: 'Waive joining fee' })).toBeInTheDocument()
  })
  it('hides it when the server says not allowed, even if the local lines show a joining fee', async () => {
    withActions(ACTIONS(no('joining_fee_not_owed'))); open()
    await screen.findByTestId('collection-line-JOINING_FEE')
    expect(screen.queryByRole('switch', { name: 'Waive joining fee' })).not.toBeInTheDocument()
  })
  it('hides it when the server sent no allowedActions for the waiver at all', async () => {
    withActions({ ...ACTIONS(yes), waiveJoiningFee: undefined } as never); open()
    await screen.findByTestId('collection-line-JOINING_FEE')
    expect(screen.queryByRole('switch', { name: 'Waive joining fee' })).not.toBeInTheDocument()
  })
})

describe('waiver on a quoted payment: reason, preview and what is sent', () => {
  it('requires a 10 to 500 character reason, shows the server total and the struck original, and sends both', async () => {
    withActions(ACTIONS(yes)); open()
    await waitFor(() => expect(screen.getByTestId('collection-lines-total')).toHaveTextContent('4,000'))
    // Switch off: nothing about a waiver is sent.
    expect(previewSpy).toHaveBeenLastCalledWith('s1', {})

    fireEvent.click(waiveSwitch())
    const collect = screen.getByRole('button', { name: 'Collect and verify' })
    const record = screen.getByRole('button', { name: 'Record collection' })
    expect(collect).toBeDisabled(); expect(record).toBeDisabled()
    expect(screen.getByTestId('reason-count')).toHaveTextContent('0/500')
    // No reason yet: the server would refuse the preview, so it is not asked.
    expect(previewSpy).not.toHaveBeenCalledWith('s1', expect.objectContaining({ waiveJoiningFee: true }))

    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: 'too short' } })
    expect(collect).toBeDisabled()
    expect(screen.getByTestId('reason-count')).toHaveTextContent('9/500')

    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: REASON } })
    expect(collect).toBeEnabled()
    await waitFor(() => expect(previewSpy).toHaveBeenLastCalledWith('s1', { waiveJoiningFee: true, reason: REASON }))

    // The total is exactly the server's data.total, not 4,000 − 1,500.
    await waitFor(() => expect(screen.getByTestId('collection-lines-total')).toHaveTextContent('2,501'))
    expect(screen.getByTestId('collection-waived')).toHaveTextContent('1,500')
    const fee = screen.getByTestId('collection-line-JOINING_FEE')
    expect(within(fee).getByTestId('collection-line-JOINING_FEE-original').tagName).toBe('S')
    expect(fee).toHaveTextContent(/1,500/); expect(fee).toHaveTextContent('Waived')

    fireEvent.click(collect)
    await waitFor(() => expect(action).toHaveBeenCalledWith('pay-1', { action: 'collectAndVerify', method: 'CASH', waiveJoiningFee: true, reason: REASON }))
  })

  it('Record collection sends the waiver and reason too', async () => {
    withActions(ACTIONS(yes)); open()
    await screen.findByRole('switch', { name: 'Waive joining fee' })
    fireEvent.click(waiveSwitch())
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: REASON } })
    await waitFor(() => expect(screen.getByTestId('collection-lines-total')).toHaveTextContent('2,501'))
    fireEvent.click(screen.getByRole('button', { name: 'Record collection' }))
    await waitFor(() => expect(action).toHaveBeenCalledWith('pay-1', { action: 'collect', method: 'CASH', waiveJoiningFee: true, reason: REASON }))
  })

  it('sends neither waiveJoiningFee nor reason when the switch is off, even after it was on', async () => {
    withActions(ACTIONS(yes)); open()
    await screen.findByRole('switch', { name: 'Waive joining fee' })
    fireEvent.click(waiveSwitch())
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: REASON } })
    fireEvent.click(waiveSwitch())
    await waitFor(() => expect(screen.getByTestId('collection-lines-total')).toHaveTextContent('4,000'))
    fireEvent.click(screen.getByRole('button', { name: 'Collect and verify' }))
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1))
    expect(action.mock.calls[0][1]).toEqual({ action: 'collectAndVerify', method: 'CASH' })
  })

  // Mutation check (done by hand, see the report): taking `reasonError` out of `readChoice` makes this test fail.
  it('the reason gate: a waiver with a short or missing reason is not ready and carries no body', () => {
    const waiver = ACTIONS(yes)
    for (const reason of ['', '         ', 'too short', ' 9 chars  ']) {
      const read = readChoice(waiver, { ...EMPTY_CHOICE, waive: true, reason })
      expect(read.ready).toBe(false)
      expect(read.reasonProblem).toBeTruthy()
    }
    expect(readChoice(waiver, { ...EMPTY_CHOICE, waive: true, reason: `  ${REASON}  ` }).body).toEqual({ waiveJoiningFee: true, reason: REASON })
    expect(readChoice(waiver, { ...EMPTY_CHOICE, waive: true, reason: REASON }).ready).toBe(true)
    // Off: no waiver, no reason.
    expect(readChoice(waiver, { ...EMPTY_CHOICE, waive: false, reason: REASON }).body).toEqual({})
  })

  it('the reason box stops at 500 characters', async () => {
    withActions(ACTIONS(yes)); open()
    await screen.findByRole('switch', { name: 'Waive joining fee' })
    fireEvent.click(waiveSwitch())
    expect(screen.getByLabelText(/Reason/)).toHaveAttribute('maxlength', '500')
  })
})

describe('waiver errors in plain words', () => {
  const CODES = [
    'joining_fee_waiver_reason_required', 'permission_denied', 'joining_fee_not_owed', 'payment_already_collected',
    'subscription_not_collectable', 'joining_fee_invoice_unavailable', 'joining_fee_waiver_audit_failed', 'family_quote_required',
    'joining_fee_waiver_not_allowed_online', 'joining_fee_waiver_unavailable',
  ]
  const STATUS: Record<string, number> = {
    joining_fee_waiver_reason_required: 422, joining_fee_waiver_not_allowed_online: 422, permission_denied: 403,
    joining_fee_waiver_audit_failed: 500,
  }
  it.each(CODES)('words %s without showing the code', (code) => {
    const text = actionErrorMessage(apiError(code, STATUS[code] ?? 409))
    expect(text).toBe(START_DATE_ERROR_COPY[code])
    expect(text).toBeTruthy()
    expect(text).not.toMatch(/[a-z]+_[a-z]+/)
  })

  it('reads the code from a 500 body: the audit failure shows its plain message, not the code or a crash', async () => {
    withActions(ACTIONS(yes)); open()
    await screen.findByRole('switch', { name: 'Waive joining fee' })
    action.mockRejectedValueOnce(apiError('joining_fee_waiver_audit_failed', 500))
    fireEvent.click(waiveSwitch())
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: REASON } })
    await waitFor(() => expect(screen.getByTestId('collection-lines-total')).toHaveTextContent('2,501'))
    fireEvent.click(screen.getByRole('button', { name: 'Collect and verify' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(START_DATE_ERROR_COPY.joining_fee_waiver_audit_failed)
    expect(alert.textContent).not.toMatch(/joining_fee|audit_failed|server text/)
    // The dialog is still usable: a retry is possible.
    expect(screen.getByRole('button', { name: 'Collect and verify' })).toBeEnabled()
  })

  it('validation_failed is worded only when it is about the waiver flag', () => {
    const waiverFlag = { response: { status: 422, data: { code: 'validation_failed', message: 'waiveJoiningFee must be a boolean.' } } }
    const other = { response: { status: 422, data: { code: 'validation_failed', message: 'startDate is not a date.' } } }
    const text = actionErrorMessage(waiverFlag)
    expect(text).toMatch(/waiver request was not valid/)
    expect(text).not.toMatch(/validation_failed|boolean/)
    // Any other validation refusal keeps the server's own text (the caller falls back to it).
    expect(actionErrorMessage(other)).toBeNull()
  })

  it('shows the plain message in the dialog when collecting is refused', async () => {
    withActions(ACTIONS(yes)); open()
    await screen.findByRole('switch', { name: 'Waive joining fee' })
    action.mockRejectedValueOnce(apiError('joining_fee_invoice_unavailable', 409))
    fireEvent.click(waiveSwitch())
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: REASON } })
    await waitFor(() => expect(screen.getByTestId('collection-lines-total')).toHaveTextContent('2,501'))
    fireEvent.click(screen.getByRole('button', { name: 'Collect and verify' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(START_DATE_ERROR_COPY.joining_fee_invoice_unavailable)
    expect(alert.textContent).not.toContain('joining_fee_invoice_unavailable')
  })
})

describe('online and gateway payments', () => {
  it('hides the switch and says why when the server refuses the waiver for an online payment', async () => {
    withActions(ACTIONS(no('joining_fee_waiver_not_allowed_online'))); open()
    await screen.findByTestId('collection-line-JOINING_FEE')
    expect(screen.queryByRole('switch', { name: 'Waive joining fee' })).not.toBeInTheDocument()
    const note = await screen.findByTestId('waive-online-note')
    expect(note).toHaveTextContent('The joining fee cannot be waived on an online payment')
    expect(note.textContent).not.toMatch(/_/)
  })
  it('shows no online note for any other reason (permission, family, not owed)', async () => {
    for (const reason of ['permission_denied', 'family_quote_required', 'joining_fee_not_owed']) {
      withActions(ACTIONS(no(reason))); open()
      await screen.findByTestId('collection-line-JOINING_FEE')
      expect(screen.queryByTestId('waive-online-note')).not.toBeInTheDocument()
      cleanup(); vi.restoreAllMocks(); beforeEachSetup()
    }
  })
  it('the approval breakdown says it too', async () => {
    const { ChargeBreakdown } = await import('@/components/features/payments/charge-breakdown')
    render(<QueryClientProvider client={new QueryClient()}><ChargeBreakdown quoted={{ total: 4000, lines: LINES as never }} mayWaive={false} onlineNote currency="PKR" /></QueryClientProvider>)
    expect(screen.getByTestId('waive-online-note')).toHaveTextContent('cannot be waived on an online payment')
    expect(screen.queryByRole('switch')).not.toBeInTheDocument()
  })
})

describe('batch collection', () => {
  it('sends one waiver and one reason for the whole batch, and nothing extra when off', async () => {
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue({ data: { data: { collected: 2 } } } as never)
    await paymentsApi.batchCollect(['a', 'b'])
    expect(post).toHaveBeenLastCalledWith('/payments/collection-action', { paymentIds: ['a', 'b'] })
    await paymentsApi.batchCollect(['a', 'b'], { waiveJoiningFee: false, reason: REASON })
    expect(post).toHaveBeenLastCalledWith('/payments/collection-action', { paymentIds: ['a', 'b'] })
    await paymentsApi.batchCollect(['a', 'b'], { waiveJoiningFee: true, reason: `  ${REASON} ` })
    expect(post).toHaveBeenLastCalledWith('/payments/collection-action', { paymentIds: ['a', 'b'], waiveJoiningFee: true, reason: REASON })
  })
})

describe('approval breakdown (verify path) on a quoted payment', () => {
  it('offers the switch with a reason box whenever the server allows it, with no regard to the local lines', async () => {
    const { ChargeBreakdown } = await import('@/components/features/payments/charge-breakdown')
    const onReason = vi.fn(); const onWaive = vi.fn()
    const quoted = { total: 4000, lines: LINES as never }
    const view = (waive: boolean, q = quoted, mayWaive = true) => (
      <QueryClientProvider client={new QueryClient()}>
        <ChargeBreakdown quoted={q} mayWaive={mayWaive} waive={waive} onWaiveChange={onWaive} reason="" onReasonChange={onReason} currency="PKR" />
      </QueryClientProvider>
    )
    const { rerender } = render(view(false))
    expect(screen.getByRole('switch', { name: /waive joining fee/i })).toBeInTheDocument()
    expect(screen.queryByLabelText(/Reason/)).not.toBeInTheDocument()
    rerender(view(true))
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: REASON } })
    expect(onReason).toHaveBeenCalledWith(REASON)
    expect(screen.getByTestId('waive-reason-count')).toHaveTextContent('0/500')
    // The lines are display only: with no joining-fee line the switch still follows the server's gate (mayWaive).
    rerender(view(false, { total: 2500, lines: [LINES[0]] as never }))
    expect(screen.getByRole('switch', { name: /waive joining fee/i })).toBeInTheDocument()
    rerender(view(false, quoted, false))
    expect(screen.queryByRole('switch', { name: /waive joining fee/i })).not.toBeInTheDocument()
  })
  it('offers no switch when the server gave no gate (mayWaive absent), whatever the lines show', async () => {
    const { ChargeBreakdown } = await import('@/components/features/payments/charge-breakdown')
    render(<QueryClientProvider client={new QueryClient()}><ChargeBreakdown quoted={{ total: 4000, lines: LINES as never }} onWaiveChange={vi.fn()} currency="PKR" /></QueryClientProvider>)
    expect(screen.queryByRole('switch', { name: /waive joining fee/i })).not.toBeInTheDocument()
  })
})
