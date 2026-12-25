import { httpStatus, plainRequestError, serverCode } from '@/lib/api/request-errors'
import { PLAN_NOT_AVAILABLE_COPY } from '@/lib/plans/plan-unavailable'

/**
 * NEW-432: plain words for the pricing, audience and quote refusals (contract §6 and §8). Matched on the
 * server's `code`, so the sentence is clear even when the reply carries no message. Anything else
 * falls back to the page's own sentence through the shared reader.
 */
/** Plan eligibility refusals (ACCOUNT-GENDER): shared by the quote, activation, collection and family screens. */
export const ELIGIBILITY_ERROR_COPY: Record<string, string> = {
  plan_audience_mismatch: "This member doesn't match who the plan is for. Pick a plan that suits them.",
  profile_gender_required: "This plan is for one gender and the member's gender isn't recorded. Set the member's gender, then try again.",
  plan_not_available: PLAN_NOT_AVAILABLE_COPY,
  gender_lookup_unavailable: "We couldn't check this member's gender just now, so nothing was changed. Please try again in a moment.",
}

/** `profile_gender_required` for a member whose gender is kept on their app account (the server says so). */
export const ACCOUNT_GENDER_REQUIRED_COPY = "This plan is for one gender and this member's gender isn't set on their account. Ask them to add it in the app."

export const PRICING_ERROR_COPY: Record<string, string> = {
  ...ELIGIBILITY_ERROR_COPY,
  plan_audience_incompatible_with_gym_gender: "This plan's audience doesn't fit the gym's gender setting. A women-only gym can't have a men-only plan, and a men-only gym can't have a women-only plan.",
  quote_member_mismatch: 'The member details no longer match the price. It has been calculated again; check it and confirm.',
  stale_quote: 'The price changed since it was worked out. It has been calculated again; check it and confirm.',
  quote_already_used: 'This price quote was already used. It has been calculated again; check it and confirm.',
  quote_amount_mismatch: "The amount doesn't match the quote. It has been calculated again; check it and confirm.",
  discount_not_eligible: "This discount can't be applied here.",
  manual_concession_reason_required: 'Say why this discount is given. The reason is required.',
  duplicate_active_pricing_option: 'An active option with this duration and membership type already exists on this plan. Deactivate it first, or change this one.',
  pricing_option_inactive: 'This pricing option is not available for purchase.',
  plan_not_found: 'This plan was not found. It may have been deleted, or it is outside what you manage.',
  pricing_option_not_found: 'This pricing option was not found. It may have been removed.',
}

/** Codes that mean "ask the server for a new quote". */
export const REQUOTE_CODES = new Set(['quote_member_mismatch', 'stale_quote', 'quote_already_used', 'quote_amount_mismatch'])

export const isRequoteError = (error: unknown): boolean => REQUOTE_CODES.has(serverCode(error) ?? '')

/** A 404 on a plan, option or subscription the caller's scope doesn't cover is a normal "not found". */
export const isNotFound = (error: unknown): boolean => httpStatus(error) === 404 || serverCode(error) === 'not_found'

export const NOT_FOUND_COPY = 'Not found. It may have been deleted, or it is outside what you manage.'

/** The copy for a known pricing code, or null when the refusal is about something else. */
export function knownPricingError(error: unknown, { accountManaged = false }: { accountManaged?: boolean } = {}): string | null {
  const code = serverCode(error) ?? ''
  // Only an explicit `true` from the server changes the wording; absent or false keeps the default.
  if (code === 'profile_gender_required' && accountManaged === true) return ACCOUNT_GENDER_REQUIRED_COPY
  return PRICING_ERROR_COPY[code] ?? null
}

export function pricingErrorMessage(error: unknown, fallback: string, opts: { accountManaged?: boolean } = {}): string {
  const known = knownPricingError(error, opts)
  if (known) return known
  if (isNotFound(error)) return NOT_FOUND_COPY
  return plainRequestError(error, fallback)
}
