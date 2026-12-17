import { httpStatus, plainRequestError, serverCode } from '@/lib/api/request-errors'

/**
 * NEW-433 §3: the stable service codes in plain words, matched on `code` (never on the server's sentence).
 * stale_quote, quote_amount_mismatch and quote_already_used ask for a fresh price, so `isRequote` is the
 * signal to price again and let staff confirm the new amount.
 */
export const SERVICE_ERROR_COPY: Record<string, string> = {
  service_not_found: 'This service was not found. It may have been removed, or it is outside the branches you manage.',
  service_option_not_found: 'This option was not found. It may have been removed.',
  service_purchase_not_found: 'This purchase was not found. It may belong to another branch, or it was removed.',
  service_inactive: 'This service or option is not available to buy right now. Activate it first, or choose another option.',
  service_option_inactive: 'This option is not available to buy right now (it is inactive or outside its dates). Choose another option.',
  service_option_in_use: 'This option already has purchases, so its duration and session count cannot change. You can still change the name, price and dates, or duplicate it as a new option.',
  branch_inactive: 'This branch is no longer active, so nothing can be sold here.',
  trainer_not_available: 'This trainer is not available at this branch. Choose another trainer.',
  service_purchase_not_cancellable: 'This purchase can no longer be cancelled in its current state.',
  service_payment_decision_required: 'This purchase has a payment waiting. Verify or reject that payment first, then cancel the purchase.',
  service_option_required: 'Add at least one active option before activating this service.',
  stale_quote: 'The price changed or expired. It has been worked out again; check it and confirm.',
  quote_amount_mismatch: "The amount doesn't match the price quoted. It has been worked out again; check it and confirm.",
  quote_already_used: 'This price was already used for a purchase. It has been worked out again; check it and confirm.',
  pending_payment_exists: 'This purchase already has a payment waiting. Verify or reject that payment instead of recording another.',
  purchase_not_cancellable: 'This purchase can no longer be cancelled in its current state.',
  service_purchase_not_active: 'This purchase is not active, so sessions cannot be used or restored.',
  sessions_not_applicable: 'This purchase has no session count, so there are no sessions to use or restore.',
  insufficient_sessions: 'There are fewer sessions left than the number you entered.',
  restore_exceeds_used_sessions: 'You can restore at most the sessions that were used. Enter a smaller number.',
  invalid_session_quantity: 'Enter a whole number of sessions, 1 or more.',
  invalid_session_reason: 'The reason is too long. Keep it to 500 characters.',
  invalid_session_balance: 'This purchase has an invalid session balance. Ask support to check it.',
  idempotency_key_reuse: 'This sale was already started with different details. Start a new sale.',
  branch_required: 'Choose a branch first.',
  member_out_of_scope: 'This member is outside the branches or members you manage.',
}

export const REQUOTE_CODES = new Set(['stale_quote', 'quote_amount_mismatch', 'quote_already_used'])
export const isServiceRequote = (error: unknown): boolean => REQUOTE_CODES.has(serverCode(error) ?? '')

export const SERVICE_FORBIDDEN = "You don't have permission to do that at this branch. Ask the owner for the service permission you need."
export const SERVICE_NOT_FOUND = 'Not found. It may have been removed, or it is outside what you manage.'

export const knownServiceError = (error: unknown): string | null => SERVICE_ERROR_COPY[serverCode(error) ?? ''] ?? null

export function serviceErrorMessage(error: unknown, fallback: string): string {
  const known = knownServiceError(error)
  if (known) return known
  if (httpStatus(error) === 404) return SERVICE_NOT_FOUND
  if (httpStatus(error) === 403) return SERVICE_FORBIDDEN
  return plainRequestError(error, fallback)
}
