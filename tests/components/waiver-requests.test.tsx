import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { cleanup, render, screen, fireEvent, waitFor, within, act } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RecordCollectionDialog } from '@/components/features/payments/record-collection-dialog'
import { VerifyPaymentDialog } from '@/components/features/payments/verify-payment-dialog'
import { WaiverRequestsList, useWaiverRequests } from '@/components/features/waiver/waiver-requests-list'
import ApprovalsPage from '@/app/(dashboard)/gym/approvals/page'
import FamilyDetailPage from '@/app/(dashboard)/gym/family/[id]/page'
import { subscriptionsApi } from '@/lib/api/subscriptions'
import { paymentsApi } from '@/lib/api/payments'
import { familyApi } from '@/lib/api/family'
import { approvalsApi } from '@/lib/api/approvals'
import { organizationsApi } from '@/lib/api/organizations'
import { ledgerApi } from '@/lib/api/ledger'
import { waiverRequestsApi } from '@/lib/api/waiver-requests'
import { meApi, MyContext } from '@/lib/api/me'
import { WAIVER_COPY, WAIVER_ERROR_COPY, waiverErrorMessage } from '@/lib/waiver/copy'
import { resolveNotificationPath } from '@/lib/notifications/links'
import { actionErrorMessage, type AllowedActions } from '@/lib/subscriptions/allowed-actions'
import { ok } from '../fixtures/team'
import { frontDeskContext, ownerContext, withPermissions } from '../fixtures/context'

/**
 * Joining-fee waiver requests (gymsera_be docs/changes/FRONT-DESK-WAIVER-REQUESTS.md): collection staff ask, an
 * approver decides, the server applies it when the collection is recorded. Asking records no money.
 */
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  useParams: () => ({ id: 'f1' }),
  usePathname: () => '/gym/family',
  useSearchParams: () => ({ get: (key: string) => (key === 'tab' ? 'waivers' : null) }),
}))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/layout/header', () => ({ Header: () => <div /> }))
const { toast } = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/hooks/use-auth', () => ({ useAuth: () => ({ user: { id: 'user-1', role: 'MEMBER' }, isPlatformAdmin: false, isGymHost: false }) }))
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver

const yes = { allowed: true, reasonCode: null }
const no = (reasonCode = 'permission_denied') => ({ allowed: false, reasonCode })
const base = { recordCollection: yes, collectAndVerify: no(), verify: no(), reject: no(), activateWithoutPayment: no(), cancel: no(), setStartDate: no() }
/** Front Desk: collects, may not waive, may ask (the server's two actions). */
const FRONT_DESK: AllowedActions = { ...base, waiveJoiningFee: no(), requestJoiningFeeWaiver: yes }
/** Owner or Org Admin: waives directly, so there is nothing to ask. Family payments too. */
const OWNER: AllowedActions = { ...base, collectAndVerify: yes, waiveJoiningFee: yes, requestJoiningFeeWaiver: no('direct_waiver_available') }

const sub = { id: 's1', userId: 'u1', branchId: 'branch-1', membershipPlanId: 'p1', status: 'PENDING', startDate: '2027-01-08', endDate: '2027-02-08', user: { fullName: 'Ali Raza' }, plan: { name: 'Monthly' } }
const payment = { id: 'pay-1', userId: 'u1', branchId: 'branch-1', status: 'PENDING', method: 'CASH', amount: 6500, currency: 'PKR', paymentFor: 'MEMBERSHIP', referenceEntityId: 's1', createdAt: '2027-01-08T08:00:00.000Z', user: { fullName: 'Ali Raza' } }
const quote = (over: Record<string, unknown> = {}) => ({ planAmount: 5000, joiningFee: 1000, securityFee: 500, waivedAmount: 0, total: 6500, startDate: '2027-01-08', endDate: '2027-02-08', currency: 'PKR', ...over })
const REASON = 'Returning member, fee waived by agreement'
const apiError = (code: string, status = 422) => ({ response: { status, data: { success: false, message: 'raw server text 403', code } } })
const FAMILY_PAYMENT = { ...payment, familyId: 'fam-1', targetType: 'FAMILY' }
const OPEN = { waiveJoiningFee: no(), requestJoiningFeeWaiver: no('waiver_request_already_open') }
/** The preview's `waiverRequest`: the latest request, any status. */
const wr = (status: string, over: Record<string, unknown> = {}) => ({
  id: 'w1', targetType: 'PAYMENT', targetId: 'pay-1', status, reason: REASON, joiningFeeAmount: 1000, requestedAt: '2027-01-08T08:00:00.000Z',
  decidedAt: null, decisionNote: null, cancelReason: null, requester: { id: 'u-desk', name: 'Sana Malik' }, ...over,
})
const request = (over: Record<string, unknown> = {}) => ({
  id: 'w1', targetType: 'PAYMENT', targetId: 'pay-1', branchId: 'branch-1', status: 'PENDING', reason: REASON, requestedBy: 'u-desk',
  requestedAt: new Date(Date.now() - 5 * 60_000).toISOString(), joiningFeeAmount: 1000, requester: { id: 'u-desk', name: 'Sana Malik' }, memberName: 'Ali Raza', planName: 'Monthly', branchName: 'Uptown', currency: 'PKR', ...over,
})

let preview: ReturnType<typeof vi.spyOn>
let create: ReturnType<typeof vi.spyOn>
let action: ReturnType<typeof vi.spyOn>
let detail: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  detail = vi.spyOn(subscriptionsApi, 'getStaffSubscription')
  preview = vi.spyOn(subscriptionsApi, 'collectionPreview').mockResolvedValue(ok(quote()) as never)
  create = vi.spyOn(waiverRequestsApi, 'create').mockResolvedValue(ok({ request: request() }) as never)
  action = vi.spyOn(paymentsApi, 'paymentAction').mockResolvedValue(ok({ payment }) as never)
  vi.spyOn(paymentsApi, 'getPayment').mockResolvedValue(ok({ payment }) as never)
  vi.spyOn(familyApi, 'listFamilies').mockResolvedValue(ok({ families: [] }) as never)
  vi.spyOn(organizationsApi, 'getMine').mockResolvedValue(ok({ organization: { status: 'ACTIVE' } }) as never)
  vi.spyOn(organizationsApi, 'getBranches').mockResolvedValue(ok({ branches: [{ id: 'branch-1', timezone: 'Asia/Karachi' }] }) as never)
  vi.spyOn(ledgerApi, 'today').mockResolvedValue(ok({ businessDate: '2027-01-08', ledgerDay: { status: 'OPEN' } }) as never)
  vi.spyOn(approvalsApi, 'list').mockResolvedValue(ok([]) as never)
})
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); toast.mockClear() })

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
const withActions = (allowedActions: AllowedActions) => detail.mockResolvedValue(ok({ subscription: sub, payments: [payment], invoice: null, allowedActions }) as never)
const mount = (node: React.ReactElement, context: MyContext) => {
  vi.spyOn(meApi, 'getContext').mockResolvedValue(ok(context) as never)
  return render(<QueryClientProvider client={client()}>{node}</QueryClientProvider>)
}
const openDialog = (context: MyContext, pay: Record<string, unknown> = payment) => mount(<RecordCollectionDialog payment={pay as never} onClose={vi.fn()} />, context)
const typeReason = (text = REASON) => fireEvent.change(screen.getByPlaceholderText(WAIVER_COPY.reasonPlaceholder), { target: { value: text } })
const askButton = () => screen.findByRole('button', { name: WAIVER_COPY.ask })

/** The server's answer once the request exists: the preview now carries it. */
const serverHasRequest = (status = 'PENDING', over: Record<string, unknown> = {}) =>
  preview.mockResolvedValue(ok(quote({ waiverRequest: wr(status, over), allowedActions: OPEN })) as never)
const sendRequest = async () => {
  create.mockImplementation((async () => { serverHasRequest(); return ok({ request: request() }) }) as never)
  const button = await askButton()
  typeReason()
  fireEvent.click(button)
  await screen.findByText(WAIVER_COPY.requested)
}

describe('1. Ask for a waiver (the server says this person may ask)', () => {
  it('Front Desk sees the ask button and no waive switch', async () => {
    withActions(FRONT_DESK)
    openDialog(frontDeskContext)
    expect(await askButton()).toBeInTheDocument()
    expect(screen.queryByRole('switch')).not.toBeInTheDocument()
  })

  it('sends the request with the trimmed reason, records no money, and says it is waiting', async () => {
    withActions(FRONT_DESK)
    openDialog(frontDeskContext)
    create.mockImplementation((async () => { serverHasRequest(); return ok({ request: request() }) }) as never)
    const button = await askButton()
    typeReason(`  ${REASON}  `)
    fireEvent.click(button)
    expect(await screen.findByText(WAIVER_COPY.requested)).toBeInTheDocument()
    expect(create).toHaveBeenCalledWith({ targetType: 'PAYMENT', targetId: 'pay-1', reason: REASON })
    expect(action).not.toHaveBeenCalled()
    expect(screen.getByText(WAIVER_COPY.requestedNote)).toBeInTheDocument()
  })

  it('needs a reason of 10 characters or more before anything is sent', async () => {
    withActions(FRONT_DESK)
    openDialog(frontDeskContext)
    const button = await askButton()
    typeReason('too short')
    fireEvent.click(button)
    expect(await screen.findByText('Give a reason of at least 10 characters.')).toBeInTheDocument()
    expect(create).not.toHaveBeenCalled()
  })

  it('is not offered when the server says there is no joining fee to waive', async () => {
    withActions({ ...FRONT_DESK, requestJoiningFeeWaiver: no('joining_fee_not_owed') })
    openDialog(frontDeskContext)
    await screen.findByTestId('collection-total')
    expect(screen.queryByRole('button', { name: WAIVER_COPY.ask })).not.toBeInTheDocument()
  })

  it('is not offered for an online payment: the server says so and the dialog explains', async () => {
    withActions({ ...FRONT_DESK, requestJoiningFeeWaiver: no('joining_fee_waiver_not_allowed_online') })
    openDialog(frontDeskContext, { ...payment, method: 'ONLINE' })
    expect(await screen.findByTestId('waive-online-note')).toHaveTextContent('cash or bank-transfer')
    expect(screen.queryByRole('button', { name: WAIVER_COPY.ask })).not.toBeInTheDocument()
  })

  it('is not offered to a person the server refuses (no collection permission)', async () => {
    withActions({ ...FRONT_DESK, requestJoiningFeeWaiver: no('permission_denied') })
    openDialog(frontDeskContext)
    await screen.findByTestId('collection-total')
    expect(screen.queryByRole('button', { name: WAIVER_COPY.ask })).not.toBeInTheDocument()
  })

  it('the CMS does not guess: a cash payment with no `requestJoiningFeeWaiver` shows no ask', async () => {
    withActions({ ...base, waiveJoiningFee: no() })
    openDialog(frontDeskContext)
    await screen.findByTestId('collection-total')
    expect(screen.queryByRole('button', { name: WAIVER_COPY.ask })).not.toBeInTheDocument()
  })

  it('the preview’s own actions win over the membership’s (read again on every poll)', async () => {
    withActions(FRONT_DESK)
    preview.mockResolvedValue(ok(quote({ allowedActions: { waiveJoiningFee: no(), requestJoiningFeeWaiver: no('joining_fee_not_owed') } })) as never)
    openDialog(frontDeskContext)
    await screen.findByTestId('collection-total')
    await waitFor(() => expect(screen.queryByRole('button', { name: WAIVER_COPY.ask })).not.toBeInTheDocument())
  })

  it('a request already open (made on another screen) opens as waiting, with nothing to ask', async () => {
    withActions({ ...FRONT_DESK, requestJoiningFeeWaiver: no('waiver_request_already_open') })
    serverHasRequest()
    openDialog(frontDeskContext)
    expect(await screen.findByTestId('waiver-waiting')).toHaveTextContent(WAIVER_COPY.requested)
    expect(screen.queryByRole('button', { name: WAIVER_COPY.ask })).not.toBeInTheDocument()
  })

  it('asking again while one is open reads as waiting, not as an error', async () => {
    create.mockImplementation((async () => { serverHasRequest(); throw apiError('waiver_request_already_open', 409) }) as never)
    withActions(FRONT_DESK)
    openDialog(frontDeskContext)
    const button = await askButton()
    typeReason()
    fireEvent.click(button)
    expect(await screen.findByText(WAIVER_COPY.requested)).toBeInTheDocument()
    expect(screen.queryByTestId('waiver-ask-error')).not.toBeInTheDocument()
  })
})

describe('1. The direct switch (people who can waive)', () => {
  it('the owner keeps the waive switch with its reason and has no ask button', async () => {
    withActions(OWNER)
    openDialog(ownerContext)
    expect(await screen.findByRole('switch')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: WAIVER_COPY.ask })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('switch'))
    expect(await screen.findByLabelText(/Reason/)).toBeInTheDocument()
  })
})

describe('1. A family payment', () => {
  it('Front Desk asks for the whole family: the request names the family the payment carries', async () => {
    withActions(FRONT_DESK)
    const families = vi.spyOn(familyApi, 'listFamilies')
    openDialog(frontDeskContext, FAMILY_PAYMENT)
    expect(await screen.findByText(/waived for the whole family/)).toBeInTheDocument()
    typeReason()
    create.mockImplementation((async () => { serverHasRequest('PENDING', { targetType: 'FAMILY', targetId: 'fam-1' }); return ok({ request: request() }) }) as never)
    fireEvent.click(await askButton())
    await screen.findByText(WAIVER_COPY.requested)
    expect(create).toHaveBeenCalledWith({ targetType: 'FAMILY', targetId: 'fam-1', reason: REASON })
    // The family list is no longer read to find the family.
    expect(families).not.toHaveBeenCalled()
  })

  it('a payment that is not a family payment asks for the payment', async () => {
    withActions(FRONT_DESK)
    openDialog(frontDeskContext, { ...payment, familyId: null })
    const button = await askButton()
    typeReason()
    fireEvent.click(button)
    await waitFor(() => expect(create).toHaveBeenCalledWith({ targetType: 'PAYMENT', targetId: 'pay-1', reason: REASON }))
  })

  it('the owner waives a family fee directly: the switch, no request raised, the collection carries the waiver', async () => {
    withActions(OWNER)
    openDialog(ownerContext, FAMILY_PAYMENT)
    fireEvent.click(await screen.findByRole('switch'))
    fireEvent.change(await screen.findByLabelText(/Reason/), { target: { value: REASON } })
    expect(screen.queryByRole('button', { name: WAIVER_COPY.ask })).not.toBeInTheDocument()
    const record = await screen.findByRole('button', { name: 'Record collection' })
    await waitFor(() => expect(preview).toHaveBeenLastCalledWith('s1', expect.objectContaining({ waiveJoiningFee: true, reason: REASON })))
    await waitFor(() => expect(record).not.toBeDisabled())
    fireEvent.click(record)
    await waitFor(() => expect(action).toHaveBeenCalledWith('pay-1', expect.objectContaining({ waiveJoiningFee: true, reason: REASON })))
    expect(create).not.toHaveBeenCalled()
  })
})

describe('2. After the decision (the server’s status)', () => {
  for (const [status, testId] of [['DECLINED', 'waiver-declined'], ['CANCELLED', 'waiver-cancelled'], ['APPROVED', 'waiver-approved'], ['PENDING', 'waiver-waiting']] as const) {
    for (const code of ['waiver_request_already_open', 'waiver_already_approved', 'some_other_refusal']) {
      it(`a prior ${status} request with requestJoiningFeeWaiver not allowed (${code}): the status shows, the ask form does not`, async () => {
        withActions({ ...FRONT_DESK, requestJoiningFeeWaiver: no(code) })
        preview.mockResolvedValue(ok(quote({
          waiverRequest: wr(status, { decidedAt: '2027-01-08T09:00:00.000Z', decisionNote: 'Not now', cancelReason: 'QUOTE_CHANGED' }),
          allowedActions: { waiveJoiningFee: no(), requestJoiningFeeWaiver: no(code) },
        })) as never)
        openDialog(frontDeskContext)
        expect(await screen.findByTestId(testId)).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: WAIVER_COPY.ask })).not.toBeInTheDocument()
        expect(screen.queryByPlaceholderText(WAIVER_COPY.reasonPlaceholder)).not.toBeInTheDocument()
        expect(screen.queryByTestId('waiver-reason-count')).not.toBeInTheDocument()
      })
    }
  }

  it('approved: the final total has no joining fee and shows who asked and approved', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    withActions(FRONT_DESK)
    openDialog(frontDeskContext)
    await sendRequest()
    preview.mockResolvedValue(ok(quote({
      total: 5500, waivedAmount: 1000, joiningFeeWaived: true,
      waiverRequest: wr('APPROVED', { decidedAt: '2027-01-08T09:00:00.000Z', approver: { name: 'Hamid Khan' }, approvedBy: { name: 'Hamid Khan' } }),
      allowedActions: { waiveJoiningFee: no(), requestJoiningFeeWaiver: no('waiver_already_approved') },
    })) as never)
    await act(async () => { await vi.advanceTimersByTimeAsync(8_500) })
    expect(await screen.findByTestId('waiver-approved')).toHaveTextContent(WAIVER_COPY.approved)
    expect(screen.getByTestId('waiver-final-total')).toHaveTextContent('5,500')
    expect(screen.getByTestId('waiver-provenance')).toHaveTextContent('Asked by Sana Malik')
    expect(screen.getByTestId('waiver-provenance')).toHaveTextContent('Approved by Hamid Khan')
    expect(screen.queryByRole('button', { name: WAIVER_COPY.ask })).not.toBeInTheDocument()
  })

  it('declined: the normal total stays, their note shows, and they may ask again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    withActions(FRONT_DESK)
    openDialog(frontDeskContext)
    await sendRequest()
    preview.mockResolvedValue(ok(quote({
      waiverRequest: wr('DECLINED', { decidedAt: '2027-01-08T09:00:00.000Z', decisionNote: 'Not for new joiners' }),
      allowedActions: { waiveJoiningFee: no(), requestJoiningFeeWaiver: yes },
    })) as never)
    await act(async () => { await vi.advanceTimersByTimeAsync(8_500) })
    expect(await screen.findByTestId('waiver-declined')).toHaveTextContent(WAIVER_COPY.declined)
    expect(screen.getByTestId('waiver-decision-note')).toHaveTextContent('Not for new joiners')
    expect(screen.getByTestId('waiver-final-total')).toHaveTextContent('6,500')
    expect(screen.getByRole('button', { name: WAIVER_COPY.ask })).toBeInTheDocument()
  })

  const CANCELLED: Array<[string | null, string]> = [
    ['QUOTE_CHANGED', 'The price changed'],
    ['PAYMENT_METHOD_CHANGED', 'The payment method changed'],
    ['START_DATE_CHANGED', 'The start date changed'],
    ['Collection proceeded without an approved waiver.', 'The collection changed'],
    ['TARGET_CHANGED_BEFORE_DECISION', 'changed before anyone decided'],
    ['DIRECT_WAIVER_APPLIED', 'waived directly'],
    ['COLLECTION_WITHOUT_APPROVED_WAIVER', 'normal total was collected'],
    ['QUOTE_CHANGED_AT_COLLECTION', 'Nothing was collected'],
    [null, 'The collection changed'],
  ]
  for (const [cancelReason, words] of CANCELLED) {
    it(`cancelled (${cancelReason ?? 'no reason'}): says so, never shows the raw reason, and lets them ask again`, async () => {
      withActions({ ...FRONT_DESK, requestJoiningFeeWaiver: no('waiver_request_already_open') })
      preview.mockResolvedValue(ok(quote({
        waiverRequest: wr('CANCELLED', { cancelReason, decidedAt: '2027-01-08T09:00:00.000Z' }),
        allowedActions: { waiveJoiningFee: no(), requestJoiningFeeWaiver: yes },
      })) as never)
      openDialog(frontDeskContext)
      const note = await screen.findByTestId('waiver-cancelled')
      expect(note).toHaveTextContent(words)
      expect(note).not.toHaveTextContent(/QUOTE_CHANGED|_CHANGED|proceeded without/)
      expect(screen.getByRole('button', { name: WAIVER_COPY.ask })).toBeInTheDocument()
    })
  }

  it('the CMS no longer guesses a cancel from a method change: it follows the server', async () => {
    withActions(FRONT_DESK)
    openDialog(frontDeskContext)
    await sendRequest()
    fireEvent.change(screen.getByLabelText('Method received'), { target: { value: 'CARD' } })
    expect(screen.queryByTestId('waiver-cancelled')).not.toBeInTheDocument()
    expect(screen.getByTestId('waiver-waiting')).toBeInTheDocument()
  })

  it('recording the collection with an approved waiver says so in the confirmation', async () => {
    preview.mockResolvedValue(ok(quote({
      total: 5500, waivedAmount: 1000, joiningFeeWaived: true,
      waiverRequest: wr('APPROVED', { approvedBy: { name: 'Hamid Khan' } }),
      allowedActions: { waiveJoiningFee: no(), requestJoiningFeeWaiver: no('waiver_already_approved') },
    })) as never)
    action.mockResolvedValue(ok({ payment, joiningFeeWaiver: { reason: REASON, approvedBy: { name: 'Hamid Khan' } } }) as never)
    withActions(FRONT_DESK)
    openDialog(frontDeskContext)
    const record = await screen.findByRole('button', { name: 'Record collection' })
    await screen.findByTestId('waiver-approved')
    await waitFor(() => expect(record).not.toBeDisabled())
    fireEvent.click(record)
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: expect.stringContaining('Joining fee waived, approved by Hamid Khan') })))
  })
})

describe('5. Every coded error is plain', () => {
  const CASES: Array<[string, number, string]> = [
    ['permission_denied', 403, 'Ask a manager or the owner'],
    ['validation_failed', 422, 'Check the reason'],
    ['joining_fee_waiver_reason_required', 422, '10 to 500 characters'],
    ['joining_fee_waiver_not_allowed_online', 422, 'cash or bank-transfer'],
    ['joining_fee_not_owed', 409, 'no joining fee to waive'],
    ['waiver_request_already_open', 409, 'already been requested'],
    ['waiver_already_approved', 409, 'already been approved'],
    ['waiver_request_quote_changed_at_collection', 409, 'price changed'],
    ['waiver_request_stale', 409, 'The collection changed'],
    ['waiver_request_decided', 409, 'already decided'],
    ['waiver_request_not_found', 404, 'no longer exists'],
    ['waiver_target_type_invalid', 422, 'could not be matched'],
    ['family_collection_not_found', 404, 'no longer waiting for collection'],
    ['payment_not_awaiting_collection', 409, 'no longer waiting for collection'],
    ['joining_fee_invoice_unavailable', 409, 'no open invoice'],
    ['joining_fee_waiver_unavailable', 422, 'cannot be waived'],
    ['waiver_direct_action_required', 409, 'waive the joining fee yourself'],
    ['waiver_self_decision_forbidden', 409, 'Another approver'],
    ['family_member_consent_required', 422, 'permission to add'],
    ['family_not_found', 404, 'no longer available'],
    ['family_capacity_reached', 409, 'family is full'],
    ['family_slot_occupied', 409, 'already taken'],
    ['idempotency_key_required', 400, 'Reload the page'],
  ]

  for (const [code, status, words] of CASES) {
    it(`${code} reads as plain words, with no status code or server text`, () => {
      const text = waiverErrorMessage(apiError(code, status))
      expect(text).toContain(words)
      expect(text).not.toMatch(/\b(403|409|422)\b|raw server text|_/)
      // The shared collection reader gives the same sentence.
      // (The older collection reader words the online refusal its own way; the waiver screens use the app's sentence.)
      // (Same for the codes the collection reader never knew: it falls through to the waiver words.)
      if (!['validation_failed', 'joining_fee_waiver_not_allowed_online'].includes(code)) expect(actionErrorMessage(apiError(code, status))).toBe(text)
    })
  }

  it('every code in the table is free of status numbers and underscores', () => {
    for (const text of Object.values(WAIVER_ERROR_COPY)) expect(text).not.toMatch(/\b(401|403|404|409|422)\b|[a-z]_[a-z]/)
  })

  // Codes the ask can answer with, other than "already waiting / approved" (those are states, tested above).
  const ASK_CODES = ['permission_denied', 'validation_failed', 'joining_fee_waiver_reason_required', 'joining_fee_waiver_not_allowed_online', 'joining_fee_not_owed',
    'waiver_request_stale', 'waiver_target_type_invalid', 'family_collection_not_found', 'payment_not_awaiting_collection', 'joining_fee_invoice_unavailable',
    'joining_fee_waiver_unavailable', 'waiver_direct_action_required']
  for (const [code, status, words] of CASES.filter(([c]) => ASK_CODES.includes(c))) {
    it(`the dialog shows ${code} in plain words`, async () => {
      create.mockRejectedValue(apiError(code, status))
      withActions(FRONT_DESK)
      openDialog(frontDeskContext)
      const button = await askButton()
      typeReason()
      fireEvent.click(button)
      const error = await screen.findByTestId('waiver-ask-error')
      expect(error).toHaveTextContent(words)
      expect(error).not.toHaveTextContent(/raw server text|\b(403|409|422)\b/)
    })
  }

  it('an approved waiver already on file reads as approved, not as an error', async () => {
    create.mockImplementation((async () => {
      preview.mockResolvedValue(ok(quote({ total: 5500, waivedAmount: 1000, joiningFeeWaived: true, waiverRequest: wr('APPROVED', { approver: { name: 'Hamid Khan' } }),
        allowedActions: { waiveJoiningFee: no(), requestJoiningFeeWaiver: no('waiver_already_approved') } })) as never)
      throw apiError('waiver_already_approved', 409)
    }) as never)
    withActions(FRONT_DESK)
    openDialog(frontDeskContext)
    const button = await askButton()
    typeReason()
    fireEvent.click(button)
    expect(await screen.findByTestId('waiver-approved')).toBeInTheDocument()
  })

  it('a collection refused for permission shows the plain advice, not "Failed"', async () => {
    action.mockRejectedValue(apiError('permission_denied', 403))
    withActions(FRONT_DESK)
    openDialog(frontDeskContext)
    const record = await screen.findByRole('button', { name: 'Record collection' })
    await screen.findByTestId('collection-total')
    await waitFor(() => expect(record).not.toBeDisabled())
    fireEvent.click(record)
    expect(await screen.findByRole('alert')).toHaveTextContent('Ask a manager or the owner')
  })

  it('a collection whose approved waiver was cancelled by a price change says so, plainly', async () => {
    action.mockRejectedValue(apiError('waiver_request_quote_changed_at_collection', 409))
    withActions(FRONT_DESK)
    openDialog(frontDeskContext)
    const record = await screen.findByRole('button', { name: 'Record collection' })
    await screen.findByTestId('collection-total')
    await waitFor(() => expect(record).not.toBeDisabled())
    fireEvent.click(record)
    const text = (await screen.findByRole('alert')).textContent ?? ''
    expect(text).toMatch(/price changed/)
    expect(text).toMatch(/Nothing was collected/)
    expect(text).toMatch(/again/)
    expect(text).not.toMatch(/409|_/)
  })

  it('a second person collecting an already collected payment sees a note, not a failure', async () => {
    action.mockRejectedValue(apiError('payment_not_awaiting_collection', 409))
    withActions(FRONT_DESK)
    openDialog(frontDeskContext)
    const record = await screen.findByRole('button', { name: 'Record collection' })
    await screen.findByTestId('collection-total')
    await waitFor(() => expect(record).not.toBeDisabled())
    fireEvent.click(record)
    const note = await screen.findByTestId('already-collected')
    expect(note).toHaveTextContent('already collected')
    expect(note).toHaveAttribute('role', 'status')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(note.className).not.toMatch(/destructive/)
  })
})

describe('3. The approver list', () => {
  const list = (requests: unknown[]) => vi.spyOn(waiverRequestsApi, 'listPending').mockResolvedValue(ok({ requests }) as never)
  function Harness() { return <WaiverRequestsList query={useWaiverRequests(true)} /> }
  const mountList = () => mount(<Harness />, ownerContext)

  it('shows the person, plan, branch, joining fee, reason and who asked, all from the list', async () => {
    list([request()])
    const lookups = [vi.spyOn(paymentsApi, 'getPayment'), vi.spyOn(subscriptionsApi, 'getStaffSubscription'), vi.spyOn(familyApi, 'getFamily')]
    mountList()
    const card = await screen.findByTestId('waiver-request-w1')
    expect(within(card).getByTestId('waiver-person')).toHaveTextContent('Ali Raza')
    expect(within(card).getByTestId('waiver-plan')).toHaveTextContent('Monthly')
    expect(within(card).getByTestId('waiver-branch')).toHaveTextContent('Uptown')
    // No per-row lookups any more.
    for (const lookup of lookups) expect(lookup).not.toHaveBeenCalled()
    expect(within(card).getByTestId('waiver-fee')).toHaveTextContent('1,000')
    expect(within(card).getByTestId('waiver-reason')).toHaveTextContent(REASON)
    expect(within(card).getByTestId('waiver-requester')).toHaveTextContent('Sana Malik')
  })

  it('a family request names the family payer and plan, and shows the fee in the row’s currency', async () => {
    list([request({ id: 'w2', targetType: 'FAMILY', targetId: 'fam-1', joiningFeeAmount: 3000, memberName: 'Omar Sheikh', planName: 'Family of 4', currency: 'AED' })])
    mountList()
    const card = await screen.findByTestId('waiver-request-w2')
    expect(within(card).getByTestId('waiver-person')).toHaveTextContent('Omar Sheikh (family)')
    expect(within(card).getByTestId('waiver-plan')).toHaveTextContent('Family of 4')
    expect(within(card).getByTestId('waiver-fee')).toHaveTextContent('3,000')
    expect(within(card).getByTestId('waiver-fee')).toHaveTextContent(/AED/)
  })

  it('a masked or missing name reads plainly, not as a dash or an error', async () => {
    list([request({ memberName: null })])
    mountList()
    expect(await screen.findByTestId('waiver-person')).toHaveTextContent('Name not shown')
  })

  it('a request you made yourself cannot be decided: the plain reason shows', async () => {
    list([request()])
    vi.spyOn(waiverRequestsApi, 'decide').mockRejectedValue(apiError('waiver_self_decision_forbidden', 409))
    mountList()
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Approve' }))
    expect(await screen.findByTestId('waiver-decision-error')).toHaveTextContent('Another approver')
  })

  it('approves with an optional note', async () => {
    list([request()])
    const decide = vi.spyOn(waiverRequestsApi, 'decide').mockResolvedValue(ok({ request: request({ status: 'APPROVED' }) }) as never)
    mountList()
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }))
    fireEvent.change(await screen.findByLabelText(WAIVER_COPY.noteLabel), { target: { value: 'Known member' } })
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(decide).toHaveBeenCalledWith('w1', { decision: 'APPROVE', decisionNote: 'Known member' }))
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Waiver approved' }))
  })

  it('declines without a note', async () => {
    list([request()])
    const decide = vi.spyOn(waiverRequestsApi, 'decide').mockResolvedValue(ok({ request: request({ status: 'DECLINED' }) }) as never)
    mountList()
    fireEvent.click(await screen.findByRole('button', { name: 'Decline' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Decline' }))
    await waitFor(() => expect(decide).toHaveBeenCalledWith('w1', { decision: 'DECLINE' }))
  })

  it('a stale request says the collection changed and reads the list again', async () => {
    const pending = list([request()])
    vi.spyOn(waiverRequestsApi, 'decide').mockRejectedValue(apiError('waiver_request_stale', 409))
    mountList()
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Approve' }))
    expect(await screen.findByTestId('waiver-decision-error')).toHaveTextContent(WAIVER_ERROR_COPY.waiver_request_stale)
    await waitFor(() => expect(pending.mock.calls.length).toBeGreaterThan(1))
  })

  it('a request someone else decided says so', async () => {
    list([request()])
    vi.spyOn(waiverRequestsApi, 'decide').mockRejectedValue(apiError('waiver_request_decided', 409))
    mountList()
    fireEvent.click(await screen.findByRole('button', { name: 'Decline' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Decline' }))
    expect(await screen.findByTestId('waiver-decision-error')).toHaveTextContent('already decided')
  })

  it('no permission: the list says what to do, with no status code', async () => {
    vi.spyOn(waiverRequestsApi, 'listPending').mockRejectedValue(apiError('permission_denied', 403))
    mountList()
    expect(await screen.findByTestId('waiver-list-error')).toHaveTextContent('Ask a manager or the owner')
  })

  it('empty: says there is nothing to decide', async () => {
    list([])
    mountList()
    expect(await screen.findByText(WAIVER_COPY.approverEmptyTitle)).toBeInTheDocument()
  })

  it('the Approvals page has the tab, with the count, for someone who may decide', async () => {
    list([request(), request({ id: 'w9' })])
    vi.spyOn(approvalsApi, 'list').mockResolvedValue(ok([]) as never)
    mount(<ApprovalsPage />, ownerContext)
    const tab = await screen.findByRole('tab', { name: /Joining-fee waivers/ })
    await waitFor(() => expect(tab).toHaveTextContent('2'))
    expect(await screen.findByTestId('waiver-request-w1')).toBeInTheDocument()
  })

  it('the Approvals page has no such tab for Front Desk', async () => {
    mount(<ApprovalsPage />, frontDeskContext)
    await screen.findByRole('tab', { name: /Waiting on you/ })
    expect(screen.queryByRole('tab', { name: /Joining-fee waivers/ })).not.toBeInTheDocument()
  })
})

describe('4. Verification shows who asked, who approved and why', () => {
  const waiver = { reason: REASON, joiningFeeAmount: 1000, requester: { name: 'Sana Malik' }, approvedBy: { name: 'Hamid Khan' } }
  const verify = (pay = payment) => mount(<VerifyPaymentDialog payment={pay as never} onClose={vi.fn()} onConfirm={vi.fn()} />, ownerContext)

  it('single member', async () => {
    withActions(OWNER)
    vi.spyOn(paymentsApi, 'getPayment').mockResolvedValue(ok({ payment, joiningFeeWaiver: waiver }) as never)
    verify()
    const block = await screen.findByTestId('waiver-details')
    expect(block).toHaveTextContent('Joining fee waived')
    expect(within(block).getByTestId('waiver-requester')).toHaveTextContent('Sana Malik')
    expect(within(block).getByTestId('waiver-approver')).toHaveTextContent('Hamid Khan')
    expect(within(block).getByTestId('waiver-reason')).toHaveTextContent(REASON)
  })

  it('family payment, same block', async () => {
    withActions(OWNER)
    vi.spyOn(paymentsApi, 'getPayment').mockResolvedValue(ok({ payment, joiningFeeWaiver: { ...waiver, joiningFeeAmount: 3000 } }) as never)
    verify()
    expect(await screen.findByTestId('waiver-details')).toHaveTextContent('3,000')
  })

  it('nothing is shown when no waiver was applied', async () => {
    withActions(OWNER)
    verify()
    await screen.findByRole('button', { name: 'Approve payment' })
    expect(screen.queryByTestId('waiver-details')).not.toBeInTheDocument()
  })

  it('a family payment still waiting for collection offers the same ask, for the family', async () => {
    withActions({ ...FRONT_DESK })
    vi.spyOn(meApi, 'getContext').mockResolvedValue(ok(frontDeskContext) as never)
    render(<QueryClientProvider client={client()}><VerifyPaymentDialog payment={FAMILY_PAYMENT as never} onClose={vi.fn()} onConfirm={vi.fn()} /></QueryClientProvider>)
    const button = await askButton()
    typeReason()
    fireEvent.click(button)
    await waitFor(() => expect(create).toHaveBeenCalledWith({ targetType: 'FAMILY', targetId: 'fam-1', reason: REASON }))
  })

  it('the owner verifying a family payment sees no ask: they waive directly', async () => {
    withActions(OWNER)
    verify(FAMILY_PAYMENT as never)
    await screen.findByRole('button', { name: 'Approve payment' })
    expect(screen.queryByRole('button', { name: WAIVER_COPY.ask })).not.toBeInTheDocument()
  })
})

describe('6. Family roster: a sibling added by a traveller without contact details', () => {
  const FAMILY = { id: 'f1', primaryName: 'Ali Raza', state: 'PENDING', branchId: 'branch-1', familyPlanId: 'fp1', planName: 'Family of 3', pricingOptionId: 'po1', primaryUserId: 'u1', primarySubscriptionId: 'sub1', paymentId: null, invoiceId: null, memberCount: 2, createdAt: '2027-01-02T00:00:00Z' }
  const members = [
    { familyMemberId: 'm1', slotNumber: 1, displayName: 'Ali Raza', relationship: 'SELF', state: 'ACCEPTED', status: null },
    { familyMemberId: 'm2', slotNumber: 2, displayName: 'Hina Raza', relationship: 'SIBLING', state: 'NEEDS_DESK_COMPLETION', status: null },
  ]
  const open = (context: MyContext) => {
    vi.spyOn(familyApi, 'getFamily').mockResolvedValue(ok({ family: FAMILY, members, allowedActions: {} }) as never)
    mount(<FamilyDetailPage />, context)
  }

  it('shows the "Needs desk details" badge and the Finish desk details action', async () => {
    open(ownerContext)
    expect(await screen.findByTestId('needs-desk-m2')).toHaveTextContent('Needs desk details')
    expect(screen.getByRole('button', { name: 'Finish desk details' })).toBeInTheDocument()
    expect(screen.queryByTestId('needs-desk-m1')).not.toBeInTheDocument()
  })

  it('Finish desk details opens the existing dialog', async () => {
    open(ownerContext)
    fireEvent.click(await screen.findByRole('button', { name: 'Finish desk details' }))
    expect(await screen.findByText(/Finish desk details for Hina Raza/)).toBeInTheDocument()
  })

  it('Front Desk sees the badge and that a manager finishes it, but not an action it cannot run', async () => {
    open(withPermissions(frontDeskContext, ['family.view']))
    expect(await screen.findByTestId('needs-desk-m2')).toBeInTheDocument()
    expect(screen.getByTestId('needs-desk-manager-m2')).toHaveTextContent('A manager finishes this at the desk.')
    expect(screen.queryByRole('button', { name: 'Finish desk details' })).not.toBeInTheDocument()
  })

  it('the person who can finish it gets the action, not the "manager finishes" line', async () => {
    open(ownerContext)
    await screen.findByRole('button', { name: 'Finish desk details' })
    expect(screen.queryByTestId('needs-desk-manager-m2')).not.toBeInTheDocument()
  })
})

describe('6. The approver notification opens the pending list', () => {
  const metadata = (over: Record<string, unknown> = {}) => ({
    event: 'approval_request', requestId: 'w1', actionKey: 'payments.waive_joining_fee', branchId: 'branch-1',
    deepLinkTarget: { type: 'PAYMENT', id: 'pay-1' },
    deepLink: { route: '/host/subscriptions/staff/joining-fee-waiver-requests', branchId: 'branch-1' }, ...over,
  })

  it('the list route in the metadata leads to the Joining-fee waivers tab, though there is no deepLink string', () => {
    expect(resolveNotificationPath(undefined, metadata())).toBe('/gym/approvals?tab=waivers')
  })

  it('a family target with no list route opens the family', () => {
    expect(resolveNotificationPath(undefined, metadata({ deepLink: undefined, deepLinkTarget: { type: 'FAMILY', id: 'fam-1' } }))).toBe('/gym/family/fam-1')
  })

  it('a family id that is not a plain id is not put in a path', () => {
    expect(resolveNotificationPath(undefined, metadata({ deepLink: undefined, deepLinkTarget: { type: 'FAMILY', id: '../admin' } }))).toBeNull()
  })

  it('other notifications are unchanged', () => {
    expect(resolveNotificationPath('/host/approvals', { event: 'approval_request' })).toBe('/gym/approvals')
    expect(resolveNotificationPath(undefined, { event: 'approval_request' })).toBeNull()
  })
})
