import { serverCode } from '@/lib/api/request-errors'
// The server's reason limits (also in allowed-actions.ts; kept here so the two files do not import each other).
const MIN_REASON_LENGTH = 10
const MAX_REASON_LENGTH = 500

/** Words for the joining-fee waiver request screens. */
export const WAIVER_COPY = {
  ask: 'Ask for joining-fee waiver',
  asking: 'Asking…',
  requested: 'Waiver requested, waiting for approval',
  requestedNote: 'Nothing has been recorded yet. If you record the collection now, the request is cancelled and the normal total is collected.',
  approved: 'Waiver approved. The joining fee is removed from the total.',
  declined: 'The waiver was declined. The normal total, with the joining fee, still applies.',
  cancelled: 'The collection changed, so the waiver request was cancelled. Ask again if you still want it.',
  askIntro: 'Your role cannot waive the joining fee yourself. Ask someone who can; nothing is recorded by asking.',
  familyIntro: 'A family joining fee is waived for the whole family, and only by a request that someone with permission approves.',
  reasonLabel: 'Reason for the waiver *',
  reasonPlaceholder: 'e.g. Joining fee waived for a returning member',
  approverTitle: 'Joining-fee waiver requests',
  approverEmptyTitle: 'No waiver requests',
  approverEmptyDescription: 'Requests from collection staff to waive a joining fee will show up here.',
  approve: 'Approve',
  decline: 'Decline',
  noteLabel: 'Note (optional)',
  finalTotal: 'Final total',
} as const

export const waiverReasonError = (reason: string): string | null => {
  const length = reason.trim().length
  if (length < MIN_REASON_LENGTH) return `Give a reason of at least ${MIN_REASON_LENGTH} characters.`
  if (length > MAX_REASON_LENGTH) return `Keep the reason to ${MAX_REASON_LENGTH} characters or fewer.`
  return null
}

/** Every coded refusal of the waiver contract, in plain words and with what to do next. Never a status code. */
export const WAIVER_ERROR_COPY: Record<string, string> = {
  permission_denied: 'You do not have permission to do this at this branch. Ask a manager or the owner to do it, or to give you access.',
  validation_failed: 'The request was not complete. Check the reason and try again.',
  joining_fee_waiver_reason_required: `Say why the joining fee is waived: a reason of ${MIN_REASON_LENGTH} to ${MAX_REASON_LENGTH} characters is required.`,
  joining_fee_waiver_not_allowed_online: 'The joining fee can only be waived for cash or bank-transfer payments, not online or card payments.',
  joining_fee_not_owed: 'There is no joining fee to waive on this payment. The membership price and the deposit cannot be waived.',
  waiver_request_already_open: 'A waiver has already been requested for this collection. Wait for the decision.',
  waiver_already_approved: 'A waiver has already been approved for this collection. Record the collection to apply it.',
  waiver_request_stale: 'The collection changed, so the request was cancelled. Ask again for the current collection.',
  waiver_request_decided: 'Someone has already decided this request. The list has been refreshed.',
  waiver_request_not_found: 'This waiver request no longer exists. The list has been refreshed.',
  waiver_target_type_invalid: 'This collection could not be matched to its family. Reload and try again.',
  family_collection_not_found: 'This family is no longer waiting for collection. Reload the page.',
  payment_not_awaiting_collection: 'This payment is no longer waiting for collection, so a waiver cannot be requested. Reload the page.',
  joining_fee_invoice_unavailable: 'The joining fee could not be waived because this payment has no open invoice to change. Nothing was changed.',
  joining_fee_waiver_unavailable: 'The joining fee cannot be waived on this payment. Nothing was changed.',
  subscription_not_found: 'This membership was not found. It may have been removed, or it is outside what you manage.',
  family_quote_required: 'A family’s joining fee is waived by asking for a waiver on the family’s payment, not here.',
}

/** The plain sentence for a waiver call that failed, or null when the refusal is about something else. */
export function waiverErrorMessage(error: unknown): string | null {
  const code = serverCode(error)
  return code ? (WAIVER_ERROR_COPY[code] ?? null) : null
}

/** Codes that mean the request this screen shows is gone or changed: the list is read again. */
export const WAIVER_GONE_CODES = new Set(['waiver_request_stale', 'waiver_request_decided', 'waiver_request_not_found'])
export const isWaiverGone = (error: unknown) => WAIVER_GONE_CODES.has(serverCode(error) ?? '')

