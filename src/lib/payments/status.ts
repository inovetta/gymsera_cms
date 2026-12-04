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
