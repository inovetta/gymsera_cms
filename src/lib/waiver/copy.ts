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
  familyIntro: 'A family joining fee is waived for the whole family. Ask someone who can approve it; nothing is recorded by asking.',
  declinedNote: 'Their note',
  cancelledSince: {
    QUOTE_CHANGED: 'The price changed, so the waiver request was cancelled. Ask again if you still want it.',
    PAYMENT_METHOD_CHANGED: 'The payment method changed, so the waiver request was cancelled. Ask again if you still want it.',
    START_DATE_CHANGED: 'The start date changed, so the waiver request was cancelled. Ask again if you still want it.',
    TARGET_CHANGED_BEFORE_DECISION: 'The collection changed before anyone decided, so the waiver request was cancelled. Ask again if you still want it.',
    DIRECT_WAIVER_APPLIED: 'The joining fee was waived directly, so this request was closed. Nothing more is needed.',
    COLLECTION_WITHOUT_APPROVED_WAIVER: 'The collection was recorded without an approved waiver, so the request was closed. The normal total was collected.',
    QUOTE_CHANGED_AT_COLLECTION: 'The price changed when the collection was recorded, so the approved waiver was cancelled. Nothing was collected. Ask again if you still want it.',
  } as Record<string, string>,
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
  waiver_request_quote_changed_at_collection: 'The price changed at the moment of collection, so the approved waiver was cancelled. Nothing was collected. Ask for the waiver again if you still want it.',
  waiver_request_stale: 'The collection changed, so the request was cancelled. Ask again for the current collection.',
  waiver_request_decided: 'Someone has already decided this request. The list has been refreshed.',
  waiver_request_not_found: 'This waiver request no longer exists. The list has been refreshed.',
  waiver_target_type_invalid: 'This collection could not be matched to its family. Reload and try again.',
  family_collection_not_found: 'This family is no longer waiting for collection. Reload the page.',
  payment_not_awaiting_collection: 'This payment was already collected, so it is no longer waiting for collection. Nothing more is needed. Reload the page to see it.',
  joining_fee_invoice_unavailable: 'The joining fee could not be waived because this payment has no open invoice to change. Nothing was changed.',
  joining_fee_waiver_unavailable: 'The joining fee cannot be waived on this payment. Nothing was changed.',
  subscription_not_found: 'This membership was not found. It may have been removed, or it is outside what you manage.',
  waiver_direct_action_required: 'You can waive the joining fee yourself, so there is nothing to ask. Use the waive switch instead.',
  waiver_self_decision_forbidden: 'You asked for this waiver, so you cannot decide it. Another approver has to approve or decline it.',
  family_member_consent_required: 'The person paying has to confirm they have permission to add this person. Tick the confirmation and try again.',
  family_not_found: 'This family request is no longer available. Reload the page.',
  family_capacity_reached: 'This family is full, so no one else can be added.',
  family_slot_occupied: 'That place in the family is already taken. Pick another place.',
  idempotency_key_required: 'The request could not be sent safely. Reload the page and try again.',
}

/** The plain sentence for a waiver call that failed, or null when the refusal is about something else. */
export function waiverErrorMessage(error: unknown): string | null {
  const code = serverCode(error)
  return code ? (WAIVER_ERROR_COPY[code] ?? null) : null
}

/** The sentence for a cancelled request: what changed, or a general line for a reason the CMS does not know (never the raw text). */
export const cancelledCopy = (cancelReason: string | null | undefined): string =>
  (cancelReason && WAIVER_COPY.cancelledSince[cancelReason]) || WAIVER_COPY.cancelled

/** Codes that mean the request this screen shows is gone or changed: the list is read again. */
export const WAIVER_GONE_CODES = new Set(['waiver_request_stale', 'waiver_request_decided', 'waiver_request_not_found'])
export const isWaiverGone = (error: unknown) => WAIVER_GONE_CODES.has(serverCode(error) ?? '')


/** A second person collecting a payment that is already collected: not a failure, so it is shown as a note. */
export const isAlreadyCollected = (error: unknown) => serverCode(error) === 'payment_not_awaiting_collection'
