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

/**
 * NEW-423 (A12.1): `status` stays in the old set for old clients (a voided payment reads FAILED);
 * `paymentStatus` is the exact value. Not for ledger entries, whose `status` is the ledger group.
 */
export const exactStatus = (payment: { status?: string | null; paymentStatus?: string | null }) =>
  payment.paymentStatus ?? payment.status ?? ''

export function paymentState(payment: { status?: string | null; paymentStatus?: string | null; rejectedReason?: string | null }) {
  // A rejection leaves FAILED with the reason; the list rows carry no reason and read "Failed".
  const raw = payment.status === 'FAILED' ? exactStatus(payment) : payment.status ?? ''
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
export function paymentActions(
  payment: ({ status?: string | null; paymentStatus?: string | null } & PaymentFlags) | null | undefined
) {
  if (!payment) return { record: false, verify: false, reject: false }
  const status = payment.status === 'FAILED' ? exactStatus(payment) : payment.status
  const allowed = (flag: boolean | null | undefined, whenAbsent: boolean) =>
    flag === undefined ? whenAbsent : flag === true
  return {
    record: allowed(payment.canRecordCollection, status === 'PENDING'),
    verify: allowed(payment.canVerify, isOpenPayment(status)),
    reject: allowed(payment.canReject, isOpenPayment(status)),
  }
}
