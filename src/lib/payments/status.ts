/**
 * NEW-420: how a payment's state is worded. `STAFF_COLLECTED` / `COMPLETED` are the payment's own
 * values; the ledger sends the same two as `COLLECTED_AWAITING_VERIFICATION` / `VERIFIED`.
 */

type Tone = 'success' | 'warning' | 'destructive' | 'secondary' | 'outline'

const STATES: Record<string, { label: string; tone: Tone }> = {
  PENDING: { label: 'Not collected', tone: 'outline' },
  STAFF_COLLECTED: { label: 'Awaiting verification', tone: 'warning' },
  COLLECTED_AWAITING_VERIFICATION: { label: 'Awaiting verification', tone: 'warning' },
  COMPLETED: { label: 'Verified', tone: 'success' },
  VERIFIED: { label: 'Verified', tone: 'success' },
  FAILED: { label: 'Failed', tone: 'destructive' },
  REFUNDED: { label: 'Refunded', tone: 'secondary' },
  EXPIRED: { label: 'Expired', tone: 'secondary' },
  // NEW-423: voided when its membership was cancelled.
  CANCELLED: { label: 'Cancelled', tone: 'secondary' },
}

type StatusFields = {
  status?: string | null
  paymentStatus?: string | null
  collectedAt?: string | null
  collectedBy?: unknown
}

/**
 * NEW-423 (A12.1): `status` stays in the old set for old clients (a voided payment reads FAILED,
 * collected money reads PENDING); `paymentStatus` is the exact value. Cash recorded before the
 * hotfix is stored as PENDING with a collector: the server counts it as collected, so do we.
 * Not for ledger entries, whose `status` is the ledger group.
 */
export const exactStatus = (payment: StatusFields) => {
  const raw = payment.paymentStatus ?? payment.status ?? ''
  return raw === 'PENDING' && (payment.collectedAt || payment.collectedBy) ? 'STAFF_COLLECTED' : raw
}

/** `status`, except for the two values the server folds other states into. */
const shownStatus = (payment: StatusFields) =>
  payment.status === 'FAILED' || payment.status === 'PENDING' ? exactStatus(payment) : payment.status ?? ''

export function paymentState(payment: StatusFields & { rejectedReason?: string | null }) {
  // A rejection leaves FAILED with the reason; the list rows carry no reason and read "Failed".
  const raw = shownStatus(payment)
  if (raw === 'FAILED' && payment.rejectedReason) return { label: 'Rejected', tone: 'destructive' as Tone }
  return STATES[raw] ?? { label: raw ? raw.replace(/_/g, ' ') : '—', tone: 'secondary' as Tone }
}

export const isAwaitingVerification = (status?: string | null) =>
  status === 'STAFF_COLLECTED' || status === 'COLLECTED_AWAITING_VERIFICATION'

/** Not yet verified or refused. */
export const isOpenPayment = (status?: string | null) => status === 'PENDING' || isAwaitingVerification(status)

/** NEW-423 (contract A12.1): the server's answer to what may still be done with a payment. */
export interface PaymentFlags {
  canRecordCollection?: boolean | null
  canVerify?: boolean | null
  canReject?: boolean | null
}

/**
 * What the screens may offer for a payment, before the screen's own permission check. The server's
 * flags decide; the payment's state is read only where a payload carries none. A flag sent as `null`
 * is a "no" (the subscription detail sends it for money not yet collected), not a missing flag.
 */
export function paymentActions(payment: (StatusFields & PaymentFlags) | null | undefined) {
  if (!payment) return { record: false, verify: false, reject: false }
  const status = shownStatus(payment)
  const allowed = (flag: boolean | null | undefined, whenAbsent: boolean) =>
    flag === undefined ? whenAbsent : flag === true
  return {
    record: allowed(payment.canRecordCollection, status === 'PENDING'),
    verify: allowed(payment.canVerify, isOpenPayment(status)),
    reject: allowed(payment.canReject, isOpenPayment(status)),
  }
}

/**
 * NEW-423b: money collected for a member request that was then rejected or cancelled is kept as a
 * payment record. No member was added, so its `user` is the staff member who sent the request. The
 * server marks it `isRequestRecord` (older servers: notes starting `approval_request:`) and names the
 * member in `requestedFor` when it knows them. Same wording as the app (payment_labels.dart).
 */
type RequestRecordFields = {
  isRequestRecord?: boolean | null
  requestedFor?: { fullName?: string | null } | null
  notes?: string | null
  user?: { fullName?: string | null } | null
}

export const REQUEST_RECORD_NAME = 'Member request, not added'

export const isMemberRequestRecord = (payment: RequestRecordFields) =>
  payment.isRequestRecord === true || String(payment.notes ?? '').startsWith('approval_request:')

/** Who a payment row is for: the member, or for a request record the member it was meant for. */
export function paymentMemberLabel(payment: RequestRecordFields): { name: string | null; subtitle: string | null } {
  if (!isMemberRequestRecord(payment)) return { name: payment.user?.fullName ?? null, subtitle: null }
  const named = payment.requestedFor?.fullName || null
  const requestedBy = `Requested by ${payment.user?.fullName || 'staff'}`
  return {
    name: named ?? REQUEST_RECORD_NAME,
    subtitle: named ? `${REQUEST_RECORD_NAME} · ${requestedBy}` : requestedBy,
  }
}
