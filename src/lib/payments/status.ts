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

export function paymentState(payment: { status?: string | null; rejectedReason?: string | null }) {
  // A rejection leaves FAILED with the reason; the list rows carry no reason and read "Failed".
  if (payment.status === 'FAILED' && payment.rejectedReason) return { label: 'Rejected', tone: 'destructive' as Tone }
  const status = payment.status ?? ''
  return STATES[status] ?? { label: status ? status.replace(/_/g, ' ') : '—', tone: 'secondary' as Tone }
}

export const isAwaitingVerification = (status?: string | null) =>
  status === 'STAFF_COLLECTED' || status === 'COLLECTED_AWAITING_VERIFICATION'

/** Not yet verified or refused: the payment can still be verified or rejected. */
export const isOpenPayment = (status?: string | null) => status === 'PENDING' || isAwaitingVerification(status)

/** NEW-423 (contract A12.1): the server's answer to what may still be done with a payment. */
export interface PaymentFlags {
  canRecordCollection?: boolean
  canVerify?: boolean
  canReject?: boolean
}

const CLOSED_MEMBERSHIP = ['CANCELLED', 'REJECTED', 'FAILED']

/**
 * What the screens may offer for a payment, before permissions. The server's flags decide; where it
 * sends none (ledger entries, an older API) the payment's own state does. Two narrowings, because the
 * flags are wider than the actions:
 * - `canRecordCollection` stays true after collection, so it also needs an uncollected payment;
 * - `canReject` stays true on a cancelled membership: kept only when money was collected, since
 *   rejecting it is then the one way to clear it from the day.
 */
export function paymentActions(
  payment: ({ status?: string | null } & PaymentFlags) | null | undefined,
  membershipStatus?: string | null
) {
  if (!payment) return { record: false, verify: false, reject: false }
  const open = isOpenPayment(payment.status)
  const collected = isAwaitingVerification(payment.status)
  const closed = CLOSED_MEMBERSHIP.includes(membershipStatus ?? '')
  return {
    record: payment.status === 'PENDING' && (payment.canRecordCollection ?? !closed),
    verify: open && (payment.canVerify ?? !closed),
    reject: open && (payment.canReject ?? true) && (!closed || collected),
  }
}
